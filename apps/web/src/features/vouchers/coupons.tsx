'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { addCouponAction } from './actions.ts';

export interface CouponRow {
  id: string;
  code: string;
  kind: 'percent' | 'amount';
  value: number;
  currency: string | null;
  maxUses: number | null;
  uses: number;
  validUntil: string | null;
  active: boolean;
}

/** Codes that take something off a voucher (ADR 0052), each checked on the server when it is used. */
export function VoucherCoupons({
  slug,
  coupons,
  currency,
  mayEdit,
}: {
  slug: string;
  coupons: readonly CouponRow[];
  currency: string;
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const problem = (name: string) =>
    state.status === 'error' ? fieldText(t, state.fields?.[name]) : undefined;
  const codeError = problem('code');
  const valueError = problem('value');
  const formError =
    state.status === 'error' && Object.keys(state.fields ?? {}).length === 0
      ? errorText(t, state.code)
      : undefined;

  return (
    <section className="grid gap-3" aria-labelledby="coupons-heading">
      <h2 id="coupons-heading" className="text-lg font-medium">
        {t('vouchers.coupon.heading')}
      </h2>
      {coupons.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('vouchers.coupon.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="rounded-lg border p-3 text-sm">
              <span className="font-mono font-medium">{coupon.code}</span>
              {' · '}
              {coupon.kind === 'percent'
                ? `${String(coupon.value / 100)} %`
                : formatMoney(coupon.value, coupon.currency ?? currency, locale, {
                    cents: 'always',
                  })}
              {' · '}
              {t('vouchers.coupon.used', {
                uses: coupon.uses,
                max: coupon.maxUses === null ? '∞' : String(coupon.maxUses),
              })}
              {coupon.validUntil !== null &&
                ` · ${t('vouchers.coupon.until', { day: coupon.validUntil })}`}
            </li>
          ))}
        </ul>
      )}
      {mayEdit && (
        <form
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const target = event.currentTarget;
            startTransition(async () => {
              const next = await addCouponAction(slug, currency, form);
              setState(next);
              if (next.status !== 'done') return;
              target.reset();
              toast.done(t('vouchers.coupon.added'));
              router.refresh();
            });
          }}
        >
          <Field id="coupon-code" label={t('vouchers.coupon.code')} error={codeError}>
            <Input
              id="coupon-code"
              name="code"
              maxLength={40}
              autoComplete="off"
              aria-invalid={codeError !== undefined}
              aria-describedby={fieldDescription('coupon-code', undefined, codeError)}
            />
          </Field>
          <Field id="coupon-kind" label={t('vouchers.coupon.kind')}>
            <Select id="coupon-kind" name="kind" defaultValue="percent">
              <option value="percent">{t('vouchers.coupon.kinds.percent')}</option>
              <option value="amount">{t('vouchers.coupon.kinds.amount', { currency })}</option>
            </Select>
          </Field>
          <Field id="coupon-value" label={t('vouchers.coupon.value')} error={valueError}>
            <Input
              id="coupon-value"
              name="value"
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={valueError !== undefined}
              aria-describedby={fieldDescription('coupon-value', undefined, valueError)}
            />
          </Field>
          <Field id="coupon-uses" label={t('vouchers.coupon.maxUses')}>
            <Input id="coupon-uses" name="maxUses" inputMode="numeric" autoComplete="off" />
          </Field>
          <Field id="coupon-until" label={t('vouchers.coupon.validUntil')}>
            <Input id="coupon-until" name="validUntil" type="date" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {t('vouchers.coupon.add')}
            </Button>
          </div>
          {formError !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
              {formError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
