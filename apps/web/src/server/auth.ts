import { createAuth, type Auth } from '@studio/auth';
import { getEnv } from '@studio/config/env';
import { nextCookies } from 'better-auth/next-js';
import { getDatabase } from './database.ts';

const holder = globalThis as typeof globalThis & { studioAuth?: Auth };

/**
 * The web app's auth instance. It is built without `sendMagicLink`, so this
 * process cannot send a sign-in link: it records the request, and the jobs app
 * mints and emails the link.
 */
export function getAuth(): Auth {
  holder.studioAuth ??= createAuth({
    db: getDatabase(),
    env: getEnv(),
    // Lets server actions set and clear the session cookie.
    plugins: [nextCookies()],
  });
  return holder.studioAuth;
}
