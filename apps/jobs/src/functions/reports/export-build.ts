import { commands, parseEvent } from '@studio/core';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

/**
 * A studio's data, written out for its owner (ADR 0060). The command loads
 * every row without a secret column; this job writes it as one JSON file to
 * the private bucket, under a key made from ids, and records that it is
 * ready. The owner downloads it through an address signed for five minutes.
 */
type Deps = Pick<Container, 'kernel' | 'storage'>;

/** What the file says about itself, before the tables. */
export const EXPORT_FORMAT = 'studio-export/1';

/** JSON of rows: a moment as its ISO text, a big number as text, never lost. */
const replacer = (_key: string, value: unknown): unknown =>
  typeof value === 'bigint' ? value.toString() : value;

export async function buildExport(
  c: Deps,
  studioId: string,
  exportId: string,
  now: Date = new Date(),
): Promise<{ outcome: 'ready' | 'done-before'; byteSize: number }> {
  const jobs = asJobs(studioId);
  const loaded = await runAsJobs(c.kernel.run(commands.studio.exportData, { exportId }, jobs));
  // Written by an earlier try, or failed: nothing to do again.
  if (!loaded.building) return { outcome: 'done-before', byteSize: 0 };
  const body = Buffer.from(
    JSON.stringify(
      { format: EXPORT_FORMAT, studioId, writtenAt: now.toISOString(), tables: loaded.data },
      replacer,
      2,
    ),
    'utf8',
  );
  await c.storage.put({
    bucket: 'originals',
    key: loaded.key,
    body,
    contentType: 'application/json',
  });
  await runAsJobs(
    c.kernel.run(
      commands.studio.exportReady,
      { exportId, outcome: 'ready', byteSize: body.byteLength },
      jobs,
    ),
  );
  return { outcome: 'ready', byteSize: body.byteLength };
}

/** Every try failed: the export says so, and the owner can ask again. */
export async function giveUpExport(c: Deps, studioId: string, exportId: string): Promise<void> {
  await runAsJobs(
    c.kernel.run(
      commands.studio.exportReady,
      { exportId, outcome: 'failed', byteSize: null },
      asJobs(studioId),
    ),
  );
}

/** The owner approved writing out the studio's data. */
export const studioExportBuild = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'studio.export.build',
      name: "Write out a studio's data for its owner",
      triggers: [{ event: 'studio/export.approved' }],
      retries: 3,
      idempotency: 'event.data.exportId',
      // A whole studio in memory at once: one at a time.
      concurrency: [{ limit: 1 }],
      onFailure: ({ event }) => {
        const { studioId, exportId } = parseEvent('studio/export.approved', event.data.event.data);
        return giveUpExport(c, studioId, exportId);
      },
    },
    async ({ event, step }) => {
      const { studioId, exportId } = parseEvent('studio/export.approved', event.data);
      return step.run('write the export file', () => buildExport(c, studioId, exportId));
    },
  );
