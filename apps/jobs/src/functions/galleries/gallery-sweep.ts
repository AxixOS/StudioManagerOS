/**
 * Once a day (ADR 0054): a sent gallery that closes within a week is
 * remembered to the people the studio's send reached, once, under the send a
 * person approved; and a ZIP older than a week is erased from storage. The
 * reminder's links go out through the same job as every portal link.
 */
import { commands } from '@studio/core';
import { remindFrom, zipsMadeBefore } from '@studio/core/galleries';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

type Deps = Pick<Container, 'kernel' | 'db' | 'storage'>;

export async function sweepStudio(
  c: Deps,
  studioId: string,
): Promise<{ reminded: number; erased: number }> {
  const jobs = asJobs(studioId);
  const due = await runAsJobs(c.kernel.run(commands.gallery.due, {}, jobs));
  let reminded = 0;
  for (const galleryId of due.remind) {
    reminded += (await runAsJobs(c.kernel.run(commands.gallery.remind, { galleryId }, jobs)))
      .reminded;
  }
  for (const zip of due.zips) {
    await c.storage.delete('originals', zip.objectKey);
    await runAsJobs(c.kernel.run(commands.gallery.zipErased, { zipId: zip.zipId }, jobs));
  }
  return { reminded, erased: due.zips.length };
}

export async function sweepGalleries(
  c: Deps,
  now: Date = new Date(),
): Promise<{ reminded: number; erased: number; failed: number }> {
  const totals = { reminded: 0, erased: 0, failed: 0 };
  const scopes = await c.db.galleryDueScopes({
    now,
    closesBefore: remindFrom(now),
    madeBefore: zipsMadeBefore(now),
  });
  for (const studioId of scopes) {
    try {
      const done = await sweepStudio(c, studioId);
      totals.reminded += done.reminded;
      totals.erased += done.erased;
    } catch {
      // One studio's trouble does not hold up the others; the next sweep tries again.
      totals.failed += 1;
    }
  }
  return totals;
}

/** Once a day, early in the morning in Europe. */
export const gallerySweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'gallery.sweep',
      name: 'Remind before galleries close, and erase old ZIPs',
      triggers: [{ cron: '0 7 * * *' }],
      retries: 2,
      concurrency: { limit: 1 },
    },
    async () => sweepGalleries(c),
  );
