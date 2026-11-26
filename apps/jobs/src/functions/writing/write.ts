import { commands, parseEvent } from '@studio/core';
import type { PurposeName } from '@studio/ai';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

/**
 * An AI draft for a page (ADR 0061): the command gathers what the model is
 * given and keeps it with the version; one call to the model, paid from the
 * studio's monthly allowance; the command holds the answer to the guard and
 * settles the version. The page itself is never touched: a person applies a
 * version in the editor, or does not.
 */
type Deps = Pick<Container, 'kernel' | 'ai'>;

export type WriteOutcome = 'ready' | 'failed' | 'stopped';

export async function writeVersion(
  c: Deps,
  studioId: string,
  versionId: string,
): Promise<{ outcome: WriteOutcome; reason?: string }> {
  const jobs = asJobs(studioId);
  const prepared = await runAsJobs(c.kernel.run(commands.writing.prepare, { versionId }, jobs));
  if (!prepared.go) {
    // A version settled already is left as it is; one that cannot be written says why.
    if (prepared.reason !== 'settled') {
      await runAsJobs(
        c.kernel.run(commands.writing.record, { versionId, outcome: prepared.reason }, jobs),
      );
    }
    return { outcome: 'stopped', reason: prepared.reason };
  }
  // The command names a writing purpose and checked the input against its schema.
  const purpose = prepared.purpose as Extract<PurposeName, `writing.${string}`>;
  const answer = await c.ai.run(purpose, {
    studioId,
    payer: 'platform',
    input: prepared.input as never,
  });
  const settled = await runAsJobs(
    c.kernel.run(
      commands.writing.record,
      answer.status === 'ok'
        ? { versionId, outcome: 'ok', output: answer.output, model: answer.model }
        : { versionId, outcome: answer.status },
      jobs,
    ),
  );
  return { outcome: settled.status === 'ready' ? 'ready' : 'failed' };
}

/** Every try failed: the version says so, and the person can write again. */
export async function giveUpVersion(c: Deps, studioId: string, versionId: string): Promise<void> {
  await runAsJobs(
    c.kernel.run(commands.writing.record, { versionId, outcome: 'error' }, asJobs(studioId)),
  );
}

/** A site editor asked for a draft, or for another version of one. */
export const writingWrite = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'writing.write',
      name: 'Write an AI draft for a page',
      triggers: [{ event: 'writing/requested' }],
      retries: 3,
      idempotency: 'event.data.versionId',
      concurrency: [{ limit: 2 }],
      onFailure: ({ event }) => {
        const { studioId, versionId } = parseEvent('writing/requested', event.data.event.data);
        return giveUpVersion(c, studioId, versionId);
      },
    },
    async ({ event, step }) => {
      const { studioId, versionId } = parseEvent('writing/requested', event.data);
      return step.run('write the draft', () => writeVersion(c, studioId, versionId));
    },
  );
