/**
 * On the way to Stripe's onboarding (ADR 0051). The jobs app makes the link a
 * second or two after the owner asked; until then this answers a short page
 * that asks again by itself, then sends the owner to Stripe. The link opens
 * once, so it is handed over once and forgotten.
 */
import { commands } from '@studio/core';
import type { Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const { actor } = await requireMember(slug);
  const page = `/studio/${slug}/invoices/payments`;
  const taken = await getKernel().run(commands.payments.takeLink, {}, actor);
  if (taken.status !== 'done') redirect(page as Route);
  const { url, preparing } = taken.output;
  // Stripe's own page, made for this owner a moment ago: not one of the app's routes.
  if (url !== null) redirect(url as Route);
  if (!preparing) redirect(`${page}?failed=1` as Route);
  const t = await getTranslations();
  const words = t('payments.connect.preparing');
  const locale = await getLocale();
  return new Response(
    `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta http-equiv="refresh" content="1">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${words}</title></head>` +
      `<body style="font-family:system-ui,sans-serif;padding:4rem 1.5rem;text-align:center">` +
      `<p role="status">${words}</p></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
}
