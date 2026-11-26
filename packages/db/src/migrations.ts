/**
 * Applying migrations. This module connects as the `migrator` role, so it is used
 * by the deploy pipeline and by the local stack only, never by the application.
 */
import { fileURLToPath } from 'node:url';
import type { AppEnv } from '@studio/config/env';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** The pipeline tried to migrate a database that belongs to another environment. */
export class WrongDatabaseForEnvironment extends Error {
  constructor(expected: AppEnv, actual: string) {
    super(
      `This database is marked "${actual}", but the migration was started for "${expected}". ` +
        'Nothing was changed.',
    );
    this.name = 'WrongDatabaseForEnvironment';
  }
}

async function readMarker(client: pg.Client): Promise<string | undefined> {
  const exists = await client.query<{ present: boolean }>(
    `select to_regclass('public.platform_meta') is not null as present`,
  );
  if (exists.rows[0]?.present !== true) return undefined;
  const marker = await client.query<{ value: string }>(
    `select value from platform_meta where key = 'app_env'`,
  );
  return marker.rows[0]?.value;
}

/**
 * Applies pending migrations, then marks the database with its environment.
 *
 * A database is marked once, when it is first provisioned. If it already carries
 * another environment's marker, this refuses before changing anything.
 */
export async function migrateAndMark(migratorUrl: string, environment: AppEnv): Promise<void> {
  const client = new pg.Client({ connectionString: migratorUrl });
  await client.connect();
  try {
    const before = await readMarker(client);
    if (before !== undefined && before !== environment) {
      throw new WrongDatabaseForEnvironment(environment, before);
    }
    await migrate(drizzle({ client }), { migrationsFolder });
    await client.query(
      `insert into platform_meta (key, value) values ('app_env', $1) on conflict (key) do nothing`,
      [environment],
    );
  } finally {
    await client.end();
  }
}
