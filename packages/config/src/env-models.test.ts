import { describe, expect, it } from 'vitest';
import { parseEnv, type EnvSource } from './env.ts';
import { base, CALENDAR_SECRET, MODEL_KEY, PLACES_KEY, problemsOf } from './env-test-helpers.ts';

describe('models and Google are paid for, so they are guarded', () => {
  it('gives a developer machine and the suite the stand-in without any variable', () => {
    for (const source of [{}, base('test')] as EnvSource[]) {
      const env = parseEnv(source);
      expect(env.AI_MODEL).toBe('stand-in');
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.GOOGLE_PLACES_API_KEY).toBeUndefined();
      expect(env.OUTBOUND_LOCAL_HOSTS).toEqual([]);
    }
  });

  it('lets a developer machine use the real model and the real Places, with keys', () => {
    const env = parseEnv({
      AI_MODEL: 'anthropic',
      ANTHROPIC_API_KEY: MODEL_KEY,
      GOOGLE_PLACES_API_KEY: PLACES_KEY,
      AI_INFERENCE_GEO: 'us',
    });
    expect(env).toMatchObject({ AI_MODEL: 'anthropic', AI_INFERENCE_GEO: 'us' });
    expect(problemsOf({ AI_MODEL: 'anthropic' })).toEqual([
      'ANTHROPIC_API_KEY is required when AI_MODEL=anthropic',
    ]);
  });

  it('never lets the suite reach a paid service', () => {
    expect(
      problemsOf(
        base('test', {
          AI_MODEL: 'anthropic',
          ANTHROPIC_API_KEY: MODEL_KEY,
          GOOGLE_PLACES_API_KEY: PLACES_KEY,
        }),
      ),
    ).toEqual([
      'AI_MODEL must be "stand-in" in test: the suite never calls a paid API',
      'ANTHROPIC_API_KEY must not be set in test: the suite never calls a paid API',
      'GOOGLE_PLACES_API_KEY must not be set in test: the suite never calls a paid API',
    ]);
  });

  it('never lets production answer from the stand-in', () => {
    expect(problemsOf(base('production', { AI_MODEL: 'stand-in' }))).toEqual([
      'AI_MODEL must be "anthropic" in production: a studio never gets an answer from the stand-in',
    ]);
    expect(problemsOf(base('production', { AI_MODEL: undefined }))).toEqual([
      'AI_MODEL must be "anthropic" in production: a studio never gets an answer from the stand-in',
    ]);
    // A preview may run on either.
    expect(parseEnv(base('preview')).AI_MODEL).toBe('stand-in');
  });

  it('lets the website reader fetch from this machine only where a fixture site can be', () => {
    const local = parseEnv(
      base('test', {
        OUTBOUND_LOCAL_HOSTS: ' 127.0.0.1:3190, Lichtwerk.localhost:3191 ',
        PLACES_URL: 'http://places.localhost:3192/',
      }),
    );
    expect(local.OUTBOUND_LOCAL_HOSTS).toEqual(['127.0.0.1:3190', 'lichtwerk.localhost:3191']);
    expect(local.PLACES_URL).toBe('http://places.localhost:3192');

    for (const appEnv of ['preview', 'production']) {
      expect(
        problemsOf(
          base(appEnv, {
            OUTBOUND_LOCAL_HOSTS: '127.0.0.1:3190',
            PLACES_URL: 'http://127.0.0.1:3192',
          }),
        ),
        appEnv,
      ).toEqual([
        'PLACES_URL is a local stand-in for Google: only in development and test, and only on this machine',
        'OUTBOUND_LOCAL_HOSTS must not be set outside development and test: the website reader reaches public addresses only',
      ]);
    }
  });

  it('refuses a stand-in for Google that is somewhere else, and a "local" address that is not', () => {
    expect(problemsOf({ PLACES_URL: 'https://places.elsewhere.invalid' })).toEqual([
      'PLACES_URL is a local stand-in for Google: only in development and test, and only on this machine',
    ]);
    expect(
      problemsOf({ OUTBOUND_LOCAL_HOSTS: '10.0.0.5:8080, 127.0.0.1, localhost.evil.example:80' }),
    ).toEqual([
      'OUTBOUND_LOCAL_HOSTS: "10.0.0.5:8080" is not an address on this machine with a port',
      'OUTBOUND_LOCAL_HOSTS: "127.0.0.1" is not an address on this machine with a port',
      'OUTBOUND_LOCAL_HOSTS: "localhost.evil.example:80" is not an address on this machine with a port',
    ]);
  });

  it('gives a developer machine the stand-in for Google’s calendar, and the suite only when asked', () => {
    expect(parseEnv({}).GOOGLE_CALENDAR_URL).toBe('http://google.localhost:3020');
    expect(parseEnv(base('test')).GOOGLE_CALENDAR_URL).toBeUndefined();
    const client = { GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: CALENDAR_SECRET };
    // A real client on a developer machine means the real Google, read only.
    expect(parseEnv(client).GOOGLE_CALENDAR_URL).toBeUndefined();
    expect(problemsOf(base('test', client))).toEqual([
      'GOOGLE_CLIENT_ID must not be set in test: the suite never calls a paid API',
      'GOOGLE_CLIENT_SECRET must not be set in test: the suite never calls a paid API',
    ]);
    expect(problemsOf({ GOOGLE_CLIENT_ID: 'client' })).toEqual([
      'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set together or not at all',
    ]);
    for (const appEnv of ['preview', 'production']) {
      expect(
        problemsOf(base(appEnv, { GOOGLE_CALENDAR_URL: 'http://google.localhost:3020' })),
        appEnv,
      ).toEqual([
        'GOOGLE_CALENDAR_URL is a local stand-in for Google: only in development and test, and only on this machine',
      ]);
    }
    expect(problemsOf({ GOOGLE_CALENDAR_URL: 'https://google.elsewhere.invalid' })).toEqual([
      'GOOGLE_CALENDAR_URL is a local stand-in for Google: only in development and test, and only on this machine',
    ]);
    expect(problemsOf(base('test', client)).join(' ')).not.toContain(CALENDAR_SECRET);
  });

  it('never shows a key in a message', () => {
    const problems = problemsOf(
      base('test', { ANTHROPIC_API_KEY: MODEL_KEY, GOOGLE_PLACES_API_KEY: PLACES_KEY }),
    );
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join(' ')).not.toContain(MODEL_KEY);
    expect(problems.join(' ')).not.toContain(PLACES_KEY);
  });
});
