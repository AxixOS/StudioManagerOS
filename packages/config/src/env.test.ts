import { describe, expect, it } from 'vitest';
import { APP_ENVS, EnvError, localAuthSecret, parseEnv, parseMigratorEnv } from './env.ts';
import {
  base,
  EMAIL_KEY,
  LIVE_STRIPE,
  problemsOf,
  RESTRICTED_TEST_STRIPE,
  STORAGE_SECRET,
  TEST_STRIPE,
} from './env-test-helpers.ts';

const nonProduction = APP_ENVS.filter((name) => name !== 'production');

describe('side-effect guard', () => {
  it.each(APP_ENVS)('accepts %s with side effects sandboxed', (appEnv) => {
    expect(parseEnv(base(appEnv)).SIDE_EFFECTS).toBe('sandbox');
  });

  it.each(nonProduction)('refuses SIDE_EFFECTS=live in %s', (appEnv) => {
    expect(problemsOf(base(appEnv, { SIDE_EFFECTS: 'live' }))).toEqual([
      'SIDE_EFFECTS=live is only allowed when APP_ENV=production',
    ]);
  });

  it('accepts SIDE_EFFECTS=live in production, with the email provider key', () => {
    const env = parseEnv(base('production', { SIDE_EFFECTS: 'live', RESEND_API_KEY: EMAIL_KEY }));
    expect(env.SIDE_EFFECTS).toBe('live');
  });

  it('refuses SIDE_EFFECTS=live without a way to send email', () => {
    const problems = problemsOf(base('production', { SIDE_EFFECTS: 'live' }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('RESEND_API_KEY is required');
  });

  it.each(nonProduction)('refuses an email provider key in %s', (appEnv) => {
    expect(problemsOf(base(appEnv, { RESEND_API_KEY: EMAIL_KEY }))).toHaveLength(1);
  });

  it.each(nonProduction)('refuses a live Stripe key in %s', (appEnv) => {
    expect(problemsOf(base(appEnv, { STRIPE_SECRET_KEY: LIVE_STRIPE }))).toContain(
      'STRIPE_SECRET_KEY must be a test key (sk_test_ or rk_test_) outside production',
    );
  });

  it.each(['development', 'preview'])('accepts Stripe test keys in %s', (appEnv) => {
    expect(problemsOf(base(appEnv, { STRIPE_SECRET_KEY: TEST_STRIPE }))).toEqual([]);
    expect(problemsOf(base(appEnv, { STRIPE_SECRET_KEY: RESTRICTED_TEST_STRIPE }))).toEqual([]);
  });

  it('accepts live credentials in production', () => {
    const env = parseEnv(
      base('production', {
        SIDE_EFFECTS: 'live',
        RESEND_API_KEY: EMAIL_KEY,
        STRIPE_SECRET_KEY: LIVE_STRIPE,
      }),
    );
    expect(env.APP_ENV).toBe('production');
  });

  it('reports every problem at once', () => {
    const problems = problemsOf(
      base('preview', {
        SIDE_EFFECTS: 'live',
        RESEND_API_KEY: EMAIL_KEY,
        STRIPE_SECRET_KEY: LIVE_STRIPE,
      }),
    );
    expect(problems).toHaveLength(3);
  });

  it.each(APP_ENVS)('refuses migrator credentials in the application (%s)', (appEnv) => {
    const problems = problemsOf(
      base(appEnv, { DATABASE_MIGRATOR_URL: 'postgres://migrator@db.invalid/studio' }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('DATABASE_MIGRATOR_URL');
  });
});

describe('error messages', () => {
  it('name variables but never contain their values', () => {
    const source = base('preview', {
      SIDE_EFFECTS: 'live',
      RESEND_API_KEY: EMAIL_KEY,
      STRIPE_SECRET_KEY: LIVE_STRIPE,
      DATABASE_MIGRATOR_URL: 'postgres://migrator:hunter2@db.invalid/studio',
    });
    let message = '';
    try {
      parseEnv(source);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('RESEND_API_KEY');
    expect(message).not.toContain(EMAIL_KEY);
    expect(message).not.toContain(LIVE_STRIPE);
    expect(message).not.toContain('hunter2');
  });

  it('does not echo an invalid APP_ENV value', () => {
    const problems = problemsOf(base('staging-with-a-typo'));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^APP_ENV: /);
    expect(problems[0]).not.toContain('staging-with-a-typo');
  });
});

describe('defaults', () => {
  it('treats an empty variable as not set', () => {
    expect(problemsOf(base('preview', { RESEND_API_KEY: '', STRIPE_SECRET_KEY: '  ' }))).toEqual(
      [],
    );
  });

  it('assumes development on a developer machine, with the local database', () => {
    const env = parseEnv({ NODE_ENV: 'development' });
    expect(env.APP_ENV).toBe('development');
    expect(env.DATABASE_URL).toContain('127.0.0.1');
  });

  it('makes a production build say which environment it is', () => {
    expect(problemsOf({ ...base('preview'), APP_ENV: undefined })).toEqual([
      expect.stringMatching(/^APP_ENV: /),
    ]);
  });

  it('requires a database URL everywhere except development', () => {
    expect(problemsOf(base('preview', { DATABASE_URL: undefined }))).toEqual([
      expect.stringMatching(/^DATABASE_URL: /),
    ]);
    expect(problemsOf(base('test', { DATABASE_URL: undefined }))).toEqual([
      expect.stringMatching(/^DATABASE_URL: /),
    ]);
  });

  it('gives a developer machine the whole local stack without any variable', () => {
    const env = parseEnv({ NODE_ENV: 'development' });
    expect(env.APP_URL).toBe('http://localhost:3000');
    expect(env.MAILPIT_URL).toBe('http://127.0.0.1:8025');
    expect(env.INNGEST_BASE_URL).toBe('http://127.0.0.1:8288');
    expect(env.SITES_DOMAIN).toBe('localhost');
    expect(env.AUTH_SECRET).toBe(localAuthSecret);
  });

  it.each(['preview', 'production'])(
    'makes a deployed %s name its own address, secret, sites domain and sender',
    (appEnv) => {
      const problems = problemsOf({
        NODE_ENV: 'production',
        APP_ENV: appEnv,
        DATABASE_URL: 'postgres://app_user@db.invalid/studio',
      });
      expect(problems.map((problem) => problem.split(':')[0]).sort()).toEqual([
        'APP_URL',
        'AUTH_SECRET',
        'EMAIL_FROM',
        'MEDIA_URL',
        'SITES_DOMAIN',
        'STORAGE_ACCESS_KEY_ID',
        'STORAGE_BUCKET_DERIVATIVES',
        'STORAGE_BUCKET_ORIGINALS',
        'STORAGE_ENDPOINT',
        'STORAGE_SECRET_ACCESS_KEY',
      ]);
    },
  );

  it('removes a trailing slash from APP_URL', () => {
    expect(parseEnv(base('preview', { APP_URL: 'https://app.studio.invalid/' })).APP_URL).toBe(
      'https://app.studio.invalid',
    );
  });
});

describe('local-only settings stay local', () => {
  it('lets the test suite use the local secret and the mail catcher', () => {
    const env = parseEnv(
      base('test', { AUTH_SECRET: undefined, MAILPIT_URL: 'http://127.0.0.1:8125' }),
    );
    expect(env.AUTH_SECRET).toBe(localAuthSecret);
    expect(env.MAILPIT_URL).toBe('http://127.0.0.1:8125');
  });

  it.each(['preview', 'production'])('refuses the local auth secret in %s', (appEnv) => {
    const problems = problemsOf(base(appEnv, { AUTH_SECRET: localAuthSecret }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('AUTH_SECRET');
    expect(problems[0]).not.toContain(localAuthSecret);
  });

  it('refuses a short auth secret', () => {
    expect(problemsOf(base('preview', { AUTH_SECRET: 'too-short' }))).toEqual([
      expect.stringMatching(/^AUTH_SECRET: /),
    ]);
  });

  it.each(['preview', 'production'])('refuses the mail catcher in %s', (appEnv) => {
    const problems = problemsOf(base(appEnv, { MAILPIT_URL: 'http://127.0.0.1:8025' }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('MAILPIT_URL');
  });

  it('never gives a preview or production a mail catcher or a job dev server by default', () => {
    for (const appEnv of ['preview', 'production']) {
      const env = parseEnv(base(appEnv));
      expect(env.MAILPIT_URL).toBeUndefined();
      expect(env.INNGEST_BASE_URL).toBeUndefined();
    }
  });

  it('lets a preview use a local job dev server, but never production', () => {
    const local = { INNGEST_BASE_URL: 'http://127.0.0.1:8288' };
    expect(problemsOf(base('preview', local))).toEqual([]);
    const problems = problemsOf(base('production', local));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('INNGEST_BASE_URL');
  });

  it('requires https for the app in production', () => {
    const problems = problemsOf(base('production', { APP_URL: 'http://app.studio.invalid' }));
    expect(problems).toEqual(['APP_URL must use https in production']);
  });
});

describe('uploaded files stay in their own environment', () => {
  it('gives a developer machine the local store and its two buckets without any variable', () => {
    const env = parseEnv({ NODE_ENV: 'development' });
    expect(env.STORAGE_ENDPOINT).toBe('http://127.0.0.1:25439');
    expect(env.STORAGE_REGION).toBe('auto');
    expect(env.STORAGE_BUCKET_ORIGINALS).toBe('originals-development');
    expect(env.STORAGE_BUCKET_DERIVATIVES).toBe('derivatives-development');
    // The public reads the derivatives bucket straight from the local store.
    expect(env.MEDIA_URL).toBe('http://127.0.0.1:25439/derivatives-development');
  });

  it('lets the test suite run its own local store on another port', () => {
    const env = parseEnv(base('test', { STORAGE_ENDPOINT: 'http://127.0.0.1:25441/' }));
    expect(env.STORAGE_BUCKET_ORIGINALS).toBe('originals-test');
    expect(env.MEDIA_URL).toBe('http://127.0.0.1:25441/derivatives-test');
  });

  it.each(['development', 'test'])(
    'refuses a store that is not on this machine in %s',
    (appEnv) => {
      const problems = problemsOf(
        base(appEnv, { STORAGE_ENDPOINT: 'https://account.storage.invalid' }),
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('STORAGE_ENDPOINT must be on this machine');
    },
  );

  it.each(['preview', 'production'])('refuses the local store secret in %s', (appEnv) => {
    const local = parseEnv({ NODE_ENV: 'development' }).STORAGE_SECRET_ACCESS_KEY;
    const problems = problemsOf(base(appEnv, { STORAGE_SECRET_ACCESS_KEY: local }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('STORAGE_SECRET_ACCESS_KEY');
    expect(problems[0]).not.toContain(local);
  });

  it('refuses a preview that is pointed at the buckets of production', () => {
    const problems = problemsOf(
      base('preview', {
        STORAGE_BUCKET_ORIGINALS: 'studio-originals-production',
        STORAGE_BUCKET_DERIVATIVES: 'studio-derivatives-production',
      }),
    );
    expect(problems).toEqual([
      'STORAGE_BUCKET_ORIGINALS must end in "-preview": a bucket belongs to one environment',
      'STORAGE_BUCKET_DERIVATIVES must end in "-preview": a bucket belongs to one environment',
    ]);
  });

  it('refuses one bucket for both the private and the public files', () => {
    const problems = problemsOf(
      base('production', { STORAGE_BUCKET_DERIVATIVES: 'studio-originals-production' }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('must be two buckets');
  });

  it('requires https for the store and for the public address in production', () => {
    expect(
      problemsOf(
        base('production', {
          STORAGE_ENDPOINT: 'http://account.storage.invalid',
          MEDIA_URL: 'http://media.studio.invalid',
        }),
      ),
    ).toEqual([
      'STORAGE_ENDPOINT must use https in production',
      'MEDIA_URL must use https in production',
    ]);
  });

  it('lets a preview on this machine use a local store, as the smoke suite does', () => {
    expect(
      problemsOf(
        base('preview', {
          STORAGE_ENDPOINT: 'http://127.0.0.1:25442',
          MEDIA_URL: 'http://127.0.0.1:25442/studio-derivatives-preview',
        }),
      ),
    ).toEqual([]);
  });

  it('never shows the store secret in a message', () => {
    let message = '';
    try {
      parseEnv(base('preview', { STORAGE_BUCKET_ORIGINALS: 'wrong' }));
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('STORAGE_BUCKET_ORIGINALS');
    expect(message).not.toContain(STORAGE_SECRET);
  });
});

describe('migrator environment', () => {
  it('needs APP_ENV and the migrator URL', () => {
    expect(() => parseMigratorEnv({})).toThrow(EnvError);
    expect(
      parseMigratorEnv({
        APP_ENV: 'test',
        DATABASE_MIGRATOR_URL: 'postgres://migrator@db.invalid/studio',
      }).APP_ENV,
    ).toBe('test');
  });
});
