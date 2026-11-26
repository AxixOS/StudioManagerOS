'use server';

import { commands } from '@studio/core';
import { parseAmount } from '@studio/core/money';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const refresh = (slug: string): void => {
  revalidatePath(`/studio/${slug}/vouchers`, 'layout');
  revalidatePath(`/studio/${slug}/invoices`, 'layout');
};

/**
 * One amount per line as minor units, each read as people write money: a comma
 * may be the decimal mark, so lines separate them. `undefined` for any it cannot read.
 */
function amountsOf(typed: string, currency: string): number[] | undefined {
  const parts = typed
    .split('\n')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const amounts = parts.map((part) => parseAmount(part, currency));
  return amounts.every((amount): amount is number => amount !== undefined) ? amounts : undefined;
}

const months = (typed: string): number | null => {
  const value = Number(typed.trim());
  return typed.trim() === '' ? null : Number.isInteger(value) ? value : Number.NaN;
};

/** Adds or changes a voucher product, typed as people write money. */
export async function saveVoucherProductAction(
  slug: string,
  productId: string | null,
  currency: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const kind = text(form, 'kind') === 'session' ? 'session' : 'value';
  const price = kind === 'session' ? parseAmount(text(form, 'price'), currency) : null;
  const amounts = kind === 'value' ? amountsOf(text(form, 'amounts'), currency) : null;
  if (price === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { priceMinor: 'price_unreadable' } };
  }
  if (amounts === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { amounts: 'price_unreadable' } };
  }
  const fields = {
    name: text(form, 'name'),
    description: text(form, 'description'),
    priceMinor: price,
    rateBp: kind === 'session' ? Number(text(form, 'rateBp')) : null,
    amounts,
    validityMonths: months(text(form, 'validityMonths')),
    onSale: form.get('onSale') === 'on',
  };
  try {
    if (productId === null) {
      await getKernel().run(commands.voucherProduct.add, { ...fields, kind }, actor);
    } else {
      await getKernel().run(commands.voucherProduct.update, { ...fields, productId }, actor);
    }
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Removes a voucher product, or puts it back. */
export async function removeVoucherProductAction(
  slug: string,
  productId: string,
  removed: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.voucherProduct.remove, { productId, removed }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Adds a coupon: a percentage, or an amount typed as people write money. */
export async function addCouponAction(
  slug: string,
  currency: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const kind = text(form, 'kind') === 'amount' ? 'amount' : 'percent';
  const typed = text(form, 'value');
  const value =
    kind === 'amount'
      ? parseAmount(typed, currency)
      : Math.round(Number(typed.replace(',', '.').replace('%', '').trim()) * 100);
  if (value === undefined || !Number.isFinite(value)) {
    return { status: 'error', code: 'invalid_input', fields: { value: 'price_unreadable' } };
  }
  const uses = text(form, 'maxUses').trim();
  const until = text(form, 'validUntil').trim();
  try {
    await getKernel().run(
      commands.coupon.add,
      {
        code: text(form, 'code'),
        kind,
        value,
        maxUses: uses === '' ? null : Number(uses),
        validFrom: null,
        validUntil: until === '' ? null : until,
        productIds: null,
        active: true,
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Looks a voucher up by the code a client brings. */
export async function findVoucherAction(slug: string, code: string) {
  const { actor } = await requireMember(slug);
  try {
    const found = await getKernel().run(commands.voucher.find, { code }, actor);
    return found.status === 'done'
      ? { status: 'done' as const, voucher: found.output }
      : { status: 'error' as const, code: 'unexpected' };
  } catch (error) {
    return failure(error);
  }
}

/** Spends a voucher against an issued invoice. */
export async function redeemVoucherAction(
  slug: string,
  documentId: string,
  code: string,
): Promise<FormState & { amountMinor?: number }> {
  const { actor } = await requireMember(slug);
  try {
    const done = await getKernel().run(commands.voucher.redeem, { code, documentId }, actor);
    if (done.status !== 'done') return { status: 'error', code: 'unexpected' };
    refresh(slug);
    return { status: 'done', amountMinor: done.output.amountMinor };
  } catch (error) {
    return failure(error);
  }
}

/** Asks to give a buyer their money back for an unused voucher: a person approves it. */
export async function proposeVoucherRefundAction(
  slug: string,
  voucherId: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.voucher.refund, { voucherId }, actor));
  } catch (error) {
    return failure(error);
  }
}
