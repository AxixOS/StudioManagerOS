import pg from 'pg';

/**
 * Runs one statement over a fresh connection and returns its rows.
 * For tests that inspect what the application wrote, or tamper with it as the
 * superuser to prove a guard holds. Never part of the application.
 */
export async function runSql<Row extends Record<string, unknown>>(
  url: string,
  text: string,
  params: unknown[] = [],
): Promise<Row[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query<Row>(text, params);
    return result.rows;
  } finally {
    await client.end();
  }
}
