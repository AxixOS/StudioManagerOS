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
  revalidatePath(`/studio/${slug}/invoices`, 'layout');
};

/** Asks the jobs app to read again from Stripe whether the account takes cards. */
export async function checkStripeAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.payments.check, {}, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Asks to switch receipts on: a person approves it, once. */
export async function proposeReceiptsAction(slug: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.payments.enableReceipts, {}, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Switches receipts off. */
export async function disableReceiptsAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.payments.disableReceipts, {}, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Asks to email an issued invoice to its client, with its link: a person approves it. */
export async function proposeSendAction(slug: string, documentId: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.document.send, { documentId }, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Asks to give money back for a card payment, typed as people write money: a person approves it. */
export async function proposeRefundAction(
  slug: string,
  paymentId: string,
  currency: string,
  form: FormData,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  const amountMinor = parseAmount(text(form, 'amount'), currency);
  if (amountMinor === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { amountMinor: 'price_unreadable' } };
  }
  try {
    return toProposalState(
      await getKernel().run(commands.payment.refund, { paymentId, amountMinor }, actor),
    );
  } catch (error) {
    return failure(error);
  }
}
