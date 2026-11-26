import { commands } from '@studio/core';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('messages.page.title') };
}

/** What clients wrote (ADR 0059), and the ways to the studio's templates, sequences and domain. */
export default async function MessagesPage({ params }: PageProps<'/studio/[slug]/messages'>) {
  const { slug } = await params;
  const { actor } = await requireMember(slug);
  const inbox = await getKernel().run(commands.message.inbox, {}, actor);
  if (inbox.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const at = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('messages.page.heading')}</h1>
        <p className="text-muted-foreground">{t('messages.page.intro')}</p>
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href={`/studio/${slug}/messages/templates`} className="font-medium underline">
            {t('messages.page.templates')}
          </Link>
          <Link href={`/studio/${slug}/messages/sequences`} className="font-medium underline">
            {t('messages.page.sequences')}
          </Link>
          <Link href={`/studio/${slug}/messages/domain`} className="font-medium underline">
            {t('messages.page.domain')}
          </Link>
        </p>
      </div>
      <Card>
        <CardContent className="grid gap-3 pt-6">
          <h2 className="text-lg font-semibold">{t('messages.inbox.heading')}</h2>
          {inbox.output.messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('messages.inbox.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {inbox.output.messages.map((message) => (
                <li key={message.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                  <p className="min-w-0 break-words">
                    {message.client === null ? (
                      <span className="font-medium">{message.from}</span>
                    ) : (
                      <Link
                        href={`/studio/${slug}/clients/${message.client.id}`}
                        className="font-medium underline"
                      >
                        {message.client.name}
                      </Link>
                    )}
                    {' · '}
                    {message.subject}
                    {' · '}
                    <span className="text-muted-foreground">{at(message.at)}</span>
                  </p>
                  <p className="min-w-0 break-words text-muted-foreground">{message.preview}</p>
                  {message.client === null && (
                    <p className="text-xs text-muted-foreground">{t('messages.inbox.unfiled')}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
