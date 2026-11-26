import { connectDatabase } from '@studio/db';
import { seedDemoStudios, startLocalPostgres } from '@studio/db/local';
import type { TestProject } from 'vitest/node';

export interface TestPostgres {
  appUrl: string;
  superuserUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    postgres: TestPostgres;
  }
}

/** A throwaway Postgres, migrated from zero, with the two demo studios and their people. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const postgres = await startLocalPostgres({ environment: 'test' });
  const db = connectDatabase({ url: postgres.appUrl, environment: 'test' });
  try {
    await seedDemoStudios(db);
  } finally {
    await db.close();
  }
  project.provide('postgres', { appUrl: postgres.appUrl, superuserUrl: postgres.superuserUrl });
  return async () => {
    await postgres.stop();
  };
}
