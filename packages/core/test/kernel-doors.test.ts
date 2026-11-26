/**
 * The doors that are not a person in the admin: what the assistant and MCP
 * clients may do (ADR 0021), and how events reach the job system (ADR 0007).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allCommands } from '../src/commands.ts';
import { createRelay, type Kernel } from '../src/kernel/index.ts';
import { asAssistant, asMcpStudio } from '../src/testing/index.ts';
import { A, auditOf, codeOf, ownerA, sql, staffA } from './helpers.ts';
import { createHarness, ORIGINAL_NAME, probes, studioName, type Harness } from './probes.ts';

let harness: Harness;
let kernel: Kernel;

beforeAll(() => {
  harness = createHarness();
  kernel = harness.kernel;
});

afterAll(async () => {
  await harness.close();
});

describe('AI-facing doors', () => {
  const assistant = asAssistant({ userId: ownerA.userId, studioId: A, role: 'owner' });
  const mcp = asMcpStudio({ userId: ownerA.userId, studioId: A, role: 'owner' });

  it('cannot call a command that is not exposed to them, whatever the role', async () => {
    for (const actor of [assistant, mcp]) {
      expect(await codeOf(kernel.run(probes.write, { name: 'By AI' }, actor))).toBe('forbidden');
      expect(await codeOf(kernel.run(probes.send, { name: 'By AI' }, actor))).toBe('forbidden');
    }
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });

  it('read directly, and the read is audited', async () => {
    const result = await kernel.run(probes.read, {}, assistant);
    expect(result).toEqual({ status: 'done', output: { studioId: A } });
    expect((await auditOf('probe.read')).at(-1)).toMatchObject({
      outcome: 'ok',
      actor_type: 'assistant',
      door: 'assistant',
    });
  });

  it('propose everything else, even a plain change', async () => {
    for (const actor of [assistant, mcp]) {
      const result = await kernel.run(probes.aiWrite, { name: 'By AI' }, actor);
      expect(result.status, actor.kind).toBe('proposed');
    }
    expect(await studioName()).toBe(ORIGINAL_NAME);
    // The same command runs directly for a person in the admin.
    const direct = await kernel.run(probes.aiWrite, { name: ORIGINAL_NAME }, ownerA);
    expect(direct.status).toBe('done');
  });

  it('never act with more rights than the person they act for', async () => {
    // `probe.ai-write` needs `studio:read`: staff hold it, a stranger does not.
    const forStaff = asAssistant({ userId: staffA.userId, studioId: A, role: 'staff' });
    expect((await kernel.run(probes.aiWrite, { name: 'x' }, forStaff)).status).toBe('proposed');
    const forStranger = asAssistant({ userId: staffA.userId, studioId: A, role: null });
    expect(await codeOf(kernel.run(probes.aiWrite, { name: 'x' }, forStranger))).toBe('forbidden');
  });

  it('cannot reach account administration, even if a command wrongly says it is exposed', async () => {
    for (const actor of [assistant, mcp]) {
      expect(await codeOf(kernel.run(probes.accounts, {}, actor))).toBe('forbidden');
    }
    expect((await kernel.run(probes.accounts, {}, ownerA)).status).toBe('done');
  });
});

describe('events', () => {
  it('reach the job system after the commit, with the outbox id as the event id', async () => {
    harness.sink.events.length = 0;
    const invite = allCommands.find((command) => command.name === 'member.invite');
    if (invite === undefined) throw new Error('member.invite is missing');
    const proposed = await kernel.run(
      invite,
      { email: 'events@atelier-nord.example', role: 'staff' },
      ownerA,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    // Nothing is queued while the proposal waits.
    expect(harness.sink.events).toEqual([]);

    await kernel.approve(proposed.proposal.id, ownerA);
    expect(harness.sink.events).toHaveLength(1);
    const event = harness.sink.events[0];
    expect(event).toMatchObject({ name: 'member/invitation.created', data: { studioId: A } });
    const row = await sql<{ sent: boolean }>(
      'select sent_at is not null as sent from outbox where id = $1',
      [event?.id],
    );
    expect(row).toEqual([{ sent: true }]);
  });

  it('survive an unreachable job system: the command still succeeds and the sweeper sends later', async () => {
    harness.sink.events.length = 0;
    harness.sink.failing = true;
    const invite = allCommands.find((command) => command.name === 'member.invite');
    if (invite === undefined) throw new Error('member.invite is missing');
    const proposed = await kernel.run(
      invite,
      { email: 'sweeper@atelier-nord.example', role: 'staff' },
      ownerA,
    );
    if (proposed.status !== 'proposed') throw new Error('expected a proposal');
    await kernel.approve(proposed.proposal.id, ownerA);
    expect(harness.sink.events).toEqual([]);

    harness.sink.failing = false;
    const relay = createRelay({ db: harness.db, sink: harness.sink });
    expect(await relay.sweep({ minAgeSeconds: 0 })).toEqual({ sent: 1 });
    expect(harness.sink.events).toMatchObject([{ name: 'member/invitation.created' }]);
    expect(await relay.sweep({ minAgeSeconds: 0 })).toEqual({ sent: 0 });
  });
});
