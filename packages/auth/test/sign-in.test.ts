/**
 * Signing in by emailed link, against a real Postgres and the real auth library:
 * the request is recorded with ids only, the jobs side mints the link, the link
 * works exactly once, and the token is never stored in a readable form.
 */
import { createRelay } from '@studio/core/kernel';
import { recordingSink } from '@studio/core/testing';
import { connectDatabase, queries, type Database } from '@studio/db';
import { demoStudios, runSql } from '@studio/db/local';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { ZodError } from 'zod';
import {
  createAuth,
  deliverSignInLink,
  listSandboxSignInEmails,
  requestSignInLink,
  SIGN_IN_LIMIT,
  type Auth,
  type MagicLinkDelivery,
} from '../src/index.ts';

const env = {
  APP_ENV: 'test',
  APP_URL: 'http://localhost:3000',
  AUTH_SECRET: 'only-for-these-tests-0123456789abcdef',
} as const;

let db: Database;
let webAuth: Auth;
let jobsAuth: Auth;
const delivered: MagicLinkDelivery[] = [];
const sink = recordingSink();

const sql = <Row extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<Row[]> => runSql<Row>(inject('postgres').superuserUrl, text, params);

beforeAll(() => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
  webAuth = createAuth({ db, env });
  jobsAuth = createAuth({
    db,
    env,
    sendMagicLink: (delivery) => {
      delivered.push(delivery);
      return Promise.resolve();
    },
  });
});

afterAll(async () => {
  await db.close();
});

beforeEach(() => {
  delivered.length = 0;
  sink.events.length = 0;
});

const request = (email: string, extra: { redirectTo?: string } = {}) =>
  requestSignInLink({ db, relay: createRelay({ db, sink }) }, { email, locale: 'de', ...extra });

/** Records a request and returns the id the job system was given. */
async function requestId(email: string, extra: { redirectTo?: string } = {}): Promise<string> {
  await request(email, extra);
  const data = sink.events.at(-1)?.data as { signInRequestId: string };
  return data.signInRequestId;
}

/** Opens a sign-in link as a browser would, without following the redirect. */
async function open(url: string): Promise<{ status: number; location: string; cookie: string }> {
  const response = await webAuth.handler(new Request(url, { headers: { accept: 'text/html' } }));
  return {
    status: response.status,
    location: response.headers.get('location') ?? '',
    cookie: response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0] ?? '')
      .join('; '),
  };
}

describe('asking for a sign-in link', () => {
  it('records the request and queues an event that carries an id and nothing else', async () => {
    const result = await request('  New.Owner@Studio-Lumen.example ');
    expect(result).toEqual({ recorded: true });

    const rows = await sql<{ id: string; email: string; locale: string }>(
      `select id, email, locale from sign_in_requests where email = 'new.owner@studio-lumen.example'`,
    );
    expect(rows).toMatchObject([{ email: 'new.owner@studio-lumen.example', locale: 'de' }]);
    expect(sink.events).toEqual([
      {
        id: expect.any(String) as string,
        name: 'auth/sign-in.requested',
        data: { signInRequestId: rows[0]?.id },
      },
    ]);
    expect(JSON.stringify(sink.events)).not.toContain('studio-lumen');
    // No link exists yet: the web side cannot mint one.
    expect(delivered).toEqual([]);
  });

  it('refuses what is not an email address', async () => {
    await expect(request('not an address')).rejects.toBeInstanceOf(ZodError);
    expect(sink.events).toEqual([]);
  });

  it.each(['//evil.example/phish', 'https://evil.example', '/\\evil.example', 'start'])(
    'refuses to remember "%s" as the place to land on',
    async (redirectTo) => {
      await expect(request('a@redirect.example', { redirectTo })).rejects.toBeInstanceOf(ZodError);
    },
  );

  it('drops requests beyond the limit for one address, quietly', async () => {
    const address = 'flooded@limit.example';
    for (let count = 0; count < SIGN_IN_LIMIT.requests; count++) {
      expect(await request(address)).toEqual({ recorded: true });
    }
    sink.events.length = 0;
    expect(await request(address)).toEqual({ recorded: false });
    expect(sink.events).toEqual([]);
    const rows = await sql<{ total: number }>(
      `select count(*)::int as total from sign_in_requests where email = $1`,
      [address],
    );
    expect(rows).toEqual([{ total: SIGN_IN_LIMIT.requests }]);
    // Another address is not affected.
    expect(await request('someone-else@limit.example')).toEqual({ recorded: true });
  });
});

