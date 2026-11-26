import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import type { SiteTranslate } from '../translator.ts';

/**
 * What a client sees by the link in an invoice's email (ADR 0051): the
 * invoice, what is still open, and a button to pay it by card. Plain links and
 * one form, no script, in the studio's own frame. While the payment page is
 * being made, and while a payment is being confirmed, the page reloads itself
 * (the document's refresh), and says so.
 */
export type PayState =
  /** The invoice, with "Pay" if it can be paid. */
  | 'open'
  /** The client pressed "Pay": Stripe's page is being made. */
  | 'preparing'
  /** The client came back from paying: the payment is being confirmed. */
  | 'confirming'
  /** Nothing is open any more. */
  | 'paid'
  /** The payment page could not be made. */
  | 'failed';

export interface PaidInvoiceProps {
  state: PayState;
  /** The invoice's number, and what is open, formatted already. */
  number: string;
  balance: string;
  /** Whether the studio takes cards and the balance is one Stripe takes. */
  payable: boolean;
  /** The link's own address: the form posts to it, and "back" leads to it. */
  action: string;
  /** The invoice, drawn by the one renderer of documents. */
  document: ReactNode;
  t: SiteTranslate;
}

const button =
  'inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong editorial:rounded-none';

function Notice({ state, t }: { state: PayState; t: SiteTranslate }): ReactNode {
  const text =
    state === 'preparing'
      ? t('invoice.preparing')
      : state === 'confirming'
        ? t('invoice.confirming')
        : state === 'paid'
          ? t('invoice.paid')
          : state === 'failed'
            ? t('invoice.failed')
            : undefined;
  if (text === undefined) return null;
  return (
    <p role="status" className="rounded-site bg-card p-5 text-lg text-ink">
      {text}
    </p>
  );
}

export function PaidInvoice({
  state,
  number,
  balance,
  payable,
  action,
  document,
  t,
}: PaidInvoiceProps): ReactNode {
  const open = state === 'open' || state === 'failed';
  return (
    <div className={`${CONTAINER} grid max-w-4xl gap-8 py-12 sm:py-16`}>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        {t('invoice.heading', { number })}
      </h1>
      <Notice state={state} t={t} />
      {open && (
        <div className="grid gap-4 rounded-site border border-line p-6 editorial:rounded-none">
          <p className="text-xl text-ink">{t('invoice.open', { balance })}</p>
          {payable ? (
            <form method="post" action={action}>
              <button type="submit" className={button}>
                {t('invoice.pay', { balance })}
              </button>
            </form>
          ) : (
            <p className="text-base text-ink">{t('invoice.otherwise')}</p>
          )}
        </div>
      )}
      {state === 'confirming' && (
        <p className="text-base text-ink">
          <a href={action} className="underline">
            {t('invoice.back')}
          </a>
        </p>
      )}
      <div
        role="region"
        aria-label={t('invoice.region')}
        className="min-w-0 overflow-x-auto rounded-site border border-line"
        tabIndex={0}
      >
        <div className="min-w-[210mm]">{document}</div>
      </div>
    </div>
  );
}

export function NoInvoice({ t }: { t: SiteTranslate }): ReactNode {
  return (
    <div className={`${CONTAINER} grid max-w-3xl gap-8 py-12 sm:py-16`}>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t('invoice.title')}</h1>
      <p className="text-lg text-ink">{t('invoice.notFound')}</p>
    </div>
  );
}
