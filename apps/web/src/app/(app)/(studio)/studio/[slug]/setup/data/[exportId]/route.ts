/**
 * The file of a studio's export (ADR 0060), for its owner. The web app reads
 * no file: it asks the command layer whether the export may still be
 * downloaded and sends the browser to an address signed for five minutes.
 */
import { commands } from '@studio/core';
import { isCommandError } from '@studio/core/kernel';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';
import { getStorage } from '@/server/storage.ts';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNED_FOR_SECONDS = 300;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; exportId: string }> },
): Promise<never> {
  const { slug, exportId } = await params;
  if (!UUID.test(exportId)) notFound();
  const { actor } = await requireMember(slug);
  const listed = await getKernel()
    .run(commands.studio.exports, {}, actor)
    .catch((error: unknown) => {
      if (isCommandError(error)) return undefined;
      throw error;
    });
  if (listed?.status !== 'done') notFound();
  const row = listed.output.exports.find((each) => each.id === exportId);
  if (row === undefined || !row.downloadable || row.key === null) notFound();
  const url = await getStorage().presignGet({
    bucket: 'originals',
    key: row.key,
    expiresInSeconds: SIGNED_FOR_SECONDS,
    downloadAs: `studio-data-${row.createdAt.slice(0, 10)}.json`,
  });
  // The store's own address, signed for this one file: not one of the app's routes.
  redirect(url as Route);
}
