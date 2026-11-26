/**
 * Non-negotiable 5: outside production an email cannot reach a real inbox.
 * The choice of transport is tested for every environment, and the sandbox is
 * tested for what it promises: one stored row and zero network calls.
 */
import { APP_ENVS } from '@studio/config/env';
import { connectDatabase, queries, type Database } from '@studio/db';
import { demoStudios, runSql } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createEmailTransport,
  emailTransportKind,
  type EmailMessage,
  type TransportOptions,
} from '../src/index.ts';

const message = (overrides: Partial<EmailMessage> = {}): EmailMessage => ({
  template: 'magic-link',
  studioId: null,
  to: 'a.real.customer@gmail.example',
  from: { name: 'Studio platform', address: 'no-reply@app.localhost' },
  subject: 'Sign in',
  html: '<p>Sign in</p>',
  text: 'Sign in',
  idempotencyKey: 'test:1',
  ...overrides,
});

/** A `fetch` that records every call and answers like the service would. */
function recordingFetch(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const stand = ((url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: url instanceof Request ? url.url : url.toString(), init });
    return Promise.resolve(Response.json(body, { status }));
  }) as typeof fetch;
  return { fetch: stand, calls };
}

let db: Database;
const sql = <Row extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<Row[]> => runSql<Row>(inject('postgres').superuserUrl, text, params);

beforeAll(() => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
});
afterAll(async () => {
  await db.close();
});

describe('which transport', () => {
  it.each(['development', 'test'] as const)('%s catches email in Mailpit', (APP_ENV) => {
    expect(emailTransportKind({ APP_ENV, SIDE_EFFECTS: 'sandbox' })).toBe('mailpit');
  });

  it('a preview stores email in the sandbox table', () => {
    expect(emailTransportKind({ APP_ENV: 'preview', SIDE_EFFECTS: 'sandbox' })).toBe('sandbox');
  });

  it('production stores email too while its side effects are sandboxed', () => {
    expect(emailTransportKind({ APP_ENV: 'production', SIDE_EFFECTS: 'sandbox' })).toBe('sandbox');
  });

  it('only production with live side effects reaches the provider', () => {
    expect(emailTransportKind({ APP_ENV: 'production', SIDE_EFFECTS: 'live' })).toBe('resend');
    for (const APP_ENV of APP_ENVS.filter((name) => name !== 'production')) {
      expect(() => emailTransportKind({ APP_ENV, SIDE_EFFECTS: 'live' }), APP_ENV).toThrow(
        /only possible in production/,
      );
    }
  });

  it('no sandboxed environment can build the provider transport, even with a key lying around', () => {
    for (const APP_ENV of APP_ENVS) {
      const env: TransportOptions['env'] = {
        APP_ENV,
        SIDE_EFFECTS: 'sandbox',
        MAILPIT_URL: 'http://127.0.0.1:8025',
        // The environment guard would already refuse this key outside production.
        RESEND_API_KEY: 're_notARealKeyUsedOnlyInTests',
      };
      expect(createEmailTransport({ env, db }).kind, APP_ENV).not.toBe('resend');
    }
  });
});

describe('the sandbox', () => {
  const env = { APP_ENV: 'preview', SIDE_EFFECTS: 'sandbox' } as const;

  it('stores a platform email and makes no network call at all', async () => {
    const network = recordingFetch({});
    const transport = createEmailTransport({ env, db, fetch: network.fetch });
    const { id } = await transport.send(message({ subject: 'Sandbox platform probe' }));

    expect(network.calls).toEqual([]);
    expect(
      await sql('select studio_id, to_address, template from sandbox_messages where id = $1', [id]),
    ).toEqual([
      { studio_id: null, to_address: 'a.real.customer@gmail.example', template: 'magic-link' },
    ]);
  });

  it('stores the email of a studio inside that studio, invisible to the other one', async () => {
    const network = recordingFetch({});
    const transport = createEmailTransport({ env, db, fetch: network.fetch });
    const { id } = await transport.send(
      message({
        studioId: demoStudios.a.id,
        template: 'invitation',
        subject: 'Sandbox studio probe',
      }),
    );
    expect(network.calls).toEqual([]);

    const seenBy = (studioId: string): Promise<string | undefined> =>
      db.withStudio(
        studioId,
        async (tx) => (await queries.sandbox.findSandboxMessage(tx, id))?.subject,
      );
    expect(await seenBy(demoStudios.a.id)).toBe('Sandbox studio probe');
    expect(await seenBy(demoStudios.b.id)).toBeUndefined();
  });
});

describe('Mailpit', () => {
  const env = {
    APP_ENV: 'test',
    SIDE_EFFECTS: 'sandbox',
    MAILPIT_URL: 'http://127.0.0.1:8125',
  } as const;

  it('hands the message to the local catcher and nowhere else', async () => {
    const network = recordingFetch({ ID: 'abc123' });
    const transport = createEmailTransport({ env, db, fetch: network.fetch });
    expect(await transport.send(message())).toEqual({ id: 'abc123' });
    expect(network.calls.map((call) => call.url)).toEqual(['http://127.0.0.1:8125/api/v1/send']);
    expect(JSON.parse(network.calls[0]?.init.body as string)).toMatchObject({
      From: { Email: 'no-reply@app.localhost', Name: 'Studio platform' },
      To: [{ Email: 'a.real.customer@gmail.example' }],
      Subject: 'Sign in',
    });
  });

  it('refuses to start without the catcher address, instead of dropping mail silently', () => {
    expect(() =>
      createEmailTransport({ env: { APP_ENV: 'development', SIDE_EFFECTS: 'sandbox' }, db }),
    ).toThrow(/MAILPIT_URL/);
  });

  it('reports a refusal with a status and without the message', async () => {
    const network = recordingFetch({ Error: 'nope' }, 500);
    const transport = createEmailTransport({ env, db, fetch: network.fetch });
    const failure = await transport.send(message()).catch((error: unknown) => String(error));
    expect(failure).toContain('status 500');
    expect(failure).not.toContain('gmail');
  });
});

describe('the provider', () => {
  const env = {
    APP_ENV: 'production',
    SIDE_EFFECTS: 'live',
    RESEND_API_KEY: 're_notARealKeyUsedOnlyInTests',
  } as const;

  it('receives one request with the idempotency key, so a retried job cannot send twice', async () => {
    const network = recordingFetch({ id: 'provider-id' });
    const transport = createEmailTransport({ env, db, fetch: network.fetch });
    expect(await transport.send(message({ idempotencyKey: 'invitation:42' }))).toEqual({
      id: 'provider-id',
    });
    expect(network.calls).toHaveLength(1);
    const call = network.calls[0];
    expect(call?.url).toBe('https://api.resend.com/emails');
    expect(new Headers(call?.init.headers).get('idempotency-key')).toBe('invitation:42');
    expect(JSON.parse(call?.init.body as string)).toEqual({
      from: 'Studio platform <no-reply@app.localhost>',
      to: ['a.real.customer@gmail.example'],
      subject: 'Sign in',
      html: '<p>Sign in</p>',
      text: 'Sign in',
    });
  });

  it('cannot be built without its key', () => {
    expect(() =>
      createEmailTransport({ env: { APP_ENV: 'production', SIDE_EFFECTS: 'live' }, db }),
    ).toThrow(/RESEND_API_KEY/);
  });
});
