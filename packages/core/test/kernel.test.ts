/**
 * The command layer's promises (ADR 0020, non-negotiable 13), tested with small
 * probe commands against a real Postgres:
 *   - every call is validated, permission-checked and audited
 *   - a consequential command never runs on its own: it becomes a proposal
 *   - only a person approves, exactly once, and exactly what was stored
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allCommands } from '../src/commands.ts';
import { defineCommand, type Kernel } from '../src/kernel/index.ts';
import { asAssistant, asMcpStudio, asSystem, asUser } from '../src/testing/index.ts';
import { A, auditOf, codeOf, ownerA, ownerB, sql, staffA } from './helpers.ts';
import {
  createHarness,
  ORIGINAL_NAME,
  probes,
  proposalRow,
  restoreStudioName,
  studioName,
  type Harness,
} from './probes.ts';

let harness: Harness;
let kernel: Kernel;

beforeAll(() => {
  harness = createHarness();
  kernel = harness.kernel;
});

afterAll(async () => {
  await harness.close();
});

describe('every call', () => {
  it('refuses a command the registry does not know', async () => {
    const stray = defineCommand({ ...probes.read, name: 'probe.stray' });
    expect(await codeOf(kernel.run(stray, {}, ownerA))).toBe('unknown_command:probe.stray');
    expect(await codeOf(kernel.runByName('probe.nope', {}, ownerA))).toBe(
      'unknown_command:probe.nope',
    );
  });

  it('runs what the registry holds under a name, never a handler the caller brought', async () => {
    let smuggled = false;
    const lookalike = defineCommand({
      ...probes.read,
      handler: (ctx) => {
        smuggled = true;
        return Promise.resolve({ studioId: ctx.studioId });
      },
    });
    expect(lookalike).not.toBe(probes.read);
    expect(await kernel.run(lookalike, {}, ownerA)).toEqual({
      status: 'done',
      output: { studioId: A },
    });
    expect(smuggled).toBe(false);
  });

  it('validates the input and says which field is wrong', async () => {
    const attempt = kernel.run(probes.write, { name: '' }, ownerA);
    await expect(attempt).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ path: 'name', code: 'too_small' }],
    });
    expect(await codeOf(kernel.runByName('probe.write', { nme: 'typo' }, ownerA))).toBe(
      'invalid_input',
    );
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });

  it('refuses an actor without the permission, and records the attempt', async () => {
    expect(await codeOf(kernel.run(probes.write, { name: 'Taken' }, staffA))).toBe('forbidden');
    expect(await studioName()).toBe(ORIGINAL_NAME);
    expect((await auditOf('probe.write')).at(-1)).toMatchObject({
      outcome: 'denied',
      actor_id: staffA.userId,
      studio_id: A,
    });
  });

  it("refuses a stranger and leaves nothing in the studio's audit log", async () => {
    const stranger = asUser({ userId: ownerB.userId, studioId: A, role: null });
    const before = (await auditOf('probe.read')).length;
    expect(await codeOf(kernel.run(probes.read, {}, stranger))).toBe('forbidden');
    expect(await auditOf('probe.read')).toHaveLength(before);
  });

  it('runs a change in one transaction with its audit entry', async () => {
    const result = await kernel.run(probes.write, { name: 'Renamed', secret: 'hunter2' }, ownerA);
    expect(result).toEqual({ status: 'done', output: { ok: true } });
    expect(await studioName()).toBe('Renamed');
    const entry = (await auditOf('probe.write')).at(-1);
    expect(entry).toMatchObject({
      outcome: 'ok',
      actor_type: 'user',
      actor_id: ownerA.userId,
      door: 'ui',
      entity_type: 'studio',
    });
    // Only what `redact` lets through is kept.
    expect(entry?.detail).toEqual({ input: { name: 'Renamed' } });
    await kernel.run(probes.write, { name: ORIGINAL_NAME }, ownerA);
  });

  it('does not audit a read from the admin, but does audit a read by a job', async () => {
    const before = (await auditOf('probe.read')).length;
    await kernel.run(probes.read, {}, ownerA);
    expect(await auditOf('probe.read')).toHaveLength(before);
    // `jobs` holds no `studio:read`, so this read is refused and the refusal is recorded.
    expect(await codeOf(kernel.run(probes.read, {}, asSystem('jobs', A)))).toBe('forbidden');
    expect((await auditOf('probe.read')).at(-1)).toMatchObject({
      outcome: 'denied',
      actor_type: 'system',
      actor_id: 'jobs',
      door: 'system',
    });
  });

  it('rolls everything back when the command refuses, and records the failure', async () => {
    expect(await codeOf(kernel.run(probes.fail, { name: 'Half done' }, ownerA))).toBe(
      'conflict:boom',
    );
    expect(await studioName()).toBe(ORIGINAL_NAME);
    expect((await auditOf('probe.fail')).at(-1)).toMatchObject({
      outcome: 'failed',
      detail: { code: 'conflict', reason: 'boom' },
    });
  });

  it('rolls everything back when the command returns the wrong shape', async () => {
    expect(await codeOf(kernel.run(probes.badOutput, { name: 'Half done' }, ownerA))).toBe(
      'invalid_output:probe.bad-output',
    );
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });
});

describe('a consequential command', () => {
  it('does not run: it becomes a proposal with a preview', async () => {
    const result = await kernel.run(probes.send, { name: 'Sent' }, ownerA);
    expect(result).toMatchObject({
      status: 'proposed',
      proposal: { command: 'probe.send', preview: { facts: [{ key: 'name', value: 'Sent' }] } },
    });
    expect(await studioName()).toBe(ORIGINAL_NAME);
    expect((await auditOf('probe.send')).at(-1)).toMatchObject({ outcome: 'proposed' });
  });

  it('runs once a person approves it, with exactly the stored input', async () => {
    const id = await harness.proposeRename('Approved name');
    const done = await kernel.approve(id, ownerA);
    expect(done).toEqual({ command: 'probe.send', output: { ok: true } });
    expect(await studioName()).toBe('Approved name');
    expect(await proposalRow(id)).toMatchObject({ status: 'executed', decided_by: ownerA.userId });
    expect((await auditOf('probe.send')).at(-1)).toMatchObject({
      outcome: 'ok',
      proposal_id: id,
      detail: { requestedBy: { type: 'user', id: ownerA.userId } },
    });
    await restoreStudioName();
  });

  it('cannot be approved twice', async () => {
    const id = await harness.proposeRename('Once');
    await kernel.approve(id, ownerA);
    await restoreStudioName();
    expect(await codeOf(kernel.approve(id, ownerA))).toBe('proposal_not_pending');
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });

  it('cannot be approved by a member without the permission', async () => {
    const id = await harness.proposeRename('By staff');
    expect(await codeOf(kernel.approve(id, staffA))).toBe('forbidden');
    expect(await proposalRow(id)).toMatchObject({ status: 'pending' });
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });

  it('can only be approved by a person: never by the assistant, an MCP client or a job', async () => {
    const id = await harness.proposeRename('By a machine');
    const machines = [
      asAssistant({ userId: ownerA.userId, studioId: A, role: 'owner' }),
      asMcpStudio({ userId: ownerA.userId, studioId: A, role: 'owner' }),
      asSystem('jobs', A),
    ];
    for (const machine of machines) {
      expect(await codeOf(kernel.approve(id, machine)), machine.kind).toBe(
        'forbidden:approval_needs_a_person',
      );
      expect(await codeOf(kernel.dismiss(id, machine)), machine.kind).toBe(
        'forbidden:approval_needs_a_person',
      );
    }
    expect(await proposalRow(id)).toMatchObject({ status: 'pending' });
  });

  it('cannot be approved from another studio, even with its exact id', async () => {
    const id = await harness.proposeRename('Cross studio');
    expect(await codeOf(kernel.approve(id, ownerB))).toBe('not_found:proposal');
    expect(await proposalRow(id)).toMatchObject({ status: 'pending' });
  });

  it('refuses to run if the stored input was altered after it was shown', async () => {
    const id = await harness.proposeRename('What the owner saw');
    // Only the superuser can do this; the application role cannot touch the column at all.
    await sql(`update proposals set input = '{"name": "What an attacker wants"}' where id = $1`, [
      id,
    ]);
    expect(await codeOf(kernel.approve(id, ownerA))).toBe('proposal_input_changed');
    expect(await studioName()).toBe(ORIGINAL_NAME);
    expect((await auditOf('probe.send')).at(-1)).toMatchObject({
      outcome: 'failed',
      proposal_id: id,
    });
  });

  it('expires', async () => {
    const id = await harness.proposeRename('Too late');
    harness.setClock(new Date(Date.now() + 25 * 60 * 60 * 1000));
    try {
      expect(await codeOf(kernel.approve(id, ownerA))).toBe('proposal_expired');
    } finally {
      harness.setClock(undefined);
    }
    expect(await studioName()).toBe(ORIGINAL_NAME);
  });

  it('can be dismissed, after which it can no longer be approved', async () => {
    const id = await harness.proposeRename('Never mind');
    await kernel.dismiss(id, ownerA);
    expect(await proposalRow(id)).toMatchObject({ status: 'dismissed' });
    expect((await auditOf('probe.send')).at(-1)).toMatchObject({
      outcome: 'dismissed',
      proposal_id: id,
    });
    expect(await codeOf(kernel.approve(id, ownerA))).toBe('proposal_not_pending');
    // Dismissing again is harmless.
    await kernel.dismiss(id, ownerA);
  });

  it('is closed as failed when the command itself refuses at approval time', async () => {
    const invite = allCommands.find((command) => command.name === 'member.invite');
    if (invite === undefined) throw new Error('member.invite is missing');
    const result = await kernel.run(
      invite,
      { email: 'late@atelier-nord.example', role: 'staff' },
      ownerA,
    );
    if (result.status !== 'proposed') throw new Error('expected a proposal');
    // Between the preview and the approval, the same address is invited another way.
    await sql(
      `insert into invitations (studio_id, email, role, invited_by, expires_at)
       values ($1, 'late@atelier-nord.example', 'staff', $2, now() + interval '1 day')`,
      [A, ownerA.userId],
    );
    expect(await codeOf(kernel.approve(result.proposal.id, ownerA))).toBe(
      'conflict:already_invited',
    );
    expect(await proposalRow(result.proposal.id)).toMatchObject({
      status: 'failed',
      failure: 'already_invited',
    });
  });
});
