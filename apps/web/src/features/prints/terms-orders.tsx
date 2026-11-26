'use client';

import { minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeRetryAction, savePrintTermsAction } from './actions.ts';

export interface PrintTerms {
  shippingMinor: number;
  taxBp: number;
  returnAddress: {
    name: string;
    addr1: string;
    addr2: string | null;
    city: string;
    state: string;
    zip: string;
  } | null;
}

/** One shipping fee per order, one tax rate, and the label's return address (Matt, 23 Nov 2026). */
export function PrintTermsForm({ slug, terms }: { slug: string; terms: PrintTerms }) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const shippingError = fieldText(t, state.fields?.shippingMinor);
  const taxError = fieldText(t, state.fields?.taxBp);
  const address = terms.returnAddress;
  const line = (id: string, name: string, label: string, value: string, autoComplete?: string) => (
    <Field id={id} label={label}>
      <Input id={id} name={name} defaultValue={value} autoComplete={autoComplete} />
    </Field>
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 sm:items-start"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await savePrintTermsAction(slug, form);
          setState(next);
          if (next.status !== 'done') return;
          toast.done(t('prints.terms.saved'));
          router.refresh();
        });
      }}
    >
      <Field id="print-shipping" label={t('prints.terms.shipping')} error={shippingError}>
        <Input
          id="print-shipping"
          name="shipping"
          inputMode="decimal"
          defaultValue={minorToDecimal(terms.shippingMinor, 'USD')}
          aria-invalid={shippingError !== undefined}
          aria-describedby={fieldDescription('print-shipping', undefined, shippingError)}
        />
      </Field>
      <Field
        id="print-tax"
        label={t('prints.terms.tax')}
        hint={t('prints.terms.taxHint')}
        error={taxError}
      >
        <Input
          id="print-tax"
          name="tax"
          inputMode="decimal"
          defaultValue={String(terms.taxBp / 100)}
          aria-invalid={taxError !== undefined}
          aria-describedby={fieldDescription('print-tax', t('prints.terms.taxHint'), taxError)}
        />
      </Field>
      <p className="text-sm font-medium sm:col-span-2">{t('prints.terms.returnAddress')}</p>
      {line(
        'return-name',
        'returnName',
        t('prints.terms.name'),
        address?.name ?? '',
        'organization',
      )}
      {line(
        'return-addr1',
        'addr1',
        t('prints.terms.addr1'),
        address?.addr1 ?? '',
        'address-line1',
      )}
      {line(
        'return-addr2',
        'addr2',
        t('prints.terms.addr2'),
        address?.addr2 ?? '',
        'address-line2',
      )}
      {line('return-city', 'city', t('prints.terms.city'), address?.city ?? '', 'address-level2')}
      {line(
        'return-state',
        'state',
        t('prints.terms.state'),
        address?.state ?? '',
        'address-level1',
      )}
      {line('return-zip', 'zip', t('prints.terms.zip'), address?.zip ?? '', 'postal-code')}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {t('prints.terms.save')}
        </Button>
      </div>
      {state.status === 'error' && shippingError === undefined && taxError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}

export interface PrintOrderRow {
  id: string;
  when: string;
  what: string;
  total: string;
  shipTo: string;
  status: string;
  tracking: { label: string; url: string | null } | null;
  failed: boolean;
}

/** The paid print orders, each with where it is; one that failed can be placed again, with approval. */
export function PrintOrders({ slug, orders }: { slug: string; orders: PrintOrderRow[] }) {
  const t = useTranslations();
  const flow = useProposal(slug);
  if (orders.length === 0)
    return <p className="text-sm text-muted-foreground">{t('prints.orders.none')}</p>;
  return (
    <>
      <ul className="grid gap-2">
        {orders.map((order) => (
          <li key={order.id} className="grid gap-1 rounded-lg border p-3 text-sm">
            <span className="font-medium">{`${order.what} · ${order.total}`}</span>
            <span className="text-muted-foreground">{`${order.when} · ${order.shipTo} · ${order.status}`}</span>
            {order.tracking !== null &&
              (order.tracking.url === null ? (
                <span>{order.tracking.label}</span>
              ) : (
                <a href={order.tracking.url} className="underline">
                  {order.tracking.label}
                </a>
              ))}
            {order.failed && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={flow.pending}
                  onClick={() => {
                    flow.propose(() => proposeRetryAction(slug, order.id));
                  }}
                >
                  {t('prints.orders.retry')}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('prints.orders.retryTitle')}
        description={t('prints.orders.retryText')}
        facts={[{ label: t('prints.orders.print'), value: flow.proposal?.facts.print ?? '' }]}
        confirmLabel={t('prints.orders.retryApprove')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('prints.orders.retried'));
          });
        }}
        onCancel={() => {
          flow.dismiss();
        }}
      />
    </>
  );
}
