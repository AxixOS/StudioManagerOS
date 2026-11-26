import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { overdueAt } from '@studio/core/media';
import { wasRefused } from '@studio/storage';
import type { Container } from '../../container.ts';

type Deps = Pick<Container, 'kernel' | 'storage'>;

export interface LeavingFile {
  studioId: string;
  assetId: string;
}

export type Erased = { outcome: 'skipped' } | { outcome: 'erased'; files: number };

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

/**
 * Erases the files of one photograph that passed the point of no return
 * (ADR 0035): the original in the private bucket and every size in the public
 * one. Only then is the photograph itself forgotten.
 *
 * It decides nothing. A command says whether there is anything to erase and
 * which files, and that command answers "nothing" for a photograph that is in
 * the library or can still be put back.
 *
 * Every step can be repeated: erasing a file that is already gone is not an
 * error, and a photograph that is already forgotten has nothing left to do. If
 * this stops halfway, the row is still there and says what remains.
 */
export async function eraseFiles(c: Deps, { studioId, assetId }: LeavingFile): Promise<Erased> {
  const jobs = asJobs(studioId);
  const loaded = await c.kernel.run(commands.asset.erasingJob, { assetId }, jobs);
  if (loaded.status !== 'done') throw new Error('Loading a file must not need approval.');
  const { files } = loaded.output;
  if (files === null) return { outcome: 'skipped' };

  if (files.multipartUploadId !== null) {
    try {
      await c.storage.abortMultipartUpload({
        bucket: 'originals',
        key: files.originalKey,
        uploadId: files.multipartUploadId,
      });
    } catch (error) {
      // Storage no longer knows the upload: it was joined, or abandoned already.
      if (!wasRefused(error)) throw error;
    }
  }
  await c.storage.delete('originals', files.originalKey);
  for (const path of files.derivatives) await c.storage.delete('derivatives', path);
  for (const key of files.privateSizes) await c.storage.delete('originals', key);

  const recorded = await c.kernel.run(commands.asset.recordErased, { assetId }, jobs);
  if (recorded.status !== 'done') throw new Error('Recording must not need approval.');
  return {
    outcome: 'erased',
    files: 1 + files.derivatives.length + files.privateSizes.length,
  };
}

/**
 * Asks every studio that has something overdue to start erasing it. Which
 * photographs are due is decided by the command, with its own clock: the
 * question across studios only saves asking the studios that have nothing.
 */
export async function expireEverywhere(
  c: Pick<Container, 'kernel' | 'db'>,
  now: Date = new Date(),
): Promise<{ studios: number; marked: number }> {
  const studios = await c.db.assetsDueScopes(overdueAt(now));
  let marked = 0;
  for (const studioId of studios) {
    // A studio with very many overdue photographs is asked until there are no more.
    for (let round = 0; round < 50; round += 1) {
      const result = await c.kernel.run(commands.asset.expire, {}, asJobs(studioId));
      if (result.status !== 'done') throw new Error('Expiring must not need approval.');
      marked += result.output.marked;
      if (!result.output.more) break;
    }
  }
  return { studios: studios.length, marked };
}

/** A photograph is to be erased for good. Erase its files. */
export const assetErase = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'asset.erase',
      name: 'Erase the files of a photograph',
      triggers: [{ event: 'asset/erase-due' }],
      // Storage may be away for a while. Until this succeeds, the photograph's row says what is left.
      retries: 5,
      idempotency: 'event.data.assetId',
      concurrency: { key: 'event.data.studioId', limit: 4 },
    },
    ({ event }) => eraseFiles(c, parseEvent('asset/erase-due', event.data)),
  );

/**
 * Once a day: which photographs were removed a week ago, and which uploads
 * never arrived? A schedule and not a timer per photograph, so that nothing
 * depends on a job that has been waiting for a week: a day this does not run
 * is made up for by the next.
 */
export const assetExpire = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'asset.expire',
      name: 'Start erasing photographs whose time is up',
      triggers: [{ cron: '17 3 * * *' }],
      retries: 2,
      // Never two at once.
      concurrency: { limit: 1 },
    },
    async () => expireEverywhere(c),
  );