describe('delivering the link', () => {
  it('mints the link on the jobs side, once per request', async () => {
    const id = await requestId('deliver@studio-lumen.example', { redirectTo: '/studio/lumen' });
    expect(await deliverSignInLink({ db, auth: jobsAuth }, id)).toBe('sent');

    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      email: 'deliver@studio-lumen.example',
      locale: 'de',
      requestId: id,
    });
    const url = new URL(delivered[0]?.url ?? '');
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/auth/magic-link/verify');
    expect(url.searchParams.get('callbackURL')).toBe('/studio/lumen');

    // A retry, or a second delivery of the same event, sends nothing.
    expect(await deliverSignInLink({ db, auth: jobsAuth }, id)).toBe('skipped');
    expect(delivered).toHaveLength(1);
  });

  it('never stores the token in a readable form', async () => {
    const id = await requestId('hashed@studio-lumen.example');
    await deliverSignInLink({ db, auth: jobsAuth }, id);
    const token = new URL(delivered[0]?.url ?? '').searchParams.get('token') ?? '';
    expect(token.length).toBeGreaterThan(20);
    const rows = await sql<{ everything: string }>(
      `select string_agg(identifier || ' ' || value, ' ') as everything from verifications`,
    );
    expect(rows[0]?.everything).not.toContain(token);
    const outbox = await sql<{ everything: string }>(
      `select string_agg(payload::text, ' ') as everything from outbox`,
    );
    expect(outbox[0]?.everything).not.toContain(token);
  });

  it('skips a request that does not exist or is too old to matter', async () => {
    expect(
      await deliverSignInLink({ db, auth: jobsAuth }, '0193c000-0000-7000-8000-0000000000c1'),
    ).toBe('skipped');
    const id = await requestId('late@studio-lumen.example');
    const twoHoursLater = () => new Date(Date.now() + 2 * 60 * 60 * 1000);
    expect(await deliverSignInLink({ db, auth: jobsAuth, now: twoHoursLater }, id)).toBe('skipped');
    expect(delivered).toEqual([]);
  });

  it('cannot be done by the web side: it has no way to send', async () => {
    const id = await requestId('web@studio-lumen.example');
    await expect(deliverSignInLink({ db, auth: webAuth }, id)).rejects.toThrow();
    const overHttp = await webAuth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/magic-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'web@studio-lumen.example' }),
      }),
    );
    expect(overHttp.status).toBe(404);
  });
});

describe('following the link', () => {
  it('signs a new person in, creates their account and leaves an audit entry', async () => {
    const email = 'first-visit@studio-lumen.example';
    await deliverSignInLink({ db, auth: jobsAuth }, await requestId(email));
    const landed = await open(delivered[0]?.url ?? '');

    expect(landed.status).toBe(302);
    expect(landed.location).toBe('http://localhost:3000/start');
    expect(landed.cookie).toContain('studio.session_token=');

    const session = await webAuth.api.getSession({
      headers: new Headers({ cookie: landed.cookie }),
    });
    expect(session?.user).toMatchObject({ email, emailVerified: true });
    expect(session?.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);

    const audit = await sql(
      `select studio_id, actor_id, outcome from audit_log where action = 'auth.sign-in' and actor_id = $1`,
      [session?.user.id],
    );
    expect(audit).toEqual([{ studio_id: null, actor_id: session?.user.id, outcome: 'ok' }]);
  });

  it('works exactly once', async () => {
    await deliverSignInLink({ db, auth: jobsAuth }, await requestId('once@studio-lumen.example'));
    const url = delivered[0]?.url ?? '';
    expect((await open(url)).cookie).toContain('studio.session_token=');

    const again = await open(url);
    expect(again.cookie).not.toContain('studio.session_token=');
    expect(again.location).toContain('/sign-in');
    expect(again.location).toContain('error=');
  });

  it('refuses a made-up token', async () => {
    const forged = await open(
      'http://localhost:3000/api/auth/magic-link/verify?token=forged&callbackURL=%2Fstart&errorCallbackURL=%2Fsign-in',
    );
    expect(forged.cookie).not.toContain('studio.session_token=');
    expect(forged.location).toContain('/sign-in');
  });

  it('refuses to land on another site', async () => {
    await deliverSignInLink(
      { db, auth: jobsAuth },
      await requestId('redirect@studio-lumen.example'),
    );
    const url = new URL(delivered[0]?.url ?? '');
    url.searchParams.set('callbackURL', 'https://evil.example/phish');
    const result = await open(url.toString());
    expect(result.location).not.toContain('evil.example');
    expect(result.cookie).not.toContain('studio.session_token=');
  });
});

describe('the sandbox inbox of a preview', () => {
  it('shows platform emails and never a studio email', async () => {
    const message = {
      template: 'magic-link',
      toAddress: 'reviewer@preview.example',
      fromAddress: 'no-reply@app.localhost',
      html: '<p>link</p>',
      text: 'link',
    };
    await db.withPlatform((tx) =>
      queries.sandbox.insertSandboxMessage(tx, {
        ...message,
        studioId: null,
        subject: 'Platform sign-in',
      }),
    );
    await db.withStudio(demoStudios.a.id, (tx) =>
      queries.sandbox.insertSandboxMessage(tx, {
        ...message,
        studioId: demoStudios.a.id,
        subject: 'A studio invitation',
      }),
    );
    const inbox = await listSandboxSignInEmails(db);
    expect(inbox.map((email) => email.subject)).toEqual(['Platform sign-in']);
  });
});
