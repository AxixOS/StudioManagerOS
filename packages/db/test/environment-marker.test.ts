/**
 * On 27 Sep 2026 a staging instance of the old system ran against the live
 * database and could have emailed real customers. Here every database declares
 * which environment it belongs to, and both the application and the migration
 * command refuse a database that belongs to another one.
 */
import { describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { DatabaseEnvironmentMismatch, expectedMigrations } from '../src/index.ts';
import { demoStudios } from '../src/local/index.ts';
import { migrateAndMark, WrongDatabaseForEnvironment } from '../src/migrations.ts';
import { asSuperuser, openDatabase } from './helpers.ts';

const marker = (): Promise<string | undefined> =>
  asSuperuser(async (client) => {
    const result = await client.query<{ value: string }>(
      `select value from platform_meta where key = 'app_env'`,
    );
    return result.rows[0]?.value;
  });

describe('environment marker', () => {
  it('the test database is marked "test"', async () => {
    expect(await marker()).toBe('test');
  });

  it.each(['preview', 'production', 'development'] as const)(
    'an application running as "%s" cannot use the test database',
    async (environment) => {
      const db = openDatabase({ environment });
      try {
        await expect(
          db.withStudio(demoStudios.a.id, () => Promise.resolve('reached')),
        ).rejects.toBeInstanceOf(DatabaseEnvironmentMismatch);
        await expect(db.health()).rejects.toBeInstanceOf(DatabaseEnvironmentMismatch);
      } finally {
        await db.close();
      }
    },
  );

  it('an application running as "test" can', async () => {
    const db = openDatabase();
    try {
      expect(await db.health()).toEqual({
        environment: 'test',
        migrationsApplied: expectedMigrations,
      });
    } finally {
      await db.close();
    }
  });

  it('a migration started for another environment refuses and changes nothing', async () => {
    const { migratorUrl } = inject('postgres');
    await expect(migrateAndMark(migratorUrl, 'production')).rejects.toBeInstanceOf(
      WrongDatabaseForEnvironment,
    );
    expect(await marker()).toBe('test');
  });

  it('running the migrations again applies nothing new', async () => {
    const { migratorUrl } = inject('postgres');
    await migrateAndMark(migratorUrl, 'test');
    const applied = await asSuperuser(async (client) => {
      const result = await client.query<{ applied: number }>(
        'select count(*)::int as applied from drizzle.__drizzle_migrations',
      );
      return result.rows[0]?.applied;
    });
    expect(applied).toBe(expectedMigrations);
  });
});
