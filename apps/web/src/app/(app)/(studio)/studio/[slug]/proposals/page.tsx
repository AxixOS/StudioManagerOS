import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ProposalCard } from '@/features/assistant/proposal-card.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('proposals.page.title') };
}

/**
 * Everything that waits for a person (ADR 0057), from every door: the app,
 * the assistant, an MCP client. A person decides here with the same card the
 * assistant's chat shows; a proposal their role cannot decide is shown, not
 * offered. The owner also sees the newest calls to the studio's MCP servers.
 */
export default async function ProposalsPage({ params }: PageProps<'/studio/[slug]/proposals'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const mayReadCalls = roleCan(membership.role, 'mcp:read');
  const [studio, waiting, calls] = await Promise.all([
    kernel.run(commands.studio.get, {}, actor),
    kernel.run(commands.proposal.waiting, {}, actor),
    mayReadCalls ? kernel.run(commands.mcp.calls, {}, actor) : undefined,
  ]);
  if (studio.status !== 'done' || waiting.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const { timeZone } = studio.output;
  const at = (moment: string) => onStudioClock(moment, locale, timeZone);
  const door = (name: string) =>
    t.has(`proposals.from.doors.${name}` as never)
      ? t(`proposals.from.doors.${name}` as never)
      : name;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('proposals.page.heading')}</h1>
        <p className="text-muted-foreground">{t('proposals.page.intro')}</p>
      </div>
      {waiting.output.length === 0 ? (
        <p role="status" className="rounded-lg border p-4 text-sm">
          {t('proposals.page.none')}
        </p>
      ) : (
        <ul className="grid gap-4">
          {waiting.output.map((proposal) => (
            <li key={proposal.id} className="grid gap-2">
              <p className="text-sm text-muted-foreground">
                {door(proposal.door)} · {t('proposals.from.asked', { at: at(proposal.createdAt) })}{' '}
                · {t('proposals.from.until', { at: at(proposal.expiresAt) })}
              </p>
              <ProposalCard
                slug={slug}
                proposal={{
                  id: proposal.id,
                  command: proposal.command,
                  status: 'pending',
                  facts: proposal.facts,
                }}
                timeZone={timeZone}
                mine={proposal.mayDecide}
              />
              {!proposal.mayDecide && (
                <p className="text-sm text-muted-foreground">{t('proposals.page.notYours')}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {calls?.status === 'done' && (
        <Card>
          <CardContent className="grid gap-4 pt-6">
            <div className="grid gap-1">
              <h2 className="text-xl font-semibold">{t('proposals.calls.heading')}</h2>
              <p className="text-sm text-muted-foreground">{t('proposals.calls.intro')}</p>
            </div>
            {calls.output.length === 0 ? (
              <p className="text-sm">{t('proposals.calls.none')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-medium">{t('proposals.calls.at')}</th>
                      <th className="py-2 pr-4 font-medium">{t('proposals.calls.server')}</th>
                      <th className="py-2 pr-4 font-medium">{t('proposals.calls.tool')}</th>
                      <th className="py-2 font-medium">{t('proposals.calls.outcome')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calls.output.map((call, index) => (
                      <tr key={`${call.at}-${String(index)}`} className="border-t">
                        <td className="py-2 pr-4 whitespace-nowrap">{at(call.at)}</td>
                        <td className="py-2 pr-4">{t(`proposals.calls.servers.${call.server}`)}</td>
                        <td className="py-2 pr-4 font-mono text-xs">{call.tool}</td>
                        <td className="py-2">
                          {t(`proposals.calls.outcomes.${call.outcome ?? 'open'}`)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
