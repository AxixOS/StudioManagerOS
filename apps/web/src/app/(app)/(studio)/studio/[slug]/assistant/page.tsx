import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { isCommandError } from '@studio/core/kernel';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata, Route } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Chat, type ConversationView } from '@/features/assistant/chat.tsx';
import { onStudioClock } from '@/features/site/studio-clock.ts';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('assistant.page.title') };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The assistant (ADR 0056): a person's conversations and the one open, and for
 * the owner everyone's, read only. The answers are written by the jobs app;
 * this page only shows them and waits.
 */
export default async function AssistantPage({
  params,
  searchParams,
}: PageProps<'/studio/[slug]/assistant'>) {
  const { slug } = await params;
  const query = await searchParams;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'assistant:use')) notFound();
  const mayReadAll = roleCan(membership.role, 'assistant:history');
  const everyone = mayReadAll && query.everyone === '1';
  const chosen = typeof query.c === 'string' && UUID.test(query.c) ? query.c : null;

  const kernel = getKernel();
  const [studio, list] = await Promise.all([
    kernel.run(commands.studio.get, {}, actor),
    kernel.run(commands.assistant.conversations, { everyone }, actor),
  ]);
  if (studio.status !== 'done' || list.status !== 'done') notFound();
  const { timeZone } = studio.output;
  const t = await getTranslations();
  const locale = await getLocale();

  let conversation: ConversationView | null = null;
  if (chosen !== null) {
    try {
      const read = await kernel.run(
        commands.assistant.conversation,
        { conversationId: chosen },
        actor,
      );
      if (read.status === 'done') {
        conversation = {
          ...read.output,
          pausedUntil:
            read.output.pausedUntil === null
              ? null
              : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone }).format(
                  new Date(read.output.pausedUntil),
                ),
        };
      }
    } catch (error) {
      if (!isCommandError(error, 'not_found')) throw error;
      notFound();
    }
  }

  const base = `/studio/${slug}/assistant`;
  const listQuery = everyone ? '&everyone=1' : '';
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('assistant.page.heading')}</h1>
        <p className="text-muted-foreground">{t('assistant.page.intro')}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
        <nav
          aria-label={t('assistant.page.list')}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3"
        >
          <Link href={base as Route} className="font-medium underline">
            {t('assistant.page.newConversation')}
          </Link>
          {mayReadAll && (
            <Link
              href={(everyone ? base : `${base}?everyone=1`) as Route}
              className="text-sm underline"
            >
              {everyone ? t('assistant.page.mine') : t('assistant.page.everyone')}
            </Link>
          )}
          <h2 className="text-sm font-semibold text-muted-foreground">
            {everyone ? t('assistant.page.everyone') : t('assistant.page.mine')}
          </h2>
          {list.output.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('assistant.page.none')}</p>
          ) : (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
              {list.output.map((row) => (
                <li key={row.id}>
                  <Link
                    href={`${base}?c=${row.id}${listQuery}` as Route}
                    aria-current={row.id === chosen ? 'page' : undefined}
                    className="block rounded-md px-2 py-1.5 text-sm hover:bg-muted aria-[current=page]:bg-muted"
                  >
                    <span className="block truncate">{row.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.person === null ? '' : `${row.person} · `}
                      {onStudioClock(row.updatedAt, locale, timeZone)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <Card>
          <CardContent className="pt-6">
            <Chat slug={slug} conversation={conversation} timeZone={timeZone} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
