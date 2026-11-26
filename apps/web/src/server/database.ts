import { getEnv } from '@studio/config/env';
import { connectDatabase, type Database } from '@studio/db';

// Kept on globalThis so development hot reloads reuse one pool instead of opening a new one each time.
const holder = globalThis as typeof globalThis & { studioDatabase?: Database };

/** The application's database door (see `@studio/db`). Created on first use. */
export function getDatabase(): Database {
  if (holder.studioDatabase === undefined) {
    const env = getEnv();
    holder.studioDatabase = connectDatabase({ url: env.DATABASE_URL, environment: env.APP_ENV });
  }
  return holder.studioDatabase;
}
