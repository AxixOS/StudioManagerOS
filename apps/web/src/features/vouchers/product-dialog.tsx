'use client';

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
import { saveVoucherProductAction } from './actions.ts';

export interface ProductRow {
  id: string;
  kind: 'session' | 'value';
  name: string;
  description: string | null;
  currency: string;
  priceMinor: number | null;
  rateBp: number | null;
  amounts: number[] | null;
  validityMonths: number | null;
  onSale: boolean;
  removed: boolean;
}

const RATES = [2_000, 1_300, 1_000, 0] as const;

/**
 * One voucher product (ADR 0052). A session voucher has a price with its VAT
 * rate, because its sale is taxed; a value voucher has the amounts it is
 * offered in, one per line. How long it is valid is the studio's choice; a
 * short limit may not hold, and the form says so.
 */
export function ProductDialog({
  slug,
  product,
  currency,
  onClose,
}: {
  slug: string;
  /** The product to change, or `null` to add one. */
  product: ProductRow | null;
  currency: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [kind, setKind] = useState<'session' | 'value'>(product?.kind ?? 'value');
  const [pending, startTransition] = useTransition();
  const money = product?.currency ?? currency;
  const problem = (...names: string[]): string | undefined => {
    const code = names.map((name) => state.fields?.[name]).find((found) => found !== undefined);
    return state.status === 'error' ? fieldText(t, code) : undefined;
  };
  const formError =
    state.status === 'error' && Object.keys(state.fields ?? {}).length === 0
      ? errorText(t, state.code)
      : undefined;
  const nameError = problem('name');
  const priceError = problem('priceMinor', 'rateBp');
  const amountsError = problem('amounts');
  const validityHint = t('vouchers.product.validityHint');

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader
          title={
            product === null ? t('vouchers.product.addTitle') : t('vouchers.product.editTitle')
          }
        />
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            startTransition(async () => {
              const next = await saveVoucherProductAction(slug, product?.id ?? null, money, form);
              setState(next);
              if (next.status !== 'done') return;
              toast.done(t('vouchers.product.saved'));
              onClose();
              router.refresh();
            });
          }}
        >
          <Field id="voucher-kind" label={t('vouchers.product.kind')}>
            <Select
              id="voucher-kind"
              name="kind"
              value={kind}
              disabled={product !== null}
              onChange={(event) => {
                setKind(event.target.value === 'session' ? 'session' : 'value');
              }}
            >
              <option value="value">{t('vouchers.product.kinds.value')}</option>
              <option value="session">{t('vouchers.product.kinds.session')}</option>
            </Select>
          </Field>
          {product !== null && <input type="hidden" name="kind" value={kind} />}
          <Field id="voucher-name" label={t('vouchers.product.name')} error={nameError}>
            <Input
              id="voucher-name"
              name="name"
              defaultValue={product?.name ?? ''}
              maxLength={120}
              required
              autoComplete="off"
              aria-invalid={nameError !== undefined}
              aria-describedby={fieldDescription('voucher-name', undefined, nameError)}
            />
          </Field>
          <Field id="voucher-description" label={t('vouchers.product.description')}>
            <Textarea
              id="voucher-description"
              name="description"
              defaultValue={product?.description ?? ''}
              maxLength={600}
            />
          </Field>
          {kind === 'session' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="voucher-price"
                label={t('vouchers.product.price', { currency: money })}
                error={priceError}
              >
                <Input
                  id="voucher-price"
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={
                    product?.priceMinor == null ? '' : minorToDecimal(product.priceMinor, money)
                  }
                  aria-invalid={priceError !== undefined}
                  aria-describedby={fieldDescription('voucher-price', undefined, priceError)}
                />
              </Field>
              <Field id="voucher-rate" label={t('vouchers.product.rate')}>
                <Select
                  id="voucher-rate"
                  name="rateBp"
                  defaultValue={String(product?.rateBp ?? 2_000)}
                >
                  {RATES.map((rate) => (
                    <option key={rate} value={String(rate)}>{`${String(rate / 100)} %`}</option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <Field
              id="voucher-amounts"
              label={t('vouchers.product.amounts', { currency: money })}
              hint={t('vouchers.product.amountsHint')}
              error={amountsError}
            >
              <Textarea
                id="voucher-amounts"
                name="amounts"
                rows={3}
                defaultValue={(product?.amounts ?? [])
                  .map((a) => minorToDecimal(a, money))
                  .join('\n')}
                aria-invalid={amountsError !== undefined}
                aria-describedby={fieldDescription(
                  'voucher-amounts',
                  t('vouchers.product.amountsHint'),
                  amountsError,
                )}
              />
            </Field>
          )}
          <Field
            id="voucher-validity"
            label={t('vouchers.product.validity')}
            hint={validityHint}
            error={problem('validityMonths')}
          >
            <Input
              id="voucher-validity"
              name="validityMonths"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={product?.validityMonths == null ? '' : String(product.validityMonths)}
              aria-describedby={fieldDescription('voucher-validity', validityHint, undefined)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="onSale" defaultChecked={product?.onSale ?? true} />
            {t('vouchers.product.onSale')}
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
