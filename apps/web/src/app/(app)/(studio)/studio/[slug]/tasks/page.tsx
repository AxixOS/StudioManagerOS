import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddTask, TaskDone } from '@/features/tasks/task-forms.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('tasks.page.title') };
}

/** What there is to do (ADR 0059): open tasks, soonest due first, and the ones finished. */
export default async function TasksPage({ params }: PageProps<'/studio/[slug]/tasks'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const mayEdit = roleCan(membership.role, 'tasks:edit');
  const [open, done, members, clients] = await Promise.all([
    kernel.run(commands.task.list, {}, actor),
    kernel.run(commands.task.list, { done: true }, actor),
    roleCan(membership.role, 'members:read')
      ? kernel.run(commands.member.list, {}, actor)
      : undefined,
    kernel.run(commands.client.list, {}, actor),
  ]);
  if (open.status !== 'done' || done.status !== 'done' || clients.status !== 'done') notFound();
  const people = members?.status === 'done' ? members.output.members : [];
  const nameOf = new Map(people.map((member) => [member.userId, member.name || member.email]));
  const t = await getTranslations();
  const locale = await getLocale();
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${iso}T12:00:00Z`),
    );
  const row = (task: (typeof open.output.tasks)[number]) => (
    <li
      key={task.id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
    >
      <span className="min-w-0 break-words">
        <span className="font-medium">{task.title}</span>
        {task.dueOn !== null && ` · ${t('tasks.list.due', { day: day(task.dueOn) })}`}
        {task.assigneeId !== null && ` · ${nameOf.get(task.assigneeId) ?? ''}`}
        {task.client !== null && (
          <>
            {' · '}
            <Link href={`/studio/${slug}/clients/${task.client.id}`} className="underline">
              {task.client.name}
            </Link>
          </>
        )}
        {task.automatic && ` · ${t('tasks.list.automatic')}`}
      </span>
      {mayEdit && (
        <TaskDone slug={slug} id={task.id} title={task.title} done={task.doneAt !== null} />
      )}
    </li>
  );
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('tasks.page.heading')}</h1>
        <p className="text-muted-foreground">{t('tasks.page.intro')}</p>
        <p className="text-sm">
          <Link href={`/studio/${slug}/tasks/automations`} className="font-medium underline">
            {t('tasks.page.automations')}
          </Link>
        </p>
      </div>
      {mayEdit && (
        <AddTask
          slug={slug}
          members={people.map((member) => ({
            id: member.userId,
            name: member.name || member.email,
          }))}
          clients={clients.output.clients.map((client) => ({ id: client.id, name: client.name }))}
        />
      )}
      <Card>
        <CardContent className="grid gap-3 pt-6">
          <h2 className="text-lg font-semibold">{t('tasks.list.open')}</h2>
          {open.output.tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('tasks.list.none')}</p>
          ) : (
            <ul className="grid gap-2">{open.output.tasks.map(row)}</ul>
          )}
        </CardContent>
      </Card>
      {done.output.tasks.length > 0 && (
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <h2 className="text-lg font-semibold">{t('tasks.list.done')}</h2>
            <ul className="grid gap-2">{done.output.tasks.map(row)}</ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
