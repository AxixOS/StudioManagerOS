/**
 * The old system's database, for a move (ADR 0062): a copy restored from a
 * dump, read one table at a time and never written. Every read runs inside a
 * read-only transaction, so not even a mistake here can change it.
 *
 * Names of tables and columns come from the importer's own list, never from a
 * request; they are checked to be plain names and quoted all the same.
 */
import pg from 'pg';

const NAME = /^[a-z_][a-z0-9_]{0,62}$/;
const quoted = (name: string): string => {
  if (!NAME.test(name)) throw new Error(`not a plain name: ${name}`);
  return `"${name}"`;
};

export interface OldSystem {
  /** How many rows a table holds, or `null` where the copy has no such table. */
  count(table: string): Promise<number | null>;
  /** The next rows of a table after an id, in the order of their ids, with the columns asked for. */
  page(
    table: string,
    columns: readonly string[],
    after: string | null,
    limit: number,
  ): Promise<Record<string, unknown>[]>;
  /** The rows of a table whose `key` is one of `values`: an invoice's lines, its payments. */
  rowsWhere(
    table: string,
    columns: readonly string[],
    key: string,
    values: readonly string[],
  ): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

export function connectOldSystem(url: string): OldSystem {
  const pool = new pg.Pool({ connectionString: url, max: 2 });

  async function readOnly<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN TRANSACTION READ ONLY');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function exists(client: pg.PoolClient, table: string): Promise<boolean> {
    const found = await client.query<{ found: boolean }>(
      `select to_regclass($1) is not null as found`,
      [`public.${quoted(table)}`],
    );
    return found.rows[0]?.found === true;
  }

  async function columnsOf(client: pg.PoolClient, table: string): Promise<Set<string>> {
    const present = await client.query<{ name: string }>(
      `select column_name as name from information_schema.columns
        where table_schema = 'public' and table_name = $1`,
      [table],
    );
    return new Set(present.rows.map((row) => row.name));
  }

  // A column the copy does not have is read as missing, not as an error: the old schema drifted.
  const listOf = (columns: readonly string[], have: ReadonlySet<string>): string =>
    columns
      .map((column) => (have.has(column) ? quoted(column) : `null as ${quoted(column)}`))
      .join(', ');

  return {
    count: (table) =>
      readOnly(async (client) => {
        if (!(await exists(client, table))) return null;
        const result = await client.query<{ count: string }>(
          `select count(*)::text as count from ${quoted(table)}`,
        );
        return Number(result.rows[0]?.count ?? 0);
      }),
    page: (table, columns, after, limit) =>
      readOnly(async (client) => {
        if (!(await exists(client, table))) return [];
        const have = await columnsOf(client, table);
        const result = await client.query(
          `select ${listOf(columns, have)} from ${quoted(table)}
            where $1::text is null or "id"::text > $1::text
            order by "id"::text limit $2`,
          [after, limit],
        );
        return result.rows as Record<string, unknown>[];
      }),
    rowsWhere: (table, columns, key, values) =>
      readOnly(async (client) => {
        if (values.length === 0 || !(await exists(client, table))) return [];
        const have = await columnsOf(client, table);
        const result = await client.query(
          `select ${listOf(columns, have)} from ${quoted(table)}
            where ${quoted(key)}::text = any($1::text[])
            order by "id"::text`,
          [values],
        );
        return result.rows as Record<string, unknown>[];
      }),
    close: () => pool.end(),
  };
}
