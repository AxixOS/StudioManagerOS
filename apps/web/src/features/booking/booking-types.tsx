'use client';

import { minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { removeBookingTypeAction, saveBookingTypeAction } from './actions.ts';

export interface BookingTypeLine {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  noticeMinutes: number;
  horizonDays: number;
  dailyCap: number | null;
  stepMinutes: number;
  location: string | null;
  price: { amountMinor: number; currency: string } | null;
  cancelUntilHours: number;
  bookable: boolean;
}

const NUMBERS = [
  ['durationMinutes', 'booking.setup.form.duration'],
  ['bufferBeforeMinutes', 'booking.setup.form.bufferBefore'],
  ['bufferAfterMinutes', 'booking.setup.form.bufferAfter'],
  ['noticeHours', 'booking.setup.form.notice'],
  ['horizonDays', 'booking.setup.form.horizon'],
  ['stepMinutes', 'booking.setup.form.step'],
  ['cancelUntilHours', 'booking.setup.form.cancelUntil'],
  ['dailyCap', 'booking.setup.form.cap'],
] as const;

/** Each number field's own name in the command, where its errors are filed. */
const COMMAND_FIELD: Record<(typeof NUMBERS)[number][0], string> = {
  durationMinutes: 'durationMinutes',
  bufferBeforeMinutes: 'bufferBeforeMinutes',
  bufferAfterMinutes: 'bufferAfterMinutes',
  noticeHours: 'noticeMinutes',
  horizonDays: 'horizonDays',
  stepMinutes: 'stepMinutes',
  cancelUntilHours: 'cancelUntilHours',
  dailyCap: 'dailyCap',
};

const defaults = {
  durationMinutes: 60,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  noticeHours: 24,
  horizonDays: 90,
  stepMinutes: 60,
  cancelUntilHours: 48,
  dailyCap: '',
};

function TypeDialog({
  slug,
  currency,
  type,
  onClose,
}: {
  slug: string;
  currency: string;
  type: BookingTypeLine | null;
  onClose: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const problem = (name: string): string | undefined => fieldText(t, problems[name]);
  const initial = (name: (typeof NUMBERS)[number][0]): string | number => {
    if (type === null) return defaults[name];
    if (name === 'noticeHours') return type.noticeMinutes / 60;
    if (name === 'dailyCap') return type.dailyCap ?? '';
    return type[name];
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader
          title={
            type === null
              ? t('booking.setup.form.addTitle')
              : t('booking.setup.form.editTitle', { name: type.name })
          }
        />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const name = form.get('name');
            startTransition(async () => {
              const result = await saveBookingTypeAction(
                slug,
                type?.id ?? null,
                type?.price?.currency ?? currency,
                form,
              );
              if (result.status === 'error') {
                setProblems(result.fields ?? {});
                setFormError(
                  Object.keys(result.fields ?? {}).length === 0
                    ? errorText(t, result.code)
                    : undefined,
                );
                return;
              }
              toast.done(
                t('booking.setup.form.saved', {
                  name: typeof name === 'string' ? name.trim() : '',
                }),
              );
              onClose();
              router.refresh();
            });
          }}
        >
          <Field id="type-name" label={t('booking.setup.form.name')} error={problem('name')}>
            <Input
              id="type-name"
              name="name"
              defaultValue={type?.name ?? ''}
              maxLength={120}
              autoComplete="off"
              aria-describedby={fieldDescription('type-name', undefined, problem('name'))}
            />
          </Field>
          <Field id="type-description" label={t('booking.setup.form.description')}>
            <Textarea
              id="type-description"
              name="description"
              rows={2}
              defaultValue={type?.description ?? ''}
              maxLength={400}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {NUMBERS.map(([name, label]) => {
              const id = `type-${name}`;
              const error = problem(COMMAND_FIELD[name]);
              return (
                <Field key={name} id={id} label={t(label)} error={error}>
                  <Input
                    id={id}
                    name={name}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    defaultValue={initial(name)}
                    aria-invalid={error !== undefined}
                    aria-describedby={fieldDescription(id, undefined, error)}
                  />
                </Field>
              );
            })}
            <Field id="type-location" label={t('booking.setup.form.location')}>
              <Input
                id="type-location"
                name="location"
                defaultValue={type?.location ?? ''}
                maxLength={200}
                autoComplete="off"
              />
            </Field>
            <Field
              id="type-price"
              label={t('booking.setup.form.price', { currency: type?.price?.currency ?? currency })}
              error={problem('price')}
            >
              <Input
                id="type-price"
                name="price"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={
                  type?.price == null
                    ? ''
                    : minorToDecimal(type.price.amountMinor, type.price.currency)
                }
                aria-describedby={fieldDescription('type-price', undefined, problem('price'))}
              />
            </Field>
          </div>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              name="bookable"
              defaultChecked={type?.bookable ?? true}
              className="size-4"
            />
            {t('booking.setup.form.bookable')}
          </label>
          {formError !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              {t('shell.actions.cancel')}
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {t('shell.actions.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What can be booked, with Add, Change and Remove (with Undo). */
export function BookingTypes({
  slug,
  currency,
  types,
  mayEdit,
}: {
  slug: string;
  currency: string;
  types: readonly BookingTypeLine[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [editing, setEditing] = useState<BookingTypeLine | 'new'>();
  const [pending, startTransition] = useTransition();
  const setRemoved = (type: BookingTypeLine, removed: boolean): void => {
    startTransition(async () => {
      const result = await removeBookingTypeAction(slug, type.id, removed);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      if (removed) {
        toast.undoable(t('booking.setup.removedType', { name: type.name }), {
          label: t('shell.actions.undo'),
          run: () => {
            setRemoved(type, false);
          },
        });
      } else {
        toast.done(t('booking.setup.restoredType', { name: type.name }));
      }
      router.refresh();
    });
  };
  return (
    <div className="grid gap-4">
      {mayEdit && (
        <div>
          <Button
            onClick={() => {
              setEditing('new');
            }}
          >
            <Plus aria-hidden="true" />
            {t('booking.setup.addType')}
          </Button>
        </div>
      )}
      {types.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('booking.setup.noTypes')}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {types.map((type) => (
            <li key={type.id} className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{type.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {t('booking.setup.summary', {
                    minutes: type.durationMinutes,
                    hours: type.cancelUntilHours,
                  })}
                  {!type.bookable && ` · ${t('booking.setup.hidden')}`}
                </span>
              </span>
              {mayEdit && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    aria-label={t('booking.setup.editType', { name: type.name })}
                    onClick={() => {
                      setEditing(type);
                    }}
                  >
                    {t('booking.setup.change')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    aria-label={t('booking.setup.removeType', { name: type.name })}
                    onClick={() => {
                      setRemoved(type, true);
                    }}
                  >
                    {t('booking.setup.remove')}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing !== undefined && (
        <TypeDialog
          slug={slug}
          currency={currency}
          type={editing === 'new' ? null : editing}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
