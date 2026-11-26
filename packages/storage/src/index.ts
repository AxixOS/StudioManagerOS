import type { Env } from '@studio/config/env';
import { createStorage, type Storage, type StorageConfig } from './storage.ts';

export {
  createStorage,
  wasRefused,
  type BucketName,
  type Storage,
  type StorageConfig,
  type StoredObject,
  type UploadedPart,
} from './storage.ts';
export {
  PART_LINK_SECONDS,
  planUpload,
  UPLOAD_LINK_SECONDS,
  type UploadPlan,
  type UploadRequest,
} from './upload-plan.ts';

type StorageEnv = Pick<
  Env,
  | 'STORAGE_ENDPOINT'
  | 'STORAGE_REGION'
  | 'STORAGE_ACCESS_KEY_ID'
  | 'STORAGE_SECRET_ACCESS_KEY'
  | 'STORAGE_BUCKET_ORIGINALS'
  | 'STORAGE_BUCKET_DERIVATIVES'
  | 'MEDIA_URL'
>;

export const storageConfig = (env: StorageEnv): StorageConfig => ({
  endpoint: env.STORAGE_ENDPOINT,
  region: env.STORAGE_REGION,
  accessKeyId: env.STORAGE_ACCESS_KEY_ID,
  secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
  buckets: { originals: env.STORAGE_BUCKET_ORIGINALS, derivatives: env.STORAGE_BUCKET_DERIVATIVES },
  mediaUrl: env.MEDIA_URL,
});

/** The object store of this process, from its validated environment. */
export const storageFromEnv = (env: StorageEnv): Storage => createStorage(storageConfig(env));
