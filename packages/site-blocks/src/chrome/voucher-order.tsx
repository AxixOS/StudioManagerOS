import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import type { SiteTranslate } from '../translator.ts';

/**
 * Where a voucher buyer waits for the payment page, and comes back to from it
 * (ADR 0052). Plain words, no script: while something is on its way the page
 * reloads itself (the document's refresh) and says so.
 */
export type VoucherOrderState = 'preparing' | 'confirming' | 'paid' | 'gift' | 'failed' | 'none';

export function VoucherOrderPage({
  state,
  productName,
  giftDay,
  shopPath,
  t,
}: {
  state: VoucherOrderState;
  productName: string;
  /** For a gift: the day it is sent, written out already. */
  giftDay: string | null;
  /** Where the shop is, for "back"; `null` when it is not known. */
  shopPath: string | null;
  t: SiteTranslate;
}): ReactNode {
  const text =
    state === 'preparing'
      ? t('vouchers.preparing')
      : state === 'confirming'
        ? t('vouchers.confirming')
        : state === 'paid'
          ? t('vouchers.paid')
          : state === 'gift'
            ? t('vouchers.paidGift', { day: giftDay ?? '' })
            : state === 'failed'
              ? t('vouchers.failed')
              : t('vouchers.notFound');
  return (
    <div className={`${CONTAINER} grid max-w-3xl gap-8 py-12 sm:py-16`}>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        {state === 'none' ? t('vouchers.title') : productName}
      </h1>
      <p role="status" className="rounded-site bg-card p-5 text-lg text-ink">
        {text}
      </p>
      {shopPath !== null && (state === 'failed' || state === 'paid' || state === 'gift') && (
        <p className="text-base text-ink">
          <a href={shopPath} className="underline">
            {t('vouchers.back')}
          </a>
        </p>
      )}
    </div>
  );
}
