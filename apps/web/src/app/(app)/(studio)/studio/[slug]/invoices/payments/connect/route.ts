/**
 * Where Stripe sends the owner when an onboarding link expired or was opened
 * already (ADR 0051): a new link is asked for, and the owner waits for it.
 */
import { commands } from '@studio/core';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<never> {
  const { slug } = await params;
  const { actor } = await requireMember(slug);
  await getKernel().run(commands.payments.connect, {}, actor);
  redirect(`/studio/${slug}/invoices/payments/continue` as Route);
}
