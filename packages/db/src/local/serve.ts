// `pnpm dev`: the development database. Its data persists in .local/postgres between runs.
import { fileURLToPath } from 'node:url';
import { localDev } from '@studio/config/env';
import { connectDatabase } from '../index.ts';
import { seedDemoStudios, startLocalPostgres } from './index.ts';

const dataDir = fileURLToPath(new URL('../../../../.local/postgres', import.meta.url));

const postgres = await startLocalPostgres({
  environment: 'development',
  dataDir,
  port: localDev.port,
});

const db = connectDatabase({ url: postgres.appUrl, environment: 'development' });
try {
  await seedDemoStudios(db);
} finally {
  await db.close();
}

console.log(
  `Development Postgres is ready on ${localDev.host}:${postgres.port}, ` +
    'with the two demo studios. Data is kept in .local/postgres.',
);

const stop = (): void => {
  void postgres.stop().finally(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
