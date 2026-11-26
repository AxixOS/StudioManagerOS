/**
 * The three scopes a transaction can run in, and what each one can see:
 *   a studio     its own rows, and the accounts of its own members
 *   a person     their own memberships and the studios those belong to
 *   the platform identity tables and platform rows, and no studio's data
 * Plus the rows that must never change once written.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidUserId, queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { PLATFORM_FIXTURE } from './fixture.ts';
import {
  asAppUser,
  asSuperuser,
  failureOf,
  INSUFFICIENT_PRIVILEGE,
  openDatabase,
} from './helpers.ts';

const A = demoStudios.a.id;
const B = demoStudios.b.id;
const IDENTITY = [
  'sessions',
  'accounts',
  'verifications',
  'passkeys',
  'rate_limits',
  'sign_in_requests',
];

let db: Database;

beforeAll(async () => {
  db = openDatabase();
  // Credentials that a studio must never be able to read.
  await asSuperuser(async (client) => {
    await client.query(
      `insert into sessions (user_id, token, expires_at) values ($1, 'fixture-session-token', now() + interval '1 day')`,
      [demoPeople.ownerA.id],
    );
    await client.query(
      `insert into verifications (identifier, value, expires_at) values ('fixture-sign-in-token', '{}', now() + interval '1 day')`,
    );
  });
});

afterAll(async () => {
  await db.close();
});

const count = async (studioId: string, table: string): Promise<number> =>
  db.withStudio(studioId, async (tx) => {
    const result = await tx.execute<{ total: number }>(
      sql`select count(*)::int as total from ${sql.identifier(table)}`,
    );
    return result.rows[0]?.total ?? -1;
  });

describe('inside a studio', () => {
  it.each(IDENTITY)('%s shows nothing', async (table) => {
    expect(await count(A, table)).toBe(0);
  });

  it('a session token and a sign-in token cannot be read, even by exact value', async () => {
    const found = await db.withStudio(A, async (tx) => {
      const session = await tx.execute(
        sql`select 1 from sessions where token = 'fixture-session-token'`,
      );
      const token = await tx.execute(
        sql`select 1 from verifications where identifier = 'fixture-sign-in-token'`,
      );
      return (session.rowCount ?? 0) + (token.rowCount ?? 0);
    });
    expect(found).toBe(0);
  });

  it('identity tables cannot be written', async () => {
    const failure = await failureOf(() =>
      db.withStudio(A, (tx) =>
        tx.execute(
          sql`insert into sessions (user_id, token, expires_at) values (${demoPeople.ownerA.id}, 'planted', now())`,
        ),
      ),
    );
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("only the studio's own members appear in users", async () => {
    const seenByA = await db.withStudio(A, (tx) => queries.members.listMembers(tx));
    expect(seenByA.map((member) => member.email).sort()).toEqual([
      demoPeople.ownerA.email,
      demoPeople.staffA.email,
    ]);

    const rawByB = await db.withStudio(B, (tx) =>
      tx.execute<{ email: string }>(sql`select email from users`),
    );
    expect(rawByB.rows).toEqual([{ email: demoPeople.ownerB.email }]);
  });

  it('platform rows are invisible', async () => {
    const seen = await db.withStudio(A, async (tx) => {
      const events = await tx.execute(
        sql`select 1 from outbox where event_name = ${PLATFORM_FIXTURE.outboxEvent}`,
      );
      const entries = await tx.execute(
        sql`select 1 from audit_log where action = ${PLATFORM_FIXTURE.auditAction}`,
      );
      const messages = await tx.execute(
        sql`select 1 from sandbox_messages where subject = ${PLATFORM_FIXTURE.sandboxSubject}`,
      );
      return (events.rowCount ?? 0) + (entries.rowCount ?? 0) + (messages.rowCount ?? 0);
    });
    expect(seen).toBe(0);
  });

  it('a platform row cannot be written', async () => {
    const failure = await failureOf(() =>
      db.withStudio(A, (tx) =>
        queries.outbox.insertOutboxEvent(tx, {
          studioId: null,
          eventName: 'planted/platform',
          payload: {},
        }),
      ),
    );
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('on the platform (no studio)', () => {
  it("no studio's rows are visible, in any table", async () => {
    const seen = await db.withPlatform(async (tx) => {
      const totals: Record<string, number> = {};
      for (const table of ['studios', 'domains', 'members', 'invitations', 'proposals']) {
        const result = await tx.execute<{ total: number }>(
          sql`select count(*)::int as total from ${sql.identifier(table)}`,
        );
        totals[table] = result.rows[0]?.total ?? -1;
      }
      for (const table of ['outbox', 'audit_log', 'sandbox_messages']) {
        const result = await tx.execute<{ total: number }>(
          sql`select count(*)::int as total from ${sql.identifier(table)} where studio_id is not null`,
        );
        totals[table] = result.rows[0]?.total ?? -1;
      }
      return totals;
    });
    expect(new Set(Object.values(seen))).toEqual(new Set([0]));
  });

  it('platform rows and accounts are visible', async () => {
    const seen = await db.withPlatform(async (tx) => {
      const messages = await queries.sandbox.listSandboxMessages(tx);
      const person = await queries.identity.findPersonByEmail(tx, demoPeople.ownerB.email);
      return { subjects: messages.map((message) => message.subject), person };
    });
    expect(seen.subjects).toEqual([PLATFORM_FIXTURE.sandboxSubject]);
    expect(seen.person?.id).toBe(demoPeople.ownerB.id);
  });

  it("a studio's row cannot be written", async () => {
    const failure = await failureOf(() =>
      db.withPlatform((tx) =>
        queries.outbox.insertOutboxEvent(tx, {
          studioId: A,
          eventName: 'planted/studio',
          payload: {},
        }),
      ),
    );
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('a signed-in person', () => {
  it('finds the studios they work for, with their role', async () => {
    expect(await db.membershipsOf(demoPeople.ownerA.id)).toEqual([
      { studioId: A, slug: 'atelier-nord', name: 'Atelier Nord (demo)', role: 'owner' },
    ]);
    expect(await db.membershipsOf(demoPeople.staffA.id)).toMatchObject([
      { studioId: A, role: 'staff' },
    ]);
    expect(await db.membershipsOf(demoPeople.ownerB.id)).toMatchObject([
      { studioId: B, role: 'owner' },
    ]);
  });

  it('with no membership finds nothing', async () => {
    expect(await db.membershipsOf('0193c000-0000-7000-8000-0000000000c1')).toEqual([]);
  });

  it('sees only their own membership row, not their colleagues’', async () => {
    await asAppUser(async (client) => {
      await client.query('begin');
      await client.query(`select set_config('app.user_id', $1, true)`, [demoPeople.staffA.id]);
      const own = await client.query<{ user_id: string }>('select user_id from members');
      const studios = await client.query<{ id: string }>('select id from studios');
      const domains = await client.query('select 1 from domains');
      await client.query('commit');
      expect(own.rows).toEqual([{ user_id: demoPeople.staffA.id }]);
      expect(studios.rows).toEqual([{ id: A }]);
      // Knowing where you work opens nothing else of that studio.
      expect(domains.rowCount).toBe(0);
    });
  });

  it('cannot change a membership through that opening', async () => {
    await asAppUser(async (client) => {
      await client.query('begin');
      await client.query(`select set_config('app.user_id', $1, true)`, [demoPeople.staffA.id]);
      const failure = await failureOf(() =>
        client.query(`insert into members (studio_id, user_id, role) values ($1, $2, 'owner')`, [
          B,
          demoPeople.staffA.id,
        ]),
      );
      await client.query('rollback');
      expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
    });
  });

  it('a user id that is not a UUID is refused before any query runs', async () => {
    await expect(db.membershipsOf(`x' or '1'='1`)).rejects.toBeInstanceOf(InvalidUserId);
  });
});

describe('rows that never change once written', () => {
  const FROZEN: [what: string, statement: string][] = [
    ["a proposal's input", `update proposals set input = '{"amount": 999999}'`],
    ["a proposal's hash", `update proposals set input_hash = 'forged'`],
    ["a proposal's command", `update proposals set command = 'studio.delete'`],
    ["a proposal's preview", `update proposals set preview = '{}'`],
    ["a proposal's expiry", `update proposals set expires_at = now() + interval '10 years'`],
    ["an event's payload", `update outbox set payload = '{}'`],
    ["an event's name", `update outbox set event_name = 'other/event'`],
    ["a studio's slug", `update studios set slug = 'taken-over'`],
    ['who an invitation is for', `update invitations set email = 'attacker@planted.example'`],
    ['the role an invitation grants', `update invitations set role = 'owner'`],
    ["a member's role", `update members set role = 'owner'`],
    ['a member', 'delete from members'],
    ['a proposal', 'delete from proposals'],
    ['an event', 'delete from outbox'],
    ['a signature', `update contract_signatures set mark = 'forged'`],
    ['a signature', 'delete from contract_signatures'],
    ["an executed contract's PDF", `update contract_files set sha256 = repeat('0', 64)`],
    ['a contract', 'delete from contracts'],
    ['the questions a client was sent', `update questionnaire_requests set questions = '[]'`],
  ];

  // Refused by the database itself whatever the grants say (ADR 0058): check_violation.
  const KEPT: [what: string, statement: string][] = [
    [
      'what a sent contract says',
      `update contracts set blocks = '[]' where content_hash is not null`,
    ],
    [
      "a sent contract's hash",
      `update contracts set content_hash = repeat('0', 64) where content_hash is not null`,
    ],
    [
      "a sent contract's text",
      `update contracts set body = 'forged' where content_hash is not null`,
    ],
    [
      'a sent contract, by putting it aside',
      `update contracts set deleted_at = now() where content_hash is not null`,
    ],
    [
      'answers that were given',
      `update questionnaire_requests set answers = '{"forged":"yes"}' where answered_at is not null`,
    ],
    [
      "a settled send's outcome",
      "update sequence_sends set outcome = 'unsubscribed' where settled_at is not null",
    ],
  ];

  it.each(KEPT)('the database keeps %s', async (_what, statement) => {
    const failure = await failureOf(() => db.withStudio(A, (tx) => tx.execute(sql.raw(statement))));
    expect(failure).toBe('23514');
  });

  it('a sent contract still moves through its states', async () => {
    const failure = await failureOf(() =>
      db.withStudio(A, (tx) =>
        tx.execute(sql`update contracts set closed_at = closed_at where content_hash is not null`),
      ),
    );
    expect(failure).toBeUndefined();
  });

  it.each(FROZEN)('the application cannot change or remove %s', async (_what, statement) => {
    const failure = await failureOf(() => db.withStudio(A, (tx) => tx.execute(sql.raw(statement))));
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('a proposal can still be decided, once', async () => {
    const decided = await db.withStudio(B, async (tx) => {
      const pending = await tx.execute<{ id: string }>(
        sql`select id from proposals where status = 'pending' limit 1`,
      );
      const id = pending.rows[0]?.id ?? '';
      const decision = {
        status: 'dismissed' as const,
        decidedBy: demoPeople.ownerB.id,
        decidedAt: new Date(),
      };
      const first = await queries.proposals.decideProposal(tx, id, decision);
      const second = await queries.proposals.decideProposal(tx, id, decision);
      return { first, second };
    });
    expect(decided).toEqual({ first: true, second: false });
  });
});

describe('the outbox sweeper', () => {
  it('learns which scopes have unsent events, as ids only', async () => {
    const scopes = await db.pendingOutboxScopes(0);
    expect(scopes).toHaveLength(3);
    expect(new Set(scopes)).toEqual(new Set([A, B, null]));
  });

  it('ignores events younger than the given age', async () => {
    expect(await db.pendingOutboxScopes(3600)).toEqual([]);
  });

  it('then reads and marks each scope through the normal doors', async () => {
    const sentByA = await db.withStudio(A, async (tx) => {
      const events = await queries.outbox.unsentOutboxEvents(tx, {
        minAgeSeconds: 0,
        limit: 100,
      });
      await queries.outbox.markOutboxEventsSent(
        tx,
        events.map((event) => event.id),
        new Date(),
      );
      return events.map((event) => event.studioId);
    });
    expect(new Set(sentByA)).toEqual(new Set([A]));
    expect(new Set(await db.pendingOutboxScopes(0))).toEqual(new Set([B, null]));
  });
});

describe('the gallery sweeper (ADR 0054)', () => {
  const DAY = 86_400_000;
  const now = new Date();

  it('learns which studios have a gallery that closes soon and was not reminded, as ids only', async () => {
    const scopes = await db.galleryDueScopes({
      now,
      closesBefore: new Date(now.getTime() + 100 * DAY),
      madeBefore: new Date(now.getTime() - DAY),
    });
    expect(new Set(scopes)).toEqual(new Set([A, B]));
  });

  it('and which have a ZIP made before a moment and not erased', async () => {
    const scopes = await db.galleryDueScopes({
      now,
      closesBefore: new Date(now.getTime() + DAY),
      madeBefore: new Date(now.getTime() + 60_000),
    });
    expect(new Set(scopes)).toEqual(new Set([A, B]));
  });

  it('and of nothing else', async () => {
    const scopes = await db.galleryDueScopes({
      now,
      closesBefore: new Date(now.getTime() + DAY),
      madeBefore: new Date(now.getTime() - DAY),
    });
    expect(scopes).toEqual([]);
  });
});

describe('the paperwork sweeper (ADR 0058)', () => {
  const DAY = 86_400_000;
  const now = new Date();
  const at = (days: number) => new Date(now.getTime() + days * DAY);

  it('learns which studios have a sent contract nobody signed in time, as ids only', async () => {
    expect(new Set(await db.paperworkDueScopes({ now, remindsBefore: now }))).toEqual(
      new Set([A, B]),
    );
  });

  it('and which have a questionnaire nobody answered or reminded that closes soon', async () => {
    const scopes = await db.paperworkDueScopes({ now: at(-2), remindsBefore: at(3) });
    expect(new Set(scopes)).toEqual(new Set([A, B]));
  });

  it('and of nothing else', async () => {
    expect(await db.paperworkDueScopes({ now: at(-2), remindsBefore: at(-1.9) })).toEqual([]);
  });
});

describe('the two lookups of studio email (ADR 0059)', () => {
  it('name the studio of a reply token’s hash, or of a slug, and nothing for anything else', async () => {
    expect(await db.studioForInbound({ tokenHash: null, slug: demoStudios.a.slug })).toBe(A);
    expect(
      await db.studioForInbound({ tokenHash: null, slug: 'not-a-studio-here' }),
    ).toBeUndefined();
    expect(await db.studioForInbound({ tokenHash: 'x'.repeat(43), slug: null })).toBeUndefined();
    expect(
      await db.studioForInbound({ tokenHash: 'not a hash', slug: 'NOT A SLUG' }),
    ).toBeUndefined();
  });

  it('learn which studios have a send due and not settled, as ids only', async () => {
    expect(new Set(await db.sequenceSendsDueScopes(new Date()))).toEqual(new Set([A, B]));
    expect(await db.sequenceSendsDueScopes(new Date(Date.now() - 86_400_000))).toEqual([]);
  });
});

describe('the print shop’s two lookups (ADR 0055)', () => {
  it('names no studio for a webhook name that is not one, without asking the database', async () => {
    expect(await db.studioForLabWebhook('not-a-name')).toBeUndefined();
    expect(await db.studioForLabWebhook('0'.repeat(32))).toBeUndefined();
  });

  it('names no studio while every print order has reached its client', async () => {
    // The fixture's only print order is shipped.
    expect(await db.printOpenScopes()).toEqual([]);
  });
});
