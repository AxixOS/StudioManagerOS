'use client';

import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import {
  disableSequenceAction,
  proposeSequenceEnableAction,
  saveSequenceAction,
  type EditedStep,
} from './actions.ts';

type Trigger = 'booking-confirmed' | 'enquiry-received';

/**
 * A sequence (ADR 0059): its trigger, and steps of a template at a moment.
 * Switching it on is a proposal the owner approves; changing its steps
 * switches it off until it is approved again, and the editor says so.
 */
export function SequenceEditor({
  slug,
  sequence,
  templates,
  mayEnable,
}: {
  slug: string;
  sequence: {
    id: string;
    name: string;
    trigger: Trigger;
    steps: EditedStep[];
    enabled: boolean;
  } | null;
  templates: { id: string; name: string }[];
  mayEnable: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const flow = useProposal(slug);
  const [name, setName] = useState(sequence?.name ?? '');
  const [trigger, setTrigger] = useState<Trigger>(sequence?.trigger ?? 'booking-confirmed');
  const [steps, setSteps] = useState<EditedStep[]>(
    sequence?.steps ?? [
      { templateId: templates[0]?.id ?? '', amount: 1, unit: 'days', anchor: 'after-trigger' },
    ],
  );
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const change = (index: number, patch: Partial<EditedStep>) => {
    setSteps((current) => current.map((step, at) => (at === index ? { ...step, ...patch } : step)));
  };
  const anchors =
    trigger === 'booking-confirmed'
      ? (['after-trigger', 'before-session', 'after-session'] as const)
      : (['after-trigger'] as const);

  return (
    <div className="grid gap-5">
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const saved = await saveSequenceAction(slug, sequence?.id ?? null, {
              name,
              trigger,
              steps,
            });
            if (saved.status === 'done' && saved.id !== undefined) {
              setError(undefined);
              toast.done(
                sequence?.enabled === true && saved.enabled === false
                  ? t('messages.sequence.savedOff')
                  : t('messages.sequence.saved'),
              );
              router.push(`/studio/${slug}/messages/sequences/${saved.id}`);
              router.refresh();
            } else {
              setError(errorText(t, saved.code));
            }
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="sequence-name" label={t('messages.sequence.name')}>
            <Input
              id="sequence-name"
              value={name}
              maxLength={160}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field id="sequence-trigger" label={t('messages.sequence.trigger')}>
            <Select
              id="sequence-trigger"
              value={trigger}
              disabled={sequence !== null}
              onChange={(event) => {
                setTrigger(event.target.value as Trigger);
              }}
            >
              <option value="booking-confirmed">{t('messages.triggers.booking-confirmed')}</option>
              <option value="enquiry-received">{t('messages.triggers.enquiry-received')}</option>
            </Select>
          </Field>
        </div>
        <ol className="grid gap-3">
          {steps.map((step, index) => (
            <li
              key={step.key ?? `new-${String(index)}`}
              className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_6rem_8rem_12rem_auto] sm:items-end"
            >
              <Field
                id={`step-${String(index)}-template`}
                label={t('messages.sequence.step', { number: index + 1 })}
              >
                <Select
                  id={`step-${String(index)}-template`}
                  value={step.templateId}
                  onChange={(event) => {
                    change(index, { templateId: event.target.value });
                  }}
                >
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={`step-${String(index)}-amount`} label={t('messages.sequence.amount')}>
                <Input
                  id={`step-${String(index)}-amount`}
                  type="number"
                  min={0}
                  max={1000}
                  value={step.amount}
                  onChange={(event) => {
                    change(index, { amount: Number(event.target.value) });
                  }}
                />
              </Field>
              <Field id={`step-${String(index)}-unit`} label={t('messages.sequence.unit')}>
                <Select
                  id={`step-${String(index)}-unit`}
                  value={step.unit}
                  onChange={(event) => {
                    change(index, { unit: event.target.value as EditedStep['unit'] });
                  }}
                >
                  <option value="minutes">{t('messages.units.minutes')}</option>
                  <option value="hours">{t('messages.units.hours')}</option>
                  <option value="days">{t('messages.units.days')}</option>
                </Select>
              </Field>
              <Field id={`step-${String(index)}-anchor`} label={t('messages.sequence.anchor')}>
                <Select
                  id={`step-${String(index)}-anchor`}
                  value={step.anchor}
                  onChange={(event) => {
                    change(index, { anchor: event.target.value as EditedStep['anchor'] });
                  }}
                >
                  {anchors.map((anchor) => (
                    <option key={anchor} value={anchor}>
                      {t(`messages.anchors.${anchor}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={steps.length === 1}
                onClick={() => {
                  setSteps(steps.filter((_, at) => at !== index));
                }}
              >
                {t('messages.sequence.remove')}
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSteps([
                ...steps,
                {
                  templateId: templates[0]?.id ?? '',
                  amount: 1,
                  unit: 'days',
                  anchor: 'after-trigger',
                },
              ]);
            }}
          >
            {t('messages.sequence.add')}
          </Button>
          <Button type="submit" disabled={pending}>
            {t('messages.sequence.save')}
          </Button>
          {error !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </div>
      </form>
      {sequence !== null && (
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <p role="status" className="text-sm font-medium">
            {sequence.enabled ? t('messages.sequence.on') : t('messages.sequence.off')}
          </p>
          {sequence.enabled ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  const done = await disableSequenceAction(slug, sequence.id);
                  if (done.status === 'done') {
                    toast.done(t('messages.sequence.switchedOff'));
                    router.refresh();
                  }
                });
              }}
            >
              {t('messages.sequence.switchOff')}
            </Button>
          ) : (
            mayEnable && (
              <Button
                type="button"
                disabled={flow.pending}
                onClick={() => {
                  flow.propose(() => proposeSequenceEnableAction(slug, sequence.id));
                }}
              >
                {t('messages.sequence.switchOn')}
              </Button>
            )
          )}
          {flow.proposal === undefined && flow.errorCode !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, flow.errorCode)}
            </p>
          )}
        </div>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('messages.enable.title')}
        description={t('messages.enable.text')}
        facts={[
          { label: t('messages.enable.sequence'), value: flow.proposal?.facts.sequence ?? '' },
          { label: t('messages.enable.steps'), value: flow.proposal?.facts.steps ?? '' },
          { label: t('messages.enable.marketing'), value: flow.proposal?.facts.marketing ?? '' },
        ]}
        confirmLabel={t('messages.enable.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('messages.enable.done'));
            router.refresh();
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </div>
  );
}
