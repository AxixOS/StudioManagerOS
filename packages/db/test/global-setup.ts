import type { TestProject } from 'vitest/node';
import { connectDatabase } from '../src/index.ts';
import { seedDemoStudios, startLocalPostgres } from '../src/local/index.ts';
import { seedIsolationFixture } from './fixture.ts';

export interface TestPostgres {
  appUrl: string;
  migratorUrl: string;
  superuserUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    postgres: TestPostgres;
  }
}

/** Starts a throwaway Postgres, migrates it from zero, and seeds studios A and B. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const postgres = await startLocalPostgres({ environment: 'test' });

  const db = connectDatabase({ url: postgres.appUrl, environment: 'test' });
  try {
    await seedDemoStudios(db);
    // Twice on purpose: the seed must be safe to run again.
    await seedDemoStudios(db);
    await seedIsolationFixture(db);
  } finally {
    await db.close();
  }

  project.provide('postgres', {
    appUrl: postgres.appUrl,
    migratorUrl: postgres.migratorUrl,
    superuserUrl: postgres.superuserUrl,
  });

  return async () => {
    await postgres.stop();
  };
}
