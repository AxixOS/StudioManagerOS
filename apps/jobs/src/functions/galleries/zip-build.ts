/**
 * A ZIP of a gallery's downloads (ADR 0054), built here and never in a
 * request. The files are read from storage one at a time, when the ZIP comes
 * to them, and the ZIP goes back to storage in parts as it is written, so a
 * gallery of many gigabytes never sits in memory. ZIP64 follows by itself
 * once the ZIP passes four gigabytes.
 *
 * A photograph that cannot be read fails the ZIP, and the client is told so:
 * nothing is left out without a word, as the old system did.
 */
import { Readable } from 'node:stream';
import { commands, parseEvent } from '@studio/core';
import { PART_BYTES } from '@studio/core/media';
import { ZipFile } from 'yazl';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs as done } from '../payments/account.ts';

type Deps = Pick<Container, 'kernel' | 'storage'>;

/** Every entry carries the same time, so the same photographs make the same bytes. */
const STAMP = new Date('2026-01-01T00:00:00Z');

class MissingFile extends Error {
  constructor() {
    super('A photograph of the gallery could not be read.');
    this.name = 'MissingFile';
  }
}

export async function buildZip(
  c: Deps,
  { studioId, zipId }: { studioId: string; zipId: string },
): Promise<{ outcome: 'skipped' | 'changed' | 'missing_file' | 'built'; bytes?: number }> {
  const jobs = asJobs(studioId);
  const job = await done(c.kernel.run(commands.gallery.zipJob, { zipId }, jobs));
  if (job.changed) {
    await done(
      c.kernel.run(commands.gallery.zipDone, { zipId, byteSize: null, failure: 'changed' }, jobs),
    );
    return { outcome: 'changed' };
  }
  if (!job.pending) return { outcome: 'skipped' };

  const key = job.objectKey;
  const uploadId = await c.storage.createMultipartUpload({
    bucket: 'originals',
    key,
    contentType: 'application/zip',
  });
  try {
    const zip = new ZipFile();
    for (const entry of job.entries) {
      // Photographs are compressed already: storing them as they are is as small and much faster.
      zip.addReadStreamLazy(entry.name, { compress: false, mtime: STAMP }, (ready) => {
        c.storage.get('originals', entry.key).then(
          (body) => {
            if (body === undefined) ready(new MissingFile(), Readable.from([]));
            else ready(null, Readable.from([body]));
          },
          (error: unknown) => {
            ready(error, Readable.from([]));
          },
        );
      });
    }
    // A file that could not be read is told to the ZIP, not to its output: pass it on, so the
    // loop below ends with it instead of waiting for ever.
    zip.on('error', (error: unknown) => {
      (zip.outputStream as Readable).destroy(
        error instanceof Error ? error : new Error(String(error)),
      );
    });
    zip.end();

    const parts: { number: number; etag: string }[] = [];
    let pending: Buffer[] = [];
    let pendingBytes = 0;
    let total = 0;
    const send = async (): Promise<void> => {
      const body = Buffer.concat(pending, pendingBytes);
      pending = [];
      pendingBytes = 0;
      const number = parts.length + 1;
      parts.push({
        number,
        etag: await c.storage.uploadPart({
          bucket: 'originals',
          key,
          uploadId,
          partNumber: number,
          body,
        }),
      });
    };
    for await (const chunk of zip.outputStream as AsyncIterable<Buffer>) {
      pending.push(chunk);
      pendingBytes += chunk.length;
      total += chunk.length;
      if (pendingBytes >= PART_BYTES) await send();
    }
    if (pendingBytes > 0 || parts.length === 0) await send();
    await c.storage.completeMultipartUpload({ bucket: 'originals', key, uploadId, parts });
    await done(
      c.kernel.run(commands.gallery.zipDone, { zipId, byteSize: total, failure: null }, jobs),
    );
    return { outcome: 'built', bytes: total };
  } catch (error) {
    await c.storage
      .abortMultipartUpload({ bucket: 'originals', key, uploadId })
      .catch(() => undefined);
    if (error instanceof MissingFile) {
      await done(
        c.kernel.run(
          commands.gallery.zipDone,
          { zipId, byteSize: null, failure: 'missing_file' },
          jobs,
        ),
      );
      return { outcome: 'missing_file' };
    }
    throw error;
  }
}

/** A client asked for "download all". */
export const galleryZip = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'gallery.zip',
      name: 'Build the ZIP of a gallery',
      triggers: [{ event: 'gallery/zip.requested' }],
      retries: 3,
      idempotency: 'event.data.zipId',
      // A ZIP holds a whole gallery: two at a time per studio is plenty.
      concurrency: { key: 'event.data.studioId', limit: 2 },
    },
    ({ event }) => buildZip(c, parseEvent('gallery/zip.requested', event.data)),
  );
