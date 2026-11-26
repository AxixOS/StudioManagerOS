import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { formatMoney } from '@studio/core/money';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('writing.usage.title') };
}

/** Millionths of a US dollar as cents, rounded up: a call that cost something never shows as nothing. */
const cents = (microUsd: number): number => Math.ceil(microUsd / 10_000);

/**
 * The metering view (ADR 0061): what the studio's AI use cost this month, by
 * purpose and payer, against the monthly allowance the assistant and writing
 * share, and what onboarding has spent of its budget.
 */
export default async function AiUsagePage({ params }: PageProps<'/studio/[slug]/setup/ai'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'ai:read')) notFound();
  const usage = await getKernel().run(commands.ai.usage, {}, actor);
  if (usage.status !== 'done') notFound();
  const { allowance, onboarding, lines } = usage.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const dollars = (microUsd: number) =>
    formatMoney(cents(microUsd), 'USD', locale, { cents: 'always' });

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('writing.usage.title')}</h1>
        <p className="text-muted-foreground">{t('writing.usage.intro')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card data-figure="allowance">
          <CardContent className="pt-6">
            <dl className="grid gap-1">
              <dt className="text-sm text-muted-foreground">{t('writing.usage.allowance')}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {t('writing.usage.allowanceLeft', {
                  spent: dollars(allowance.spentMicroUsd),
                  limit: dollars(allowance.limitMicroUsd),
                })}
              </dd>
              {!allowance.left && (
                <dd className="text-sm font-medium text-destructive">
                  {t('writing.usage.allowanceUsed')}
                </dd>
              )}
            </dl>
          </CardContent>
        </Card>
        <Card data-figure="onboarding">
          <CardContent className="pt-6">
            <dl className="grid gap-1">
              <dt className="text-sm text-muted-foreground">{t('writing.usage.onboarding')}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {t('writing.usage.allowanceLeft', {
                  spent: dollars(onboarding.spentMicroUsd),
                  limit: dollars(onboarding.limitMicroUsd),
                })}
              </dd>
            </dl>
          </CardContent>
        </Card>
      </div>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('writing.usage.none')}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-start">
              <tr>
                <th scope="col" className="px-4 py-2 text-start font-medium">
                  {t('writing.usage.purpose')}
                </th>
                <th scope="col" className="px-4 py-2 text-start font-medium">
                  {t('writing.usage.payer')}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-medium">
                  {t('writing.usage.calls')}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-medium">
                  {t('writing.usage.cost')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {lines.map((line) => (
                <tr key={`${line.purpose}-${line.payer}`} data-purpose={line.purpose}>
                  <td className="px-4 py-2 font-mono text-xs">{line.purpose}</td>
                  <td className="px-4 py-2">
                    {line.payer === 'studio'
                      ? t('writing.usage.studioPays')
                      : line.allowance
                        ? t('writing.usage.fromAllowance')
                        : t('writing.usage.fromBudget')}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums">{line.calls}</td>
                  <td className="px-4 py-2 text-end tabular-nums">{dollars(line.costMicroUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
