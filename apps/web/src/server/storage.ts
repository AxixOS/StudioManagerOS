import { getEnv } from '@studio/config/env';
import { storageFromEnv, type Storage } from '@studio/storage';

// Kept on globalThis so development hot reloads reuse one client.
const holder = globalThis as typeof globalThis & { studioStorage?: Storage };

/**
 * Object storage, as far as the web app uses it: it signs the addresses a
 * browser uploads to. It never carries a file itself, and it never reads one;
 * that is the jobs app's work (ADR 0011).
 */
export function getStorage(): Storage {
  holder.studioStorage ??= storageFromEnv(getEnv());
  return holder.studioStorage;
}
