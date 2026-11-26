/**
 * The object store that stands in for the hosted one on this machine and in
 * CI. Used by `pnpm dev`, by the smoke suite and by this package's own tests.
 * Never part of a deployment.
 */
import { localBuckets, localDev, type AppEnv } from '@studio/config/env';
import { startLocalStorage, type LocalStorage } from './server.ts';
import type { Credentials } from './signature.ts';

export {
  startLocalStorage,
  type LocalBucket,
  type LocalStorage,
  type LocalStorageOptions,
} from './server.ts';
export { MIN_PART_BYTES } from './store.ts';
export type { Credentials } from './signature.ts';

export interface LocalStoreOptions {
  environment: AppEnv;
  port: number;
  dataDir: string;
  /** The origins of the admin: only their pages may upload from a browser. */
  allowedOrigins: string[];
  /** Default: the fixed local ones, which are not secrets. */
  credentials?: Credentials;
  /** Where it listens. Default: this machine only. The self-hosted stack's container listens on all. */
  host?: string;
}

export interface LocalStore extends LocalStorage {
  /** The environment variables that point an application at this store. */
  readonly env: Record<string, string>;
}

/** Starts a local store with the two buckets of one environment: a private one and a public one. */
export async function startLocalStore(options: LocalStoreOptions): Promise<LocalStore> {
  const credentials = options.credentials ?? {
    accessKeyId: localDev.storage.accessKeyId,
    secretAccessKey: localDev.storage.secretAccessKey,
  };
  const buckets = localBuckets(options.environment);
  const storage = await startLocalStorage({
    port: options.port,
    ...(options.host === undefined ? {} : { host: options.host }),
    dataDir: options.dataDir,
    credentials,
    region: localDev.storage.region,
    buckets: [
      { name: buckets.originals, public: false },
      { name: buckets.derivatives, public: true },
    ],
    allowedOrigins: options.allowedOrigins,
  });
  return {
    ...storage,
    env: {
      STORAGE_ENDPOINT: storage.url,
      STORAGE_REGION: localDev.storage.region,
      STORAGE_ACCESS_KEY_ID: credentials.accessKeyId,
      STORAGE_SECRET_ACCESS_KEY: credentials.secretAccessKey,
      STORAGE_BUCKET_ORIGINALS: buckets.originals,
      STORAGE_BUCKET_DERIVATIVES: buckets.derivatives,
      MEDIA_URL: `${storage.url}/${buckets.derivatives}`,
    },
  };
}
