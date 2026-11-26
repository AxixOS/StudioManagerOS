'use client';

import type { ClientDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { addAppointmentAction, cancelAppointmentAction } from './actions.ts';

/** "Add an appointment": something in the calendar that nobody booked online. */
export function AddAppointment({
  slug,
  day,
  clients,
}: {
  slug: string;
  day: string;
  clients: readonly ClientDto[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const problem = (name: string): string | undefined => fieldText(t, problems[name]);
  const titleError = problem('title');
  const timeError = problem('endsAt') ?? problem('startsAt');
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" />
        {t('booking.calendar.add')}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !pending) setOpen(false);
          }}
        >
          <DialogContent>
            <DialogHeader title={t('booking.calendar.form.title')} />
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const title = form.get('title');
                startTransition(async () => {
                  const result = await addAppointmentAction(slug, form);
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
                    t('booking.calendar.form.added', {
                      title: typeof title === 'string' ? title : '',
                    }),
                  );
                  setOpen(false);
                  router.refresh();
                });
              }}
            >
              <Field
                id="appointment-title"
                label={t('booking.calendar.form.what')}
                error={titleError}
              >
                <Input
                  id="appointment-title"
                  name="title"
                  maxLength={200}
                  autoComplete="off"
                  aria-invalid={titleError !== undefined}
                  aria-describedby={fieldDescription('appointment-title', undefined, titleError)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field id="appointment-day" label={t('booking.calendar.form.day')}>
                  <Input id="appointment-day" name="day" type="date" defaultValue={day} required />
                </Field>
                <Field
                  id="appointment-from"
                  label={t('booking.calendar.form.from')}
                  error={timeError}
                >
                  <Input
                    id="appointment-from"
                    name="from"
                    type="time"
                    defaultValue="10:00"
                    required
                  />
                </Field>
                <Field id="appointment-until" label={t('booking.calendar.form.until')}>
                  <Input
                    id="appointment-until"
                    name="until"
                    type="time"
                    defaultValue="11:00"
                    required
                  />
                </Field>
              </div>
              <Field id="appointment-client" label={t('booking.calendar.form.client')}>
                <Select id="appointment-client" name="clientId" defaultValue="">
                  <option value="">{t('booking.calendar.form.noClient')}</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="appointment-location" label={t('booking.calendar.form.location')}>
                <Input
                  id="appointment-location"
                  name="location"
                  maxLength={200}
                  autoComplete="off"
                />
              </Field>
              <Field id="appointment-notes" label={t('booking.calendar.form.notes')}>
                <Textarea id="appointment-notes" name="notes" rows={3} maxLength={5000} />
              </Field>
              {formError !== undefined && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  {t('shell.actions.cancel')}
                </Button>
                <Button type="submit" disabled={pending} aria-busy={pending}>
                  {t('shell.actions.save')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Cancels an appointment, after asking: a booked one tells its client by email. */
export function CancelAppointment({
  slug,
  appointment,
}: {
  slug: string;
  appointment: { id: string; title: string; booked: boolean };
}) {
  const t = useTranslations();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setAsking(true);
        }}
      >
        {t('booking.calendar.cancel', { title: appointment.title })}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('booking.calendar.confirmTitle')}
        description={
          appointment.booked
            ? t('booking.calendar.confirmBooked')
            : t('booking.calendar.confirmManual')
        }
        facts={[{ label: t('booking.calendar.form.what'), value: appointment.title }]}
        confirmLabel={t('booking.calendar.confirm')}
        cancelLabel={t('booking.calendar.keep')}
        pending={pending}
        error={error}
        onConfirm={() => {
          startTransition(async () => {
            const result = await cancelAppointmentAction(slug, appointment.id);
            if (result.status === 'error') {
              setError(errorText(t, result.code));
              return;
            }
            setAsking(false);
            toast.done(t('booking.calendar.cancelledDone', { title: appointment.title }));
            router.refresh();
          });
        }}
        onCancel={() => {
          setAsking(false);
          setError(undefined);
        }}
      />
    </>
  );
}
