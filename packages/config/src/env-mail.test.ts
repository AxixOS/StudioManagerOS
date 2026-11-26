import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';
import { base, problemsOf } from './env-test-helpers.ts';

const STAND_IN = 'http://resend.localhost:3120';
const RESEND = 'https://api.resend.com';

describe('studio email on this machine is a stand-in (ADR 0059)', () => {
  it('gives a developer machine Resend’s stand-in, the inbound domain and its local secret', () => {
    const env = parseEnv({});
    expect(env.RESEND_API_URL).toBe('http://resend.localhost:3020');
    expect(env.INBOUND_DOMAIN).toBe('inbound.localhost');
    expect(env.INBOUND_WEBHOOK_SECRET).toMatch(/^whsec_/);
  });

  it('lets the suite reach Resend’s stand-in only, never Resend', () => {
    expect(problemsOf(base('test', { RESEND_API_URL: STAND_IN }))).toEqual([]);
    expect(problemsOf(base('test', { RESEND_API_URL: RESEND }))).toEqual([
      'RESEND_API_URL must name the stand-in in test: the suite never reaches Resend',
    ]);
  });

  it('keeps the stand-in on this machine, in development and test', () => {
    expect(problemsOf(base('preview', { RESEND_API_URL: STAND_IN }))).toEqual([
      'RESEND_API_URL is a local stand-in for Resend: only in development and test, and only on this machine',
    ]);
    expect(problemsOf(base('production', { RESEND_API_URL: RESEND }))).toEqual([]);
  });
});
