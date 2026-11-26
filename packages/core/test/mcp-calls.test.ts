/**
 * The calls to a studio's MCP servers against Postgres (ADR 0057): each is
 * kept before it runs, one over a limit is kept as limited and does not run,
 * and the owner reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_CALLS_PER_SENDER } from '../src/mcp/domain/index.ts';
import { commands } from '../src/commands.ts';
import { asSystem } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('mcp-calls');
});

afterAll(async () => {
  await site.close();
});

const routes = () => asSystem('mcp', site.studioId);

const admit = (caller: string) =>
  run(
    site.kernel.run(
      commands.mcp.admit,
      { server: 'public', caller, userId: null, clientId: null, tool: 'booking_availability' },
      routes(),
    ),
  ) as Promise<{ callId: string; admitted: boolean }>;

describe('calls to the MCP servers', () => {
  it('are kept, and one sender is held to its limit a minute', async () => {
    for (let n = 0; n < PUBLIC_CALLS_PER_SENDER; n += 1) {
      expect((await admit('busy-sender')).admitted).toBe(true);
    }
    expect((await admit('busy-sender')).admitted).toBe(false);
    // Somebody else is not held to another's limit.
    expect((await admit('quiet-sender')).admitted).toBe(true);
  });

  it('get their outcome once they ran, and the owner reads them', async () => {
    const { callId } = await admit('reader');
    await run(site.kernel.run(commands.mcp.settle, { callId, outcome: 'done' }, routes()));
    const calls = (await run(site.kernel.run(commands.mcp.calls, {}, site.owner))) as {
      tool: string;
      outcome: string | null;
    }[];
    expect(calls.some((call) => call.outcome === 'done')).toBe(true);
    expect(calls.some((call) => call.outcome === 'limited')).toBe(true);
    expect(JSON.stringify(calls)).not.toContain('busy-sender');
  });

  it('are kept only by the routes, and read only by the owner', async () => {
    expect(
      await codeOf(
        site.kernel.run(
          commands.mcp.admit,
          { server: 'public', caller: 'x', userId: null, clientId: null, tool: 'x' },
          site.owner,
        ),
      ),
    ).toBe('forbidden');
    expect(await codeOf(site.kernel.run(commands.mcp.calls, {}, site.staff))).toBe('forbidden');
  });
});
