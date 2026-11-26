/**
 * What the price column of a price list says for one row. The amount itself is
 * written by the one money formatter in `@studio/core/money`.
 */
import { formatMoney } from '@studio/core/money';
import type { Pricing } from '@studio/core/site';

type Translate = (key: 'prices.from' | 'prices.onRequest', values?: { price: string }) => string;

/** A row without a stated price says so in words. */
export function formatPricing(pricing: Pricing, locale: string, t: Translate): string {
  if (pricing.kind === 'on-request') return t('prices.onRequest');
  const price = formatMoney(pricing.amountMinor, pricing.currency, locale);
  return pricing.kind === 'from' ? t('prices.from', { price }) : price;
}
