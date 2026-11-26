'use server';

import { commands } from '@studio/core';
import { parseQuantity } from '@studio/core/invoicing';
import { parseAmount } from '@studio/core/money';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ProposalState } from '@/features/shell/proposal.ts';
import { failure, type FormState } from '@/server/forms.ts';
import { getKernel } from '@/server/kernel.ts';
import { toProposalState } from '@/server/proposals.ts';
import { requireMember } from '@/server/session.ts';

/** A line as the editor sends it: the words and numbers as they were typed. */
export interface TypedLine {
  description: string;
  quantity: string;
  unitPrice: string;
  rateBp: number;
  discount: string;
}

/** A draft as the editor sends it. */
export interface TypedDraft {
  clientId: string | null;
  locale: 'de' | 'en';
  taxMode: 'standard' | 'small_business' | 'reverse_charge';
  pricesIncludeTax: boolean;
  discount: string;
  showCompany: boolean;
  serviceFrom: string;
  serviceUntil: string;
  validUntil: string;
  note: string;
  lines: TypedLine[];
}

const refresh = (slug: string): void => {
  revalidatePath(`/studio/${slug}/invoices`, 'layout');
};

/** Starts a draft invoice or quote, empty or from a booking, and opens it. */
export async function createDocumentAction(
  slug: string,
  kind: 'invoice' | 'quote',
  from: { appointmentId?: string; fromQuoteId?: string } = {},
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  let id: string;
  try {
    const created = await getKernel().run(
      commands.document.create,
      { kind, clientId: null, ...from },
      actor,
    );
    if (created.status !== 'done') return { status: 'error', code: 'unexpected' };
    id = created.output.id;
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  redirect(`/studio/${slug}/invoices/${id}` as Route);
}

/** Saves a draft as typed. An amount or a quantity that cannot be read comes back as a field problem. */
export async function saveDocumentAction(
  slug: string,
  documentId: string,
  currency: string,
  typed: TypedDraft,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  const fields: Record<string, string> = {};
  const amount = (value: string, path: string): number => {
    if (value.trim() === '') return 0;
    const read = parseAmount(value, currency);
    if (read === undefined) fields[path] = 'price_unreadable';
    return read ?? 0;
  };
  const lines = typed.lines.map((line, index) => {
    const quantityMilli = parseQuantity(line.quantity);
    if (quantityMilli === undefined)
      fields[`lines.${String(index)}.quantity`] = 'quantity_unreadable';
    return {
      description: line.description,
      quantityMilli: quantityMilli ?? 1000,
      unitPriceMinor: amount(line.unitPrice, `lines.${String(index)}.unitPrice`),
      rateBp: line.rateBp,
      discountMinor: amount(line.discount, `lines.${String(index)}.discount`),
    };
  });
  const discountMinor = amount(typed.discount, 'discount');
  if (Object.keys(fields).length > 0) return { status: 'error', code: 'invalid_input', fields };
  const day = (value: string): string | null => (value === '' ? null : value);
  try {
    await getKernel().run(
      commands.document.save,
      {
        documentId,
        clientId: typed.clientId,
        locale: typed.locale,
        taxMode: typed.taxMode,
        pricesIncludeTax: typed.pricesIncludeTax,
        discountMinor,
        showCompany: typed.showCompany,
        serviceFrom: day(typed.serviceFrom),
        serviceUntil: day(typed.serviceUntil),
        validUntil: day(typed.validUntil),
        note: typed.note,
        lines,
      },
      actor,
    );
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Removes a draft, or puts it back. */
export async function removeDocumentAction(
  slug: string,
  documentId: string,
  removed: boolean,
): Promise<FormState> {
  const { actor } = await requireMember(slug);
  try {
    await getKernel().run(commands.document.remove, { documentId, removed }, actor);
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  return { status: 'done' };
}

/** Asks to issue a draft exactly as it was shown: a proposal comes back, or why there is none. */
export async function proposeIssueAction(
  slug: string,
  documentId: string,
  updatedAt: string,
): Promise<ProposalState> {
  const { actor } = await requireMember(slug);
  try {
    return toProposalState(
      await getKernel().run(commands.document.issue, { documentId, updatedAt }, actor),
    );
  } catch (error) {
    return failure(error);
  }
}

/** Starts a credit note for an issued invoice, and opens it. */
export async function createCreditNoteAction(slug: string, invoiceId: string): Promise<FormState> {
  const { actor } = await requireMember(slug);
  let id: string;
  try {
    const created = await getKernel().run(commands.creditNote.create, { invoiceId }, actor);
    if (created.status !== 'done') return { status: 'error', code: 'unexpected' };
    id = created.output.id;
  } catch (error) {
    return failure(error);
  }
  refresh(slug);
  redirect(`/studio/${slug}/invoices/${id}` as Route);
}
