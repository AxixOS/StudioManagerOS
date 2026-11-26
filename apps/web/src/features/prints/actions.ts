'use server';

import { getEnv } from '@studio/config/env';
import { commands } from '@studio/core';
import { seal } from '@studio/core/booking';
import { parseAmount } from '@studio/core/money';
import { LAB_CURRENCY, LAB_KEY_SEAL } from '@studio/core/prints';
import { revalidatePath } from 'next/cache';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, text, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

const shop = (slug: string): string => `/studio/${slug}/prints`;

/**
 * Connects the studio's WHCC account (ADR 0055). The key is sealed here, the
 * moment it arrives, and only the jobs app can open it; it is never shown again.
 */
export async function connectLabAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const key = text(form, 'apiKey').trim();
  if (key.length < 8 || key.length > 500) {
    return { status: 'error', code: 'invalid_input', fields: { apiKey: 'key_missing' } };
  }
  try {
    await getKernel().run(
      commands.print.connect,
      { sealedKey: seal(getEnv().AUTH_SECRET, key, LAB_KEY_SEAL) },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(shop(slug));
  return { status: 'done' };
}

/** Sells a print of the lab's catalogue in one size, at a price typed in dollars. */
export async function addPrintAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const [productRef = '', sizeId = ''] = text(form, 'product').split('|');
  const priceMinor = parseAmount(text(form, 'price'), LAB_CURRENCY);
  if (priceMinor === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { priceMinor: 'price_unreadable' } };
  }
  try {
    await getKernel().run(
      commands.print.productAdd,
      { productRef, sizeId, name: text(form, 'name'), priceMinor },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(shop(slug));
  return { status: 'done' };
}

/** A print's name, price and sale; removing it, or putting it back. */
export async function updatePrintAction(
  slug: string,
  productId: string,
  change: { name: string; price: string; onSale: boolean; removed: boolean },
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const priceMinor = parseAmount(change.price, LAB_CURRENCY);
  if (priceMinor === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { priceMinor: 'price_unreadable' } };
  }
  try {
    await getKernel().run(
      commands.print.productUpdate,
      { productId, name: change.name, priceMinor, onSale: change.onSale, removed: change.removed },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(shop(slug));
  return { status: 'done' };
}

/** The print shop's terms: shipping in dollars, tax as a percentage, the label's return address. */
export async function savePrintTermsAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const shippingMinor = parseAmount(text(form, 'shipping') || '0', LAB_CURRENCY);
  const rate = Number(text(form, 'tax').replace(',', '.') || '0');
  if (shippingMinor === undefined) {
    return {
      status: 'error',
      code: 'invalid_input',
      fields: { shippingMinor: 'price_unreadable' },
    };
  }
  if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
    return { status: 'error', code: 'invalid_input', fields: { taxBp: 'rate_unreadable' } };
  }
  const street = text(form, 'addr1').trim();
  try {
    await getKernel().run(
      commands.print.settingsSave,
      {
        shippingMinor,
        taxBp: Math.round(rate * 100),
        returnAddress:
          street === ''
            ? null
            : {
                name: text(form, 'returnName'),
                addr1: street,
                addr2: text(form, 'addr2').trim() === '' ? null : text(form, 'addr2'),
                city: text(form, 'city'),
                state: text(form, 'state'),
                zip: text(form, 'zip'),
              },
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  revalidatePath(shop(slug));
  return { status: 'done' };
}

/** Asks to place again an order that failed: the same order and key, which a person approves. */
export async function proposeRetryAction(slug: string, orderId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.print.retryPlacing, { orderId }, actor));
  } catch (error) {
    return failure(error);
  }
}
