/**
 * The accounting export as a file (ADR 0060), for the owner. The command
 * writes it; this route only hands it to the browser to save.
 */
import { commands } from '@studio/core';
import { isCommandError } from '@studio/core/kernel';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export const dynamic = 'force-dynamic';

const query = z.strictObject({
  from: z.string(),
  to: z.string(),
  format: z.enum(['csv', 'bmd']),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const asked = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!asked.success) notFound();
  const { actor } = await requireMember(slug);
  try {
    const result = await getKernel().run(commands.accounting.export, asked.data, actor);
    if (result.status !== 'done') notFound();
    const { filename, contentType, body } = result.output;
    return new Response(body, {
      headers: {
        'content-type': contentType,
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    if (isCommandError(error)) notFound();
    throw error;
  }
}
