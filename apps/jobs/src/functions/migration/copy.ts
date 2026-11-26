/**
 * The old photographs' bytes (ADR 0062): copied from the old system's object
 * store into the studio's own, one at a time, under the key the import gave
 * each photograph. A copy counts only when what was written reads back the
 * same: its size and its SHA-256. Then the photograph is uploaded as far as
 * the platform is concerned, and the image pipeline makes its sizes.
 *
 * Without the old store's address and key (given at the cut-over) nothing is
 * copied: the photographs wait, and the next import's end tries again.
 */
import { createHash } from 'node:crypto';
import { commands, parseEvent } from '@studio/core';
import { oldFileKey } from '@studio/core/migration';
import { connectOldSystem } from '@studio/db/old-system';
import { createStorage, type Storage } from '@studio/storage';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

type Deps = Pick<Container, 'kernel' | 'env' | 'storage'>;
const BATCH = 20;

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** The old store, through the one storage adapter, with the read-only key given at the cut-over. */
function oldStore(env: Deps['env']): { storage: Storage; bucket: string } | undefined {
  const {
    MIGRATION_FILES_ENDPOINT,
    MIGRATION_FILES_BUCKET,
    MIGRATION_FILES_KEY_ID,
    MIGRATION_FILES_SECRET,
  } = env;
  if (
    MIGRATION_FILES_ENDPOINT === undefined ||
    MIGRATION_FILES_BUCKET === undefined ||
    MIGRATION_FILES_KEY_ID === undefined ||
    MIGRATION_FILES_SECRET === undefined
  ) {
    return undefined;
  }
  return {
    bucket: MIGRATION_FILES_BUCKET,
    storage: createStorage({
      endpoint: MIGRATION_FILES_ENDPOINT,
      region: 'auto',
      accessKeyId: MIGRATION_FILES_KEY_ID,
      secretAccessKey: MIGRATION_FILES_SECRET,
      // Only reads are made, from the one bucket.
      buckets: { originals: MIGRATION_FILES_BUCKET, derivatives: MIGRATION_FILES_BUCKET },
      mediaUrl: MIGRATION_FILES_ENDPOINT,
    }),
  };
}

export type CopyOutcome = { copied: number; missing: number; differed: number } | 'no_store';

/** Copies one batch of photographs after `after`; answers what happened and where to go on. */
export async function copyBatch(
  c: Deps,
  studioId: string,
  after: string | null,
): Promise<{ outcome: CopyOutcome; next: string | null }> {
  const old = oldStore(c.env);
  const url = c.env.MIGRATION_SOURCE_URL;
  if (old === undefined || url === undefined) return { outcome: 'no_store', next: null };
  const jobs = asJobs(studioId);
  const { photos } = await runAsJobs(
    c.kernel.run(commands.migration.photos, { after, limit: BATCH }, jobs),
  );
  const outcome = { copied: 0, missing: 0, differed: 0 };
  const database = connectOldSystem(url);
  try {
    const rows = await database.rowsWhere(
      'gallery_images',
      ['id', 'url'],
      'id',
      photos.map((photo) => photo.sourceId),
    );
    for (const photo of photos) {
      const row = rows.find((candidate) => String(candidate.id) === photo.sourceId);
      const key = typeof row?.url === 'string' ? oldFileKey(row.url, old.bucket) : undefined;
      const bytes = key === undefined ? undefined : await old.storage.get('originals', key);
      if (bytes === undefined) {
        outcome.missing += 1;
        continue;
      }
      // The photograph was announced with the old row's size; a file of another size is not it.
      if (bytes.length !== photo.byteSize) {
        outcome.differed += 1;
        continue;
      }
      await c.storage.put({
        bucket: 'originals',
        key: photo.key,
        body: bytes,
        contentType: photo.contentType,
      });
      const back = await c.storage.get('originals', photo.key);
      if (back?.length !== bytes.length || sha256(back) !== sha256(bytes)) {
        outcome.differed += 1;
        continue;
      }
      await runAsJobs(
        c.kernel.run(commands.migration.photoCopied, { assetId: photo.assetId }, jobs),
      );
      outcome.copied += 1;
    }
  } finally {
    await database.close();
    old.storage.close();
  }
  return { outcome, next: photos.length < BATCH ? null : (photos.at(-1)?.sourceId ?? null) };
}

export const migrationCopyPhotos = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'migration.copy-photos',
      name: "Copy the old system's photographs",
      triggers: [{ event: 'migration/copy' }],
      retries: 5,
      idempotency: 'event.data.runId',
      concurrency: [{ limit: 1 }],
    },
    async ({ event, step }) => {
      const { studioId } = parseEvent('migration/copy', event.data);
      let after: string | null = null;
      const totals = { copied: 0, missing: 0, differed: 0 };
      for (;;) {
        const from: string | null = after;
        const done = (await step.run(`copy after ${from ?? 'start'}`, () =>
          copyBatch(c, studioId, from),
        )) as { outcome: CopyOutcome; next: string | null };
        if (done.outcome === 'no_store') return 'no_store';
        totals.copied += done.outcome.copied;
        totals.missing += done.outcome.missing;
        totals.differed += done.outcome.differed;
        if (done.next === null) return totals;
        after = done.next;
      }
    },
  );
