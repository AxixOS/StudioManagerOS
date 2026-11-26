import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SequenceEditor } from '@/features/messages/sequence-editor.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('messages.sequences.title') };
}

/** One sequence, or a new one at `new` (ADR 0059): its steps, switching it on, and its sends. */
export default async function SequencePage({
  params,
}: PageProps<'/studio/[slug]/messages/sequences/[sequenceId]'>) {
  const { slug, sequenceId } = await params;
  const isNew = sequenceId === 'new';
  if (!isNew && !UUID.test(sequenceId)) notFound();
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const [viewed, templates] = await Promise.all([
    isNew ? undefined : kernel.run(commands.sequence.view, { id: sequenceId }, actor),
    kernel.run(commands.message.templates, {}, actor),
  ]);
  if ((viewed !== undefined && viewed.status !== 'done') || templates.status !== 'done') notFound();
  const sequence = viewed?.status === 'done' ? viewed.output : null;
  const t = await getTranslations();
  const locale = await getLocale();
  const at = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/messages/sequences`} className="underline">
            {t('messages.sequences.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {sequence?.name ?? t('messages.sequences.new')}
        </h1>
      </div>
      {templates.output.templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('messages.sequences.noTemplates')}</p>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <SequenceEditor
              slug={slug}
              sequence={sequence}
              templates={templates.output.templates.map((template) => ({
                id: template.id,
                name: template.name,
              }))}
              mayEnable={roleCan(membership.role, 'messages:send')}
            />
          </CardContent>
        </Card>
      )}
      {sequence !== null && (
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <h2 className="text-lg font-semibold">{t('messages.sends.heading')}</h2>
            {sequence.sends.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('messages.sends.none')}</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {sequence.sends.map((send) => (
                  <li
                    key={`${send.stepKey}-${send.dueAt}-${send.who}`}
                    className="rounded-lg border p-3"
                  >
                    {send.who}
                    {' · '}
                    {at(send.dueAt)}
                    {' · '}
                    {send.outcome === null
                      ? t('messages.outcomes.waiting')
                      : t(`messages.outcomes.${send.outcome}`)}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
