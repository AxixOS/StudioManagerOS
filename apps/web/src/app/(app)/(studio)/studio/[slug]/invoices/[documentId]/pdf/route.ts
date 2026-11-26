/**
 * The archived PDF of an issued document (ADR 0010), for a member of the
 * studio. The web app reads no file: it checks who asks through the command
 * layer and sends the browser to an address signed for that one file, for a
 * few minutes, under the document's number.
 */
import { commands } from '@studio/core';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';
import { getStorage } from '@/server/storage.ts';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Long enough to start a download, short enough that a copied address soon reads nothing. */
const SIGNED_FOR_SECONDS = 300;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; documentId: string }> },
): Promise<never> {
  const { slug, documentId } = await params;
  if (!UUID.test(documentId)) notFound();
  const { actor } = await requireMember(slug);
  const viewed = await getKernel().run(commands.document.view, { documentId }, actor);
  if (viewed.status !== 'done' || viewed.output.fileKey === null || viewed.output.number === null) {
    notFound();
  }
  const url = await getStorage().presignGet({
    bucket: 'originals',
    key: viewed.output.fileKey,
    expiresInSeconds: SIGNED_FOR_SECONDS,
    downloadAs: `${viewed.output.number}.pdf`,
  });
  // The store's own address, signed for this one file: not one of the app's routes.
  redirect(url as Route);
}
