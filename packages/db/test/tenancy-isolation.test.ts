/**
 * Non-negotiable 1: studio A cannot read or write studio B.
 * Every check loops over ALL tenant tables found in the catalogue, so a table
 * added in a later phase is covered the day it is created.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidStudioId, schema, type Database } from '../src/index.ts';
import { demoStudios } from '../src/local/index.ts';
import { plantingAttempts } from './planting-attempts.ts';
import {
  asAppUser,
  asSuperuser,
  failureOf,
  INSUFFICIENT_PRIVILEGE,
  openDatabase,
  tenantTables,
} from './helpers.ts';

const A = demoStudios.a.id;
const B = demoStudios.b.id;

let db: Database;
let tables: string[];

beforeAll(async () => {
  db = openDatabase();
  tables = await tenantTables();
});

afterAll(async () => {
  await db.close();
});

const studioIdsIn = (studioId: string, table: string): Promise<string[]> =>
  db.withStudio(studioId, async (tx) => {
    const result = await tx.execute<{ studio_id: string }>(
      sql`select studio_id from ${sql.identifier(table)}`,
    );
    return result.rows.map((row) => row.studio_id);
  });

describe('tenant isolation', () => {
  it('the fixture is meaningful: every tenant table holds rows of both studios', async () => {
    await asSuperuser(async (client) => {
      for (const table of tables) {
        const result = await client.query<{ studio_id: string }>(
          `select distinct studio_id from ${table}`,
        );
        const owners = result.rows.map((row) => row.studio_id);
        expect(owners, table).toEqual(expect.arrayContaining([A, B]));
      }
    });
  });

  it('under studio A, every tenant table returns only rows of studio A', async () => {
    for (const table of tables) {
      const seen = await studioIdsIn(A, table);
      expect(seen.length, `${table} has rows for A`).toBeGreaterThan(0);
      expect(new Set(seen), table).toEqual(new Set([A]));
    }
  });

  it('under studio B, every tenant table returns only rows of studio B', async () => {
    for (const table of tables) {
      expect(new Set(await studioIdsIn(B, table)), table).toEqual(new Set([B]));
    }
  });

  it('a studio sees only itself in the list of studios', async () => {
    const visible = await db.withStudio(A, (tx) =>
      tx.select({ id: schema.studios.id }).from(schema.studios),
    );
    expect(visible).toEqual([{ id: A }]);
  });

  it("another studio's row cannot be fetched even by its exact id", async () => {
    const domainOfB = await db.withStudio(B, (tx) =>
      tx.select({ id: schema.domains.id }).from(schema.domains),
    );
    const idOfB = domainOfB[0]?.id;
    expect(idOfB).toBeDefined();
    const fetchedByA = await db.withStudio(A, (tx) =>
      tx.execute(sql`select id from domains where id = ${idOfB}`),
    );
    expect(fetchedByA.rows).toEqual([]);
  });

  it('no row can be moved to another studio, in any tenant table', async () => {
    for (const table of tables) {
      const failure = await failureOf(() =>
        db.withStudio(A, (tx) =>
          tx.execute(sql`update ${sql.identifier(table)} set studio_id = ${B}`),
        ),
      );
      expect(failure, table).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("a row cannot be inserted with another studio's id", async () => {
    const attempts = plantingAttempts(db, A, B);
    // Every tenant table must have an insert attempt here.
    expect(Object.keys(attempts).sort()).toEqual([...tables].sort());
    for (const [table, attempt] of Object.entries(attempts)) {
      expect(await failureOf(attempt), table).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await asSuperuser(async (client) => {
      const planted = await client.query(`select 1 from domains where host = 'planted.localhost'`);
      expect(planted.rowCount).toBe(0);
    });
  });

  it('a studio cannot create or rename another studio', async () => {
    const createOther = await failureOf(() =>
      db.withStudio(A, (tx) =>
        tx.insert(schema.studios).values({
          id: '0193c000-0000-7000-8000-00000000000c',
          slug: 'planted-studio',
          name: 'Planted',
          defaultLocale: 'en',
          timeZone: 'UTC',
          currency: 'EUR',
        }),
      ),
    );
    expect(createOther).toBe(INSUFFICIENT_PRIVILEGE);

    const renamed = await db.withStudio(A, (tx) =>
      tx.execute(sql`update studios set name = 'Taken over' where id = ${B}`),
    );
    expect(renamed.rowCount).toBe(0);
  });

  it("without a studio context no studio's row is visible and none can be written", async () => {
    await asAppUser(async (client) => {
      const studios = await client.query('select 1 from studios');
      expect(studios.rowCount).toBe(0);
      for (const table of tables) {
        // Shared tables may show platform rows here. Those have no studio.
        const visible = await client.query(`select 1 from ${table} where studio_id is not null`);
        expect(visible.rowCount, table).toBe(0);
      }
      const write = await failureOf(() =>
        client.query(
          `insert into outbox (studio_id, event_name, payload) values ($1, 'planted', '{}')`,
          [A],
        ),
      );
      expect(write).toBe(INSUFFICIENT_PRIVILEGE);
    });
  });

  it('the studio context ends with its transaction, even on a reused connection', async () => {
    const single = openDatabase({ maxConnections: 1 });
    try {
      const during = await single.withStudio(A, (tx) =>
        tx.execute<{ studio: string | null }>(sql`select current_studio_id()::text as studio`),
      );
      expect(during.rows[0]?.studio).toBe(A);

      // The pool has one connection, so the next transaction reuses it.
      // It must see exactly its own studio and nothing left over from the first.
      const after = await single.withStudio(B, (tx) =>
        tx.execute<{ visible: number }>(sql`select count(*)::int as visible from studios`),
      );
      expect(after.rows[0]?.visible).toBe(1);
    } finally {
      await single.close();
    }

    await asAppUser(async (client) => {
      await client.query('begin');
      await client.query(`select set_config('app.studio_id', $1, true)`, [A]);
      await client.query('commit');
      const leaked = await client.query(`select current_studio_id() as studio`);
      expect(leaked.rows[0]).toEqual({ studio: null });
    });
  });

  it('a studio id that is not a UUID is refused before any query runs', async () => {
    for (const bad of ['', 'atelier-nord', `${A}' or '1'='1`, 'null']) {
      await expect(db.withStudio(bad, () => Promise.resolve('reached'))).rejects.toBeInstanceOf(
        InvalidStudioId,
      );
    }
  });

  it('the audit log is append-only for the application', async () => {
    for (const statement of [`update audit_log set outcome = 'failed'`, 'delete from audit_log']) {
      const failure = await failureOf(() =>
        db.withStudio(A, (tx) => tx.execute(sql.raw(statement))),
      );
      expect(failure, statement).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });
});
