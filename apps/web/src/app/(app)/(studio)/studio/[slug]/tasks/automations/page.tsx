import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutomationForm, AutomationSwitch } from '@/features/tasks/task-forms.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('tasks.automation.title') };
}

/** The studio's automations (ADR 0059): when something happens, a task is added. The owner's. */
export default async function AutomationsPage({
  params,
}: PageProps<'/studio/[slug]/tasks/automations'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const mayEdit = roleCan(membership.role, 'automations:edit');
  const [listed, members] = await Promise.all([
    kernel.run(commands.automation.list, {}, actor),
    mayEdit ? kernel.run(commands.member.list, {}, actor) : undefined,
  ]);
  if (listed.status !== 'done') notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/tasks`} className="underline">
            {t('tasks.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{t('tasks.automation.heading')}</h1>
        <p className="text-muted-foreground">{t('tasks.automation.intro')}</p>
      </div>
      {mayEdit && members?.status === 'done' && (
        <Card>
          <CardContent className="pt-6">
            <AutomationForm
              slug={slug}
              members={members.output.members.map((member) => ({
                id: member.userId,
                name: member.name || member.email,
              }))}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="pt-6">
          {listed.output.automations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('tasks.automation.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {listed.output.automations.map((automation) => (
                <li
                  key={automation.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                >
                  <span className="min-w-0 break-words">
                    <span className="font-medium">{automation.name}</span>
                    {' · '}
                    {t('tasks.automation.rule', {
                      trigger: t(`tasks.triggers.${automation.trigger}`),
                      title: automation.action.title,
                      days: automation.action.dueInDays,
                    })}
                    {' · '}
                    {automation.enabled ? t('tasks.automation.on') : t('tasks.automation.off')}
                  </span>
                  {mayEdit && (
                    <AutomationSwitch slug={slug} id={automation.id} enabled={automation.enabled} />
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
