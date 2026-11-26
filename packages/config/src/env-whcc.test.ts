import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';
import { base, problemsOf } from './env-test-helpers.ts';

const STAND_IN = 'http://whcc.localhost:3120/api';
const STAGE = 'https://apis-stage.whcc.com/api';
const LIVE = 'https://apis.whcc.com/api';

describe('the print lab is a stand-in on this machine, and live only in production (ADR 0055)', () => {
  it('gives a developer machine the stand-in, and the jobs app’s own address for its events', () => {
    const env = parseEnv({});
    expect(env.WHCC_API_URL).toBe('http://whcc.localhost:3020/api');
    expect(env.JOBS_PUBLIC_URL).toBe('http://127.0.0.1:3010');
  });

  it('lets the suite use the stand-in only, never WHCC, not even its stage host', () => {
    expect(problemsOf(base('test', { WHCC_API_URL: STAND_IN }))).toEqual([]);
    expect(problemsOf(base('test', { WHCC_API_URL: STAGE }))).toEqual([
      'WHCC_API_URL must name the stand-in in test: the suite never reaches WHCC',
    ]);
  });

  it('keeps the live lab for production, and the stage host for a preview', () => {
    expect(problemsOf(base('preview', { WHCC_API_URL: STAGE }))).toEqual([]);
    expect(problemsOf(base('preview', { WHCC_API_URL: LIVE }))).toEqual([
      'WHCC_API_URL names the live lab: only production may place real orders',
    ]);
    expect(problemsOf(base('production', { WHCC_API_URL: LIVE }))).toEqual([]);
  });

  it('keeps the stand-in on this machine, in development and test', () => {
    expect(problemsOf(base('preview', { WHCC_API_URL: STAND_IN }))).toEqual([
      'WHCC_API_URL is a local stand-in for WHCC: only in development and test, and only on this machine',
    ]);
  });
});
