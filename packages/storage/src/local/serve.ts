// `pnpm dev`: the development object store. Its files persist in .local/storage between runs.
import { fileURLToPath } from 'node:url';
import { localDev } from '@studio/config/env';
import { startLocalStore } from './index.ts';

const dataDir = fileURLToPath(new URL('../../../../.local/storage', import.meta.url));

const store = await startLocalStore({
  environment: 'development',
  port: localDev.storage.port,
  dataDir,
  allowedOrigins: [localDev.appUrl],
});

console.log(
  `Development object store is ready on ${store.url}. ` +
    'Files are kept in .local/storage; only the admin on this machine may upload.',
);

const stop = (): void => {
  void store.stop().finally(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
