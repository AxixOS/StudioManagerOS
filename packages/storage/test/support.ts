import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage, storageConfig, type Storage } from '../src/index.ts';
import { startLocalStore, type LocalStore } from '../src/local/index.ts';

/** The origin the test store lets a browser upload from. */
export const ADMIN_ORIGIN = 'http://localhost:3000';

export interface TestStore {
  local: LocalStore;
  storage: Storage;
  /** The address of an object in a bucket, as the S3 API has it. */
  objectUrl(bucket: 'originals' | 'derivatives', key: string): string;
  stop(): Promise<void>;
  /** Where the store keeps an object's bytes on disk. For a test that takes them away behind its back. */
  filePath: (bucket: 'originals' | 'derivatives', key: string) => string;
}

/** A local store on a free port with nothing in it, and the application's adapter pointed at it. */
export async function startTestStore(): Promise<TestStore> {
  const dataDir = await mkdtemp(join(tmpdir(), 'studio-storage-test-'));
  const local = await startLocalStore({
    environment: 'test',
    port: 0,
    dataDir,
    allowedOrigins: [ADMIN_ORIGIN],
  });
  const env = local.env as Parameters<typeof storageConfig>[0];
  const storage = createStorage(storageConfig(env));
  const names = {
    originals: env.STORAGE_BUCKET_ORIGINALS,
    derivatives: env.STORAGE_BUCKET_DERIVATIVES,
  };
  return {
    local,
    storage,
    filePath: (bucket, key) => join(dataDir, names[bucket], 'objects', ...key.split('/')),
    objectUrl: (bucket, key) => `${local.url}/${names[bucket]}/${key}`,
    async stop() {
      storage.close();
      await local.stop();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

/** Bytes that are not all the same, so a wrong order or a missing piece shows. */
export function bytes(length: number, seed = 1): Buffer {
  const buffer = Buffer.alloc(length);
  let value = seed;
  for (let index = 0; index < length; index++) {
    value = (value * 1103515245 + 12345) & 0x7fffffff;
    buffer[index] = value & 0xff;
  }
  return buffer;
}
