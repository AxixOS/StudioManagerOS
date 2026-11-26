'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import {
  addTaskAction,
  doneTaskAction,
  saveAutomationAction,
  switchAutomationAction,
} from './actions.ts';

type Person = { id: string; name: string };

/** Adds a task: what, by when, for whom, about which client (ADR 0059). */
export function AddTask({
  slug,
  members,
  clients,
}: {
  slug: string;
  members: Person[];
  clients: Person[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const titleError = fieldText(t, state.fields?.title);
  return (
    <form
      ref={form}
      className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await addTaskAction(slug, data);
          setState(next);
          if (next.status === 'done') {
            form.current?.reset();
            toast.done(t('tasks.add.done'));
            router.refresh();
          }
        });
      }}
    >
      <Field id="task-title" label={t('tasks.add.title')} error={titleError}>
        <Input
          id="task-title"
          name="title"
          maxLength={200}
          aria-invalid={titleError !== undefined}
          aria-describedby={fieldDescription('task-title', undefined, titleError)}
        />
      </Field>
      <Field id="task-due" label={t('tasks.add.due')}>
        <Input id="task-due" name="dueOn" type="date" />
      </Field>
      <Field id="task-assignee" label={t('tasks.add.assignee')}>
        <Select id="task-assignee" name="assigneeId" defaultValue="">
          <option value="">{t('tasks.add.nobody')}</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="task-client" label={t('tasks.add.client')}>
        <Select id="task-client" name="clientId" defaultValue="">
          <option value="">{t('tasks.add.noClient')}</option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" disabled={pending}>
        {t('tasks.add.submit')}
      </Button>
      {state.status === 'error' && titleError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-5">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}

/** Finishes a task, or opens it again. */
export function TaskDone({
  slug,
  id,
  title,
  done,
}: {
  slug: string;
  id: string;
  title: string;
  done: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={
        done ? t('tasks.list.reopenNamed', { title }) : t('tasks.list.finishNamed', { title })
      }
      onClick={() => {
        startTransition(async () => {
          const next = await doneTaskAction(slug, id, !done);
          if (next.status === 'done') router.refresh();
          else toast.failed(errorText(t, next.code));
        });
      }}
    >
      {done ? t('tasks.list.reopen') : t('tasks.list.finish')}
    </Button>
  );
}

/** Writes an automation: when something happens, add a task. */
export function AutomationForm({ slug, members }: { slug: string; members: Person[] }) {
  const t = useTranslations();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  return (
    <form
      ref={form}
      className="grid gap-3 sm:grid-cols-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await saveAutomationAction(slug, data);
          setState(next);
          if (next.status === 'done') {
            form.current?.reset();
            toast.done(t('tasks.automation.saved'));
            router.refresh();
          }
        });
      }}
    >
      <Field id="automation-name" label={t('tasks.automation.name')}>
        <Input id="automation-name" name="name" maxLength={160} />
      </Field>
      <Field id="automation-trigger" label={t('tasks.automation.trigger')}>
        <Select id="automation-trigger" name="trigger" defaultValue="enquiry-received">
          <option value="enquiry-received">{t('tasks.triggers.enquiry-received')}</option>
          <option value="booking-confirmed">{t('tasks.triggers.booking-confirmed')}</option>
          <option value="contract-executed">{t('tasks.triggers.contract-executed')}</option>
        </Select>
      </Field>
      <Field id="automation-title" label={t('tasks.automation.taskTitle')}>
        <Input id="automation-title" name="title" maxLength={200} />
      </Field>
      <Field id="automation-days" label={t('tasks.automation.dueInDays')}>
        <Input
          id="automation-days"
          name="dueInDays"
          type="number"
          min={0}
          max={365}
          defaultValue={1}
        />
      </Field>
      <Field id="automation-assignee" label={t('tasks.add.assignee')}>
        <Select id="automation-assignee" name="assigneeId" defaultValue="">
          <option value="">{t('tasks.add.nobody')}</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={pending}>
          {t('tasks.automation.save')}
        </Button>
      </div>
      {state.status === 'error' && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}

/** Switches an automation on or off. */
export function AutomationSwitch({
  slug,
  id,
  enabled,
}: {
  slug: string;
  id: string;
  enabled: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const next = await switchAutomationAction(slug, id, !enabled);
          if (next.status === 'done') router.refresh();
        });
      }}
    >
      {enabled ? t('tasks.automation.switchOff') : t('tasks.automation.switchOn')}
    </Button>
  );
}
