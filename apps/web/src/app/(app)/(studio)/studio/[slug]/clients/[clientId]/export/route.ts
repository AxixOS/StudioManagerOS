/**
 * Everything the studio keeps about one client, as a file for their request
 * to see it (ADR 0060), for the owner. The command reads it; this route only
 * hands it to the browser to save.
 */
import { commands } from '@studio/core';
import { isCommandError } from '@studio/core/kernel';
import { notFound } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; clientId: string }> },
): Promise<Response> {
  const { slug, clientId } = await params;
  if (!UUID.test(clientId)) notFound();
  const { actor } = await requireMember(slug);
  const read = await getKernel()
    .run(commands.client.export, { clientId }, actor)
    .catch((error: unknown) => {
      if (isCommandError(error)) return undefined;
      throw error;
    });
  if (read?.status !== 'done') notFound();
  return new Response(JSON.stringify({ format: 'client-export/1', ...read.output }, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // Named by the id's end, never by the client's name.
      'content-disposition': `attachment; filename="client-${clientId.slice(-8)}.json"`,
      'cache-control': 'no-store',
    },
  });
}
