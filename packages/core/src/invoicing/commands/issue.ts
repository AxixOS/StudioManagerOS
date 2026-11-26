/**
 * Issuing (ADR 0008): a draft becomes a numbered document the studio cannot
 * change. It is a proposal a person approves (effect `issue`); the preview
 * refuses, field by field, while the § 11 checklist has gaps, and says the
 * number the document would get. Approved, one transaction takes the next
 * number of the series, writes the snapshot and asks a job for the PDF.
 *
 * A correction is a credit note: a draft made from the invoice's own lines,
 * which a person may lower, issued the same way, never more than is left.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { dueDateOf } from '../domain/ledger.ts';
import type { DocumentLine } from '../domain/totals.ts';
import { documentNumber } from '../domain/numbering.ts';
import { assemble, type Assembled } from './assemble.ts';
import { draftOf } from './drafts.ts';
import { settingsOf } from './settings.ts';

async function todayOf(ctx: CommandContext): Promise<string> {
  const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return localDate(ctx.now, studio.timeZone);
}

/** What a person approves is what is issued: a draft changed since it was shown is refused. */
function refuseIfChanged(document: { updatedAt: Date }, shown: string): void {
  if (document.updatedAt.toISOString() !== new Date(shown).toISOString()) {
    throw new CommandError('conflict', 'document_changed');
  }
}

function refuseIfIncomplete(assembled: Assembled): void {
  if (assembled.problems.length > 0 || assembled.snapshot === undefined) {
    throw new CommandError('invalid_input', 'document_incomplete', assembled.problems);
  }
}

/** What a credit note may still take off its invoice. */
async function creditLeft(tx: StudioTx, invoiceId: string): Promise<number> {
  const invoice = await queries.invoicing.findDocument(tx, invoiceId);
  if (invoice === undefined || invoice.kind !== 'invoice' || invoice.status !== 'issued') {
    throw new CommandError('not_found', 'invoice');
  }
  return invoice.grossMinor - (await queries.invoicing.creditedOn(tx, invoiceId));
}

async function refuseIfTooMuchCredit(tx: StudioTx, assembled: Assembled): Promise<void> {
  const { document, snapshot } = assembled;
  if (document.kind !== 'credit_note' || document.correctsId === null) return;
  if ((snapshot?.grossMinor ?? 0) > (await creditLeft(tx, document.correctsId))) {
    throw new CommandError('invalid_input', 'credit_too_high', [
      { path: 'lines', code: 'credit_too_high' },
    ]);
  }
}

/**
 * Issues a draft: the next number of its series, the snapshot, and the PDF
 * asked for. The one way any document is issued, by a person's approval or,
 * for the credit note of a refund, under the approval the refund was given.
 */
export async function issueDraft(
  ctx: CommandContext,
  draft: Awaited<ReturnType<typeof draftOf>>,
): Promise<string> {
  const issueDate = await todayOf(ctx);
  const year = Number(issueDate.slice(0, 4));
  const settings = settingsOf(await queries.invoicing.findInvoiceSettings(ctx.tx));
  const dueDate = draft.kind === 'invoice' ? dueDateOf(issueDate, settings.paymentTermsDays) : null;

  // Checked once more: the studio's profile or the client may have changed since.
  refuseIfIncomplete(await assemble(ctx.tx, draft));
  const sequence = await queries.invoicing.nextSequence(ctx.tx, ctx.studioId, draft.kind, year);
  const number = documentNumber(draft.kind, year, sequence);
  const assembled = await assemble(ctx.tx, draft, { number, issueDate, dueDate });
  refuseIfIncomplete(assembled);
  await refuseIfTooMuchCredit(ctx.tx, assembled);
  const snapshot = assembled.snapshot;
  if (snapshot === undefined) throw new CommandError('invalid_input', 'document_incomplete');

  const issued = await queries.invoicing.markIssued(ctx.tx, draft.id, {
    number,
    issuedAt: ctx.now,
    issuedBy: actorId(ctx.actor),
    issueDate,
    dueDate,
    snapshot,
    grossMinor: snapshot.grossMinor,
  });
  if (!issued) throw new CommandError('conflict', 'document_issued');
  ctx.entity('document', draft.id);
  await ctx.emit('document/issued', { studioId: ctx.studioId, documentId: draft.id });
  return number;
}

