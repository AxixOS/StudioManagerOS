/**
 * The voucher shop on a studio's site (ADR 0052). The site's one route hands
 * the request here: what a shop block needs to draw the products as they are
 * now, an order that is posted, and the page a buyer waits on and comes back
 * to. Nothing here prices anything: the command does, from the product and
 * the coupon.
 */
import { commands } from '@studio/core';
import { seal } from '@studio/core/booking';
import { isCommandError, type SiteVisitorActor } from '@studio/core/kernel';
import type { Block } from '@studio/core/site';
import { checkoutOfPageRef, orderPageRef, VOUCHER_PAGE_PREFIX } from '@studio/core/vouchers';
import { getEnv } from '@studio/config/env';
import {
  VOUCHER_FIELDS,
  type FormContext,
  type VoucherOrderState,
  type VoucherShopContext,
  type VoucherValues,
} from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';

/** What the site seals the buyer's way back in with; only the jobs app opens it. */
const RETURN_PURPOSE = 'checkout-return';
const KEY = /^[a-z0-9-]{1,80}$/;

type Returned = NonNullable<VoucherShopContext['returned']>;

/** The reference of a buyer's order page, if the address is one: `''` for one that is not. */
export function voucherRefOf(address: string): string | undefined {
  if (!address.startsWith(VOUCHER_PAGE_PREFIX)) return undefined;
  const ref = address.slice(VOUCHER_PAGE_PREFIX.length);
  return checkoutOfPageRef(getEnv().AUTH_SECRET, ref) === undefined ? '' : ref;
}

/** What the shop blocks of a page need, or nothing if the page has none. */
export async function voucherShopContextFor(
  url: URL,
  forms: FormContext,
  blocks: readonly Block[],
  visitor: SiteVisitorActor,
  returned: Returned | undefined,
): Promise<VoucherShopContext | undefined> {
  if (!blocks.some((block) => block.type === 'voucher-shop')) return undefined;
  const result = await getKernel().run(commands.voucher.shop, {}, visitor);
  if (result.status !== 'done') return undefined;
  const chosen = url.searchParams.get('voucher');
  return {
    products: result.output.products,
    payable: result.output.payable,
    ...(chosen !== null && KEY.test(chosen) ? { chosen } : {}),
    action: forms.action,
    stamp: forms.stamp,
    ...(returned === undefined ? {} : { returned }),
  };
}

const text = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};
const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** Where each input's problems are shown, by the field the command names. */
const FIELD_OF: Record<string, keyof VoucherValues> = {
  amountMinor: 'amount',
  buyerName: 'buyerName',
  buyerEmail: 'buyerEmail',
  recipientName: 'recipientName',
  recipientEmail: 'recipientEmail',
  message: 'message',
  sendOn: 'sendOn',
  couponCode: 'coupon',
};

export type VoucherAnswer =
  { kind: 'ordered'; location: string } | { kind: 'returned'; returned: Returned };

/** An order posted from a shop block: on to its page, or handed back with what is wrong. */
export async function handInVoucher(
  data: FormData,
  block: Extract<Block, { type: 'voucher-shop' }>,
  visitor: SiteVisitorActor,
  origin: string,
  address: string,
  locale: 'de' | 'en',
): Promise<VoucherAnswer> {
  const values: VoucherValues = {
    amount: text(data, VOUCHER_FIELDS.amount),
    buyerName: text(data, VOUCHER_FIELDS.buyerName),
    buyerEmail: text(data, VOUCHER_FIELDS.buyerEmail),
    recipientName: text(data, VOUCHER_FIELDS.recipientName),
    recipientEmail: text(data, VOUCHER_FIELDS.recipientEmail),
    message: text(data, VOUCHER_FIELDS.message),
    sendOn: text(data, VOUCHER_FIELDS.sendOn),
    coupon: text(data, VOUCHER_FIELDS.coupon),
  };
  const secret = getEnv().AUTH_SECRET;
  const amount = Number(values.amount);
  try {
    const result = await getKernel().run(
      commands.voucher.order,
      {
        productKey: text(data, VOUCHER_FIELDS.product),
        amountMinor: Number.isInteger(amount) && amount > 0 ? amount : null,
        buyerName: values.buyerName ?? '',
        buyerEmail: (values.buyerEmail ?? '').trim(),
        recipientName: orNull(values.recipientName ?? ''),
        recipientEmail: orNull(values.recipientEmail ?? ''),
        message: orNull(values.message ?? ''),
        sendOn: orNull(values.sendOn ?? ''),
        couponCode: orNull(values.coupon ?? ''),
        locale,
        // A buyer who leaves Stripe's page comes back to the shop.
        sealedReturn: seal(secret, `${origin}${address}`, RETURN_PURPOSE),
      },
      visitor,
    );
    if (result.status !== 'done') throw new Error('An order must not need approval.');
    return {
      kind: 'ordered',
      location: `${VOUCHER_PAGE_PREFIX}${orderPageRef(secret, result.output.checkoutId)}`,
    };
  } catch (error) {
    if (!isCommandError(error)) throw error;
    const problems: Returned['problems'] = {};
    for (const issue of error.issues) {
      const field = FIELD_OF[issue.path.split('.')[0] ?? ''];
      if (field !== undefined) problems[field] ??= issue.code;
    }
    return { kind: 'returned', returned: { block: block.id, values, problems } };
  }
}

export type VoucherOrderView =
  | { kind: 'away'; url: string }
  | {
      kind: 'page';
      state: VoucherOrderState;
      productName: string;
      sendOn: string | null;
      refresh?: number;
    };

/** What a buyer's order page shows now: on to Stripe, waiting, paid, or stopped. */
export async function voucherOrderView(
  url: URL,
  ref: string,
  visitor: SiteVisitorActor,
): Promise<VoucherOrderView> {
  const checkoutId = ref === '' ? undefined : checkoutOfPageRef(getEnv().AUTH_SECRET, ref);
  if (checkoutId === undefined)
    return { kind: 'page', state: 'none', productName: '', sendOn: null };
  let order;
  try {
    const result = await getKernel().run(commands.voucher.orderState, { checkoutId }, visitor);
    if (result.status !== 'done') throw new Error('Reading an order must not need approval.');
    order = result.output;
  } catch (error) {
    if (isCommandError(error))
      return { kind: 'page', state: 'none', productName: '', sendOn: null };
    throw error;
  }
  const base = { kind: 'page' as const, productName: order.productName, sendOn: order.sendOn };
  if (order.status === 'paid') return { ...base, state: order.sendOn === null ? 'paid' : 'gift' };
  if (order.checkoutFailed || order.status === 'failed') return { ...base, state: 'failed' };
  // Back from Stripe and not confirmed yet: the webhook or the reconciliation brings it.
  if (url.searchParams.get('paid') !== null) return { ...base, state: 'confirming', refresh: 2 };
  if (order.checkoutUrl !== null) return { kind: 'away', url: order.checkoutUrl };
  return { ...base, state: 'preparing', refresh: 1 };
}
