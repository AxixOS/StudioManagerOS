// Runs the platform's own S3-compatible store as a service of the self-hosted
// stack (ADR 0065), keeping a studio's files on a volume of one server.
//
//   node packages/storage/src/local/service.ts
//
// Its settings are `getStoreEnv`'s: APP_ENV (the buckets end in it), STORE_PORT,
// STORE_DATA_DIR, STORE_ALLOWED_ORIGINS (the admin's origin, which uploads from
// a browser), and the key pair the applications sign with. It listens on every
// address of its container: the stack's proxy is in front of it.
import { getStoreEnv } from '@studio/config/env';
import { startLocalStore } from './index.ts';

const env = getStoreEnv();
const store = await startLocalStore({
  environment: env.APP_ENV,
  port: env.STORE_PORT,
  host: '0.0.0.0',
  dataDir: env.STORE_DATA_DIR,
  allowedOrigins: env.STORE_ALLOWED_ORIGINS.split(/[\s,]+/).filter(Boolean),
  credentials: {
    accessKeyId: env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
  },
});
console.log(`Store is ready on port ${String(env.STORE_PORT)}.`);

const stop = (): void => {
  void store.stop().finally(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