export const documentIssue = defineCommand({
  name: 'document.issue',
  summary:
    'Issue a draft invoice, quote or credit note: it gets the next number of its series and can never be changed again.',
  input: z.strictObject({
    documentId: z.uuid(),
    /** The draft as it was shown: a draft changed since is not issued (`document_changed`). */
    updatedAt: z.iso.datetime(),
  }),
  output: z.strictObject({ number: z.string() }),
  permission: 'invoicing:issue',
  effect: 'issue',
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  // A week to approve: an invoice is often checked once more before it goes out.
  proposalTtlSeconds: 7 * 24 * 3600,
  async preview(ctx, input) {
    const document = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (document === undefined || document.deletedAt !== null) {
      throw new CommandError('not_found', 'document');
    }
    if (document.status !== 'draft') throw new CommandError('conflict', 'document_issued');
    refuseIfChanged(document, input.updatedAt);
    const assembled = await assemble(ctx.tx, document);
    refuseIfIncomplete(assembled);
    await refuseIfTooMuchCredit(ctx.tx, assembled);
    const year = Number((await todayOf(ctx)).slice(0, 4));
    const last = await queries.invoicing.lastSequence(ctx.tx, document.kind, year);
    const { snapshot } = assembled;
    return {
      facts: [
        { key: 'kind', value: document.kind },
        // The number it will most likely get; the one it gets is taken when it is approved.
        { key: 'number', value: documentNumber(document.kind, year, last + 1) },
        { key: 'client', value: snapshot?.buyer.company ?? snapshot?.buyer.name ?? '' },
        { key: 'total', value: `${String(snapshot?.grossMinor ?? 0)} ${document.currency}` },
      ],
    };
  },
  async handler(ctx, input) {
    const draft = await draftOf(ctx.tx, input.documentId);
    refuseIfChanged(draft, input.updatedAt);
    return { number: await issueDraft(ctx, draft) };
  },
});

/**
 * A credit-note draft for an issued invoice: with the invoice's own lines, or
 * with the ones given (a refund's, shared over the rates). With lines given,
 * prices are stated with VAT and nothing is taken off the whole.
 */
export async function startCreditNote(
  ctx: CommandContext,
  invoiceId: string,
  given?: readonly DocumentLine[],
): Promise<Awaited<ReturnType<typeof queries.invoicing.insertDocument>>> {
  const invoice = await queries.invoicing.findDocument(ctx.tx, invoiceId);
  if (invoice === undefined || invoice.kind !== 'invoice' || invoice.status !== 'issued') {
    throw new CommandError('not_found', 'invoice');
  }
  if ((await creditLeft(ctx.tx, invoice.id)) <= 0) {
    throw new CommandError('conflict', 'invoice_fully_credited');
  }
  const lines = given ?? (await queries.invoicing.linesOf(ctx.tx, invoice.id));
  const draft = await queries.invoicing.insertDocument(ctx.tx, {
    studioId: ctx.studioId,
    kind: 'credit_note',
    appointmentId: invoice.appointmentId,
    correctsId: invoice.id,
    fromQuoteId: null,
    clientId: invoice.clientId,
    locale: invoice.locale,
    currency: invoice.currency,
    taxMode: invoice.taxMode,
    pricesIncludeTax: given === undefined ? invoice.pricesIncludeTax : true,
    discountMinor: given === undefined ? invoice.discountMinor : 0,
    showCompany: invoice.showCompany,
    serviceFrom: invoice.serviceFrom,
    serviceUntil: invoice.serviceUntil,
    validUntil: null,
    note: null,
    grossMinor: invoice.grossMinor,
    now: ctx.now,
  });
  await queries.invoicing.replaceLines(
    ctx.tx,
    ctx.studioId,
    draft.id,
    lines.map((line) => ({
      description: line.description,
      quantityMilli: line.quantityMilli,
      unitPriceMinor: line.unitPriceMinor,
      rateBp: line.rateBp,
      discountMinor: line.discountMinor,
    })),
  );
  ctx.entity('document', draft.id);
  return draft;
}

export const creditNoteCreate = defineCommand({
  name: 'credit-note.create',
  summary:
    'Start a credit note for an issued invoice, with the invoice’s lines: lower them to correct part of it, or keep them to cancel it.',
  input: z.strictObject({ invoiceId: z.uuid() }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'invoicing:edit',
  effect: 'write',
  async handler(ctx, input) {
    const draft = await startCreditNote(ctx, input.invoiceId);
    return { id: draft.id };
  },
});
