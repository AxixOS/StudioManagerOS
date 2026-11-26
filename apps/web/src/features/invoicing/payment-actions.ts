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

/** Records money received against an invoice, typed as people write money. */
export async function recordPaymentAction(
  slug: string,
  documentId: string,
  currency: string,
  form: FormData,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const amountMinor = parseAmount(text(form, 'amount'), currency);
  if (amountMinor === undefined) {
    return { status: 'error', code: 'invalid_input', fields: { amountMinor: 'price_unreadable' } };
  }
  try {
    await getKernel().run(
      commands.payment.record,
      {
        documentId,
        amountMinor,
        method: text(form, 'method'),
        reference: text(form, 'reference'),
        receivedOn: text(form, 'receivedOn'),
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Reverses a payment recorded by mistake. */
export async function reversePaymentAction(slug: string, paymentId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.payment.reverse, { paymentId }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Changes how the studio invoices. */
export async function saveInvoiceSettingsAction(slug: string, form: FormData): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const terms = Number(text(form, 'paymentTermsDays').trim());
  try {
    await getKernel().run(
      commands.invoicing.setSettings,
      {
        country: text(form, 'country') as 'AT',
        taxMode: text(form, 'taxMode') === 'small_business' ? 'small_business' : 'standard',
        pricesIncludeTax: form.get('pricesIncludeTax') === 'on',
        paymentTermsDays: Number.isInteger(terms) ? terms : Number.NaN,
        accountHolder: text(form, 'accountHolder'),
        iban: text(form, 'iban'),
        bic: text(form, 'bic'),
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Asks to switch payment reminders on: a person approves it, once. */
export async function proposeRemindersAction(slug: string): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(await getKernel().run(commands.invoicing.enableReminders, {}, actor));
  } catch (error) {
    return failure(error);
  }
}

/** Switches payment reminders off. */
export async function disableRemindersAction(slug: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.invoicing.disableReminders, {}, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}
