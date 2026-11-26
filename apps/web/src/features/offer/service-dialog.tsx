'use client';

import type { ServiceDto } from '@studio/core';
import { minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { saveServiceAction } from './actions.ts';

const KINDS = ['none', 'fixed', 'from'] as const;
type Kind = (typeof KINDS)[number];

interface Props {
  slug: string;
  /** The service to change, or `null` to add one. */
  service: ServiceDto | null;
  /** The studio's currency: what a new price is typed in. */
  currency: string;
  onClose: () => void;
}

/**
 * The form for one service. A price is optional: a service may be on the list
 * without one, and then the list says "no price stated" instead of a number.
 * A price that is stated is typed the way people write money; the server reads
 * it and gives it back if it cannot.
 */
export function ServiceDialog({ slug, service, currency, onClose }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [kind, setKind] = useState<Kind>(service?.price?.kind ?? 'none');
  const [pending, startTransition] = useTransition();
  // A price keeps the currency it was stated in. Only a new one takes the studio's.
  const priceCurrency = service?.price?.currency ?? currency;

  const problem = (...names: string[]): string | undefined => {
    const code = names.map((name) => state.fields?.[name]).find((found) => found !== undefined);
    return state.status === 'error' ? fieldText(t, code) : undefined;
  };
  const nameError = problem('name');
  const descriptionError = problem('description');
  const amountError = problem('amount', 'price.amountMinor', 'price.currency', 'price.kind');
  const formError =
    state.status === 'error' && Object.keys(state.fields ?? {}).length === 0
      ? errorText(t, state.code)
      : undefined;
  const descriptionHint = t('offer.form.descriptionHint');
  const amountHint = t('offer.form.amountHint');

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader
          title={service === null ? t('offer.form.addTitle') : t('offer.form.editTitle')}
        />
        <form
          className="grid gap-4"
          noValidate
          // Sent by hand, so what was typed stays in the fields when the server gives it back.
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            startTransition(async () => {
              const next = await saveServiceAction(slug, service?.id ?? null, idle, form);
              setState(next);
              if (next.status !== 'done') return;
              const name = form.get('name');
              toast.done(
                t('offer.form.saved', { service: typeof name === 'string' ? name.trim() : '' }),
              );
              onClose();
              router.refresh();
            });
          }}
        >
          <Field id="service-name" label={t('offer.form.name')} error={nameError}>
            <Input
              id="service-name"
              name="name"
              defaultValue={service?.name ?? ''}
              maxLength={120}
              required
              autoComplete="off"
              aria-invalid={nameError !== undefined}
              aria-describedby={fieldDescription('service-name', undefined, nameError)}
            />
          </Field>
          <Field
            id="service-description"
            label={t('offer.form.description')}
            hint={descriptionHint}
            error={descriptionError}
          >
            <Textarea
              id="service-description"
              name="description"
              defaultValue={service?.description ?? ''}
              maxLength={400}
              aria-invalid={descriptionError !== undefined}
              aria-describedby={fieldDescription(
                'service-description',
                descriptionHint,
                descriptionError,
              )}
            />
          </Field>
          <Field id="service-price-kind" label={t('offer.form.priceKind')}>
            <Select
              id="service-price-kind"
              name="priceKind"
              value={kind}
              onChange={(event) => {
                setKind(KINDS.find((known) => known === event.target.value) ?? 'none');
              }}
            >
              {KINDS.map((known) => (
                <option key={known} value={known}>
                  {t(`offer.form.kinds.${known}`)}
                </option>
              ))}
            </Select>
          </Field>
          {kind !== 'none' && (
            <Field
              id="service-amount"
              label={t('offer.form.amount', { currency: priceCurrency })}
              hint={amountHint}
              error={amountError}
            >
              <Input
                id="service-amount"
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={
                  service?.price == null
                    ? ''
                    : minorToDecimal(service.price.amountMinor, service.price.currency)
                }
                aria-invalid={amountError !== undefined}
                aria-describedby={fieldDescription('service-amount', amountHint, amountError)}
              />
            </Field>
          )}
          <input type="hidden" name="currency" value={priceCurrency} />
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
