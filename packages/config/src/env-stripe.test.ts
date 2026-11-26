import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';
import { base, problemsOf, TEST_STRIPE } from './env-test-helpers.ts';
import { localDev } from './local-dev.ts';

const STAND_IN = 'http://stripe.localhost:3120';

describe('Stripe on this machine is the stand-in (ADR 0051)', () => {
  it('gives a developer machine the stand-in, with its own key and secret', () => {
    const env = parseEnv({});
    expect(env.STRIPE_API_URL).toBe('http://stripe.localhost:3020');
    expect(env.STRIPE_SECRET_KEY).toBe(localDev.stripe.secretKey);
    expect(env.STRIPE_WEBHOOK_SECRET).toBe(localDev.stripe.webhookSecret);
  });

  it('lets a developer machine use Stripe’s test mode with a test key, and then no stand-in', () => {
    const env = parseEnv({ STRIPE_SECRET_KEY: TEST_STRIPE, STRIPE_WEBHOOK_SECRET: 'whsec_x' });
    expect(env.STRIPE_API_URL).toBeUndefined();
    expect(env.STRIPE_SECRET_KEY).toBe(TEST_STRIPE);
  });

  it('gives the suite the stand-in only when it names it, and never Stripe itself', () => {
    expect(parseEnv(base('test')).STRIPE_SECRET_KEY).toBeUndefined();
    const env = parseEnv(base('test', { STRIPE_API_URL: STAND_IN }));
    expect(env.STRIPE_SECRET_KEY).toBe(localDev.stripe.secretKey);
    expect(problemsOf(base('test', { STRIPE_SECRET_KEY: TEST_STRIPE }))).toEqual([
      'STRIPE_API_URL must name the stand-in in test: the suite never reaches Stripe',
    ]);
  });

  it('never hands the stand-in a real key', () => {
    expect(problemsOf({ STRIPE_API_URL: STAND_IN, STRIPE_SECRET_KEY: TEST_STRIPE })).toEqual([
      'STRIPE_SECRET_KEY must be the local value while STRIPE_API_URL names the stand-in',
    ]);
    expect(problemsOf({ STRIPE_API_URL: STAND_IN, STRIPE_WEBHOOK_SECRET: 'whsec_real' })).toEqual([
      'STRIPE_WEBHOOK_SECRET must be the local value while STRIPE_API_URL names the stand-in',
    ]);
  });

  it('keeps the stand-in on this machine, in development and test', () => {
    for (const appEnv of ['preview', 'production']) {
      expect(problemsOf(base(appEnv, { STRIPE_API_URL: STAND_IN })), appEnv).toContain(
        'STRIPE_API_URL is a local stand-in for Stripe: only in development and test, and only on this machine',
      );
    }
    expect(problemsOf({ STRIPE_API_URL: 'https://api.stripe.invalid' })).toEqual([
      'STRIPE_API_URL is a local stand-in for Stripe: only in development and test, and only on this machine',
    ]);
  });
});
