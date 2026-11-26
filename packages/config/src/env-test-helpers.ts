/** What the tests of the environment share: a complete, safe environment to break one thing at a time. */
import { EnvError, parseEnv, type EnvSource } from './env.ts';

// Built at runtime so no key-shaped literal sits in the repository.
export const fakeKey = (...parts: string[]): string =>
  [...parts, 'notARealKeyUsedOnlyInTests'].join('_');
export const LIVE_STRIPE = fakeKey('sk', 'live');
export const TEST_STRIPE = fakeKey('sk', 'test');
export const RESTRICTED_TEST_STRIPE = fakeKey('rk', 'test');
export const EMAIL_KEY = fakeKey('re');

export const STORAGE_SECRET = fakeKey('storage');
export const MODEL_KEY = fakeKey('sk', 'ant');
export const PLACES_KEY = fakeKey('places');
export const CALENDAR_SECRET = fakeKey('calendar');

/** A hosted object store, as a deployed build names it. On a developer machine the local one is the default. */
export const hostedStorage = (appEnv: string): EnvSource =>
  appEnv === 'development' || appEnv === 'test'
    ? {}
    : {
        STORAGE_ENDPOINT: 'https://account.storage.invalid',
        STORAGE_ACCESS_KEY_ID: 'only-for-these-tests',
        STORAGE_SECRET_ACCESS_KEY: STORAGE_SECRET,
        STORAGE_BUCKET_ORIGINALS: `studio-originals-${appEnv}`,
        STORAGE_BUCKET_DERIVATIVES: `studio-derivatives-${appEnv}`,
        MEDIA_URL: 'https://media.studio.invalid',
      };

/** A complete, safe environment as a deployed build would have it. Tests break one thing at a time. */
export const base = (appEnv: string, extra: EnvSource = {}): EnvSource => ({
  NODE_ENV: 'production',
  APP_ENV: appEnv,
  DATABASE_URL: 'postgres://app_user@db.invalid/studio',
  APP_URL: 'https://app.studio.invalid',
  AUTH_SECRET: 'only-for-these-tests-0123456789abcdef',
  SITES_DOMAIN: 'sites.studio.invalid',
  EMAIL_FROM: 'no-reply@studio.invalid',
  ...hostedStorage(appEnv),
  // Production answers from the real model, so a complete production environment names it.
  ...(appEnv === 'production' ? { AI_MODEL: 'anthropic', ANTHROPIC_API_KEY: MODEL_KEY } : {}),
  ...extra,
});

export const problemsOf = (source: EnvSource): readonly string[] => {
  try {
    parseEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return error.problems;
    throw error;
  }
  return [];
};
