/**
 * Small commands that exist only to test the kernel, and the harness that runs
 * them: a kernel over a real Postgres, a job system that records, and a clock
 * the test can move.
 */
import { queries, type Database } from '@studio/db';
import { z } from 'zod';
import { allCommands } from '../src/commands.ts';
import {
  CommandError,
  createKernel,
  createRegistry,
  createRelay,
  defineCommand,
  type Kernel,
  type UserActor,
} from '../src/kernel/index.ts';
import { recordingSink, type RecordingSink } from '../src/testing/index.ts';
import { A, openDatabase, ownerA, sql } from './helpers.ts';

const rename = async (
  ctx: { tx: Parameters<typeof queries.studios.currentStudio>[0]; studioId: string; now: Date },
  name: string,
): Promise<void> => {
  const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
  if (studio === undefined) throw new Error('no studio');
  await queries.studios.updateStudioProfile(ctx.tx, ctx.studioId, { ...studio, name }, ctx.now);
};

const named = z.strictObject({ name: z.string().min(1) });
const nothing = z.strictObject({});
const ok = z.strictObject({ ok: z.literal(true) });

export const probes = {
  read: defineCommand({
    name: 'probe.read',
    summary: 'Reads.',
    input: nothing,
    output: z.strictObject({ studioId: z.uuid() }),
    permission: 'studio:read',
    effect: 'read',
    exposure: { assistant: 'read', mcpStudio: 'read' },
    handler: (ctx) => Promise.resolve({ studioId: ctx.studioId }),
  }),
  write: defineCommand({
    name: 'probe.write',
    summary: 'Renames the studio.',
    input: named.extend({ secret: z.string().optional() }),
    output: ok,
    permission: 'studio:update',
    effect: 'write',
    redact: ({ name }) => ({ name }),
    async handler(ctx, input) {
      await rename(ctx, input.name);
      ctx.entity('studio', ctx.studioId);
      return { ok: true as const };
    },
  }),
  fail: defineCommand({
    name: 'probe.fail',
    summary: 'Renames the studio, then refuses.',
    input: named,
    output: ok,
    permission: 'studio:update',
    effect: 'write',
    async handler(ctx, input) {
      await rename(ctx, input.name);
      throw new CommandError('conflict', 'boom');
    },
  }),
  badOutput: defineCommand({
    name: 'probe.bad-output',
    summary: 'Renames the studio, then returns the wrong shape.',
    input: named,
    output: ok,
    permission: 'studio:update',
    effect: 'write',
    async handler(ctx, input) {
      await rename(ctx, input.name);
      return { ok: false } as unknown as { ok: true };
    },
  }),
  send: defineCommand({
    name: 'probe.send',
    summary: 'Renames the studio, and counts as sending.',
    input: named,
    output: ok,
    permission: 'members:invite',
    effect: 'send',
    preview: (_ctx, input) => Promise.resolve({ facts: [{ key: 'name', value: input.name }] }),
    async handler(ctx, input) {
      await rename(ctx, input.name);
      return { ok: true as const };
    },
  }),
  aiWrite: defineCommand({
    name: 'probe.ai-write',
    summary: 'A plain change that AI doors may propose.',
    input: named,
    output: ok,
    permission: 'studio:read',
    effect: 'write',
    exposure: { assistant: 'propose', mcpStudio: 'propose' },
    preview: (_ctx, input) => Promise.resolve({ facts: [{ key: 'name', value: input.name }] }),
    async handler(ctx, input) {
      await rename(ctx, input.name);
      return { ok: true as const };
    },
  }),
  accounts: defineCommand({
    name: 'probe.accounts',
    summary: 'Account administration that someone wrongly marked as exposed.',
    input: nothing,
    output: ok,
    permission: 'studio:read',
    effect: 'read',
    category: 'accounts',
    exposure: { assistant: 'read', mcpStudio: 'read', mcpPublic: true },
    handler: () => Promise.resolve({ ok: true as const }),
  }),
};

export const ORIGINAL_NAME = 'Atelier Nord (demo)';

export const studioName = async (studioId = A): Promise<string | undefined> =>
  (await sql<{ name: string }>('select name from studios where id = $1', [studioId]))[0]?.name;

export const restoreStudioName = (): Promise<unknown> =>
  sql('update studios set name = $1 where id = $2', [ORIGINAL_NAME, A]);

export const proposalRow = async (
  id: string,
): Promise<{ status: string; failure: string | null; decided_by: string | null } | undefined> =>
  (
    await sql<{ status: string; failure: string | null; decided_by: string | null }>(
      'select status, failure, decided_by from proposals where id = $1',
      [id],
    )
  )[0];

export interface Harness {
  db: Database;
  kernel: Kernel;
  sink: RecordingSink;
  /** Moves the kernel's clock, or puts it back with `undefined`. */
  setClock(now: Date | undefined): void;
  /** Stores a `probe.send` proposal and returns its id. */
  proposeRename(name: string, actor?: UserActor): Promise<string>;
  close(): Promise<void>;
}

export function createHarness(): Harness {
  const db = openDatabase();
  const sink = recordingSink();
  let clock: Date | undefined;
  const kernel = createKernel({
    db,
    registry: createRegistry([...Object.values(probes), ...allCommands]),
    relay: createRelay({ db, sink }),
    now: () => clock ?? new Date(),
  });
  return {
    db,
    kernel,
    sink,
    setClock(now) {
      clock = now;
    },
    async proposeRename(name, actor = ownerA) {
      const result = await kernel.run(probes.send, { name }, actor);
      if (result.status !== 'proposed') throw new Error('expected a proposal');
      return result.proposal.id;
    },
    async close() {
      await restoreStudioName();
      await db.close();
    },
  };
}
