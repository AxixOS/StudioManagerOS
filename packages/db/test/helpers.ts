import pg from 'pg';
import { inject } from 'vitest';
import { connectDatabase, type ConnectOptions, type Database } from '../src/index.ts';

/** SQLSTATE for "insufficient privilege". Row-level security violations use it too. */
export const INSUFFICIENT_PRIVILEGE = '42501';

async function withClient<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Sees everything. Only for inspecting the catalogue and counting rows. */
export const asSuperuser = <T>(work: (client: pg.Client) => Promise<T>): Promise<T> =>
  withClient(inject('postgres').superuserUrl, work);

/** A raw connection as the application role, with no studio context. */
export const asAppUser = <T>(work: (client: pg.Client) => Promise<T>): Promise<T> =>
  withClient(inject('postgres').appUrl, work);

/** The application's own door, as the application opens it. */
export function openDatabase(overrides: Partial<ConnectOptions> = {}): Database {
  return connectDatabase({ url: inject('postgres').appUrl, environment: 'test', ...overrides });
}

/** Tables in `public` that carry a `studio_id` column. */
export function tenantTables(): Promise<string[]> {
  return asSuperuser(async (client) => {
    const result = await client.query<{ table_name: string }>(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'studio_id'
        order by table_name`,
    );
    return result.rows.map((row) => row.table_name);
  });
}

/** The SQLSTATE of a database error, wherever the driver or the ORM wrapped it. */
export function sqlState(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code.length === 5) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Runs `work` and returns the SQLSTATE it failed with, or `undefined` if it succeeded. */
export async function failureOf(work: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await work();
  } catch (error) {
    return sqlState(error) ?? `not a database error: ${String(error)}`;
  }
  return undefined;
}
