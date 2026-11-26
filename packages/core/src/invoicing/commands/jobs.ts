/**
 * What the jobs app asks about documents. It makes the PDF of an issued
 * document once and records where it lies and its SHA-256 (ADR 0010); and,
 * where a studio switched reminders on, it finds the invoices whose reminder
 * is due and records each one sent, naming the standing approval (ADR 0020).
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { dueDateOf, paymentState, reminderDue, REMINDER_STAGES } from '../domain/ledger.ts';
import { snapshotSchema } from '../domain/snapshot.ts';

/** Where the PDF of a document lies in the private bucket: made from ids, never from its number. */
export const documentFileKey = (studioId: string, documentId: string): string =>
  `documents/${studioId}/${documentId}.pdf`;

export const documentLetter = defineCommand({
  name: 'document.letter',
  summary: 'Load an issued document’s snapshot, to make its PDF.',
  input: z.strictObject({ documentId: z.uuid() }),
  output: z.strictObject({
    snapshot: snapshotSchema,
    storageKey: z.string(),
    archived: z.boolean(),
  }),
  permission: 'invoicing:archive',
  effect: 'read',
  async handler(ctx, input) {
    const document = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (document === undefined || document.status !== 'issued') {
      throw new CommandError('not_found', 'document');
    }
    return {
      snapshot: snapshotSchema.parse(document.snapshot),
      storageKey: documentFileKey(ctx.studioId, document.id),
      archived: (await queries.invoicing.findDocumentFile(ctx.tx, document.id)) !== undefined,
    };
  },
});

export const documentRecordFile = defineCommand({
  name: 'document.record-file',
  summary: 'Record the archived PDF of an issued document: where it lies and its SHA-256. Once.',
  input: z.strictObject({
    documentId: z.uuid(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    sizeBytes: z.int().min(1),
  }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'invoicing:archive',
  effect: 'write',
  async handler(ctx, input) {
    const document = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (document === undefined || document.status !== 'issued') {
      throw new CommandError('not_found', 'document');
    }
    const recorded = await queries.invoicing.recordDocumentFile(ctx.tx, {
      studioId: ctx.studioId,
      documentId: document.id,
      storageKey: documentFileKey(ctx.studioId, document.id),
      sha256: input.sha256,
      sizeBytes: input.sizeBytes,
      madeAt: ctx.now,
    });
    ctx.entity('document', document.id);
    return { recorded };
  },
});

export const invoicingRemindersDue = defineCommand({
  name: 'invoicing.reminders-due',
  summary: 'List the payment reminders due today in a studio that switched them on.',
  input: z.strictObject({}),
  output: z.strictObject({
    /** The standing approval reminders go out under; `null`: they are off, and nothing is listed. */
    approvalId: z.uuid().nullable(),
    due: z.array(
      z.strictObject({
        documentId: z.uuid(),
        stage: z.int(),
        balanceMinor: z.int(),
        overdue: z.boolean(),
        snapshot: snapshotSchema,
      }),
    ),
  }),
  permission: 'invoicing:remind',
  effect: 'read',
  async handler(ctx) {
    const settings = await queries.invoicing.findInvoiceSettings(ctx.tx);
    const approvalId = settings?.remindersApprovalId ?? null;
    if (approvalId === null) return { approvalId: null, due: [] };
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const today = localDate(ctx.now, studio.timeZone);
    // The first stage comes before the due date.
    const dueBy = dueDateOf(today, -Math.min(...REMINDER_STAGES));
    const due = [];
    for (const invoice of await queries.invoicing.issuedInvoicesDueBy(ctx.tx, dueBy)) {
      if (invoice.dueDate === null) continue;
      const state = paymentState({
        grossMinor: invoice.grossMinor,
        creditedMinor: await queries.invoicing.creditedOn(ctx.tx, invoice.id),
        paidMinor: await queries.invoicing.paidOn(ctx.tx, invoice.id),
        dueDate: invoice.dueDate,
        today,
      });
      const sent = (await queries.invoicing.remindersOf(ctx.tx, invoice.id)).map((r) => r.stage);
      const stage = reminderDue({
        balanceMinor: state.balanceMinor,
        dueDate: invoice.dueDate,
        today,
        sentStages: sent,
      });
      if (stage === null) continue;
      due.push({
        documentId: invoice.id,
        stage,
        balanceMinor: state.balanceMinor,
        overdue: state.overdue,
        snapshot: snapshotSchema.parse(invoice.snapshot),
      });
    }
    return { approvalId, due };
  },
});

export const invoicingMarkReminded = defineCommand({
  name: 'invoicing.mark-reminded',
  summary:
    'Record that a payment reminder went out, under the standing approval that allowed it. Once per stage.',
  input: z.strictObject({
    documentId: z.uuid(),
    stage: z.int(),
    balanceMinor: z.int(),
    approvalId: z.uuid(),
  }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'invoicing:remind',
  effect: 'write',
  async handler(ctx, input) {
    const settings = await queries.invoicing.findInvoiceSettings(ctx.tx);
    // Switched off, or switched on again under another approval, since the list was read.
    if (settings?.remindersApprovalId !== input.approvalId) {
      throw new CommandError('conflict', 'reminders_off');
    }
    const recorded = await queries.invoicing.recordReminder(ctx.tx, {
      studioId: ctx.studioId,
      documentId: input.documentId,
      stage: input.stage,
      balanceMinor: input.balanceMinor,
      sentAt: ctx.now,
    });
    ctx.entity('document', input.documentId);
    return { recorded };
  },
});
