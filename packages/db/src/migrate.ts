// `pnpm db:migrate`: run by the deploy pipeline, as the `migrator` role.
import { getMigratorEnv } from '@studio/config/env';
import { expectedMigrations } from './journal.ts';
import { migrateAndMark } from './migrations.ts';

const env = getMigratorEnv();
await migrateAndMark(env.DATABASE_MIGRATOR_URL, env.APP_ENV);
console.log(`Database is at migration ${expectedMigrations} and marked "${env.APP_ENV}".`);
