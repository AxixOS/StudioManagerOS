/**
 * Where Stripe sends the owner back after onboarding (ADR 0051). Coming back
 * says nothing about whether onboarding is finished, so the jobs app is asked
 * to read the account again, and the payments page shows what it finds.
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
  await getKernel().run(commands.payments.check, {}, actor);
  redirect(`/studio/${slug}/invoices/payments?back=1` as Route);
}
