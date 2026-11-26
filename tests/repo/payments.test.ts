/**
 * Only the jobs app speaks to Stripe (ADR 0051). The key and the webhook
 * secret are named by the env schema and read by the jobs app's container,
 * and the one file of calls is the only code that addresses Stripe's API.
 * The web app, the command layer and every other package hold neither.
 */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file: string): string => readFileSync(`${root}${file}`, 'utf8');

const source = [
  ...globSync('apps/*/src/**/*.{ts,tsx}', { cwd: root }),
  ...globSync('packages/*/src/**/*.{ts,tsx}', { cwd: root }),
]
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !/\.test\.tsx?$/.test(file));

describe('who speaks to Stripe', () => {
  it('names the key and the webhook secret in the env schema and the jobs app only', () => {
    const naming = source.filter((file) =>
      /STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET/.test(read(file)),
    );
    expect(naming.sort()).toEqual([
      'apps/jobs/src/container.ts',
      'packages/config/src/env-stand-ins.ts',
      'packages/config/src/env.ts',
    ]);
  });

  it('addresses Stripe’s API from one file of calls', () => {
    const calling = source.filter((file) =>
      /api\.stripe\.com|\/v1\/checkout|\/v2\/core\//.test(read(file)),
    );
    expect(calling).toEqual(['apps/jobs/src/functions/payments/stripe-calls.ts']);
  });
});
