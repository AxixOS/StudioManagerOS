/**
 * Reading invoices, quotes and credit notes in the admin. A draft comes with
 * what it would read if issued now and what stops it; an issued document with
 * its snapshot, unchanged, and for an invoice what is still owed.
 */
import { PAYMENT_SOURCES, queries, REFUND_STATUSES } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { paymentState } from '../domain/ledger.ts';
import { snapshotSchema } from '../domain/snapshot.ts';
import { assemble } from './assemble.ts';
import { lineInput } from './drafts.ts';

const kindSchema = z.enum(['invoice', 'credit_note', 'quote']);
const stateSchema = z.strictObject({
  balanceMinor: z.int(),
  status: z.enum(['paid', 'partially_paid', 'unpaid', 'credited']),
  overdue: z.boolean(),
  paidMinor: z.int(),
  creditedMinor: z.int(),
});

async function todayOf(tx: Parameters<typeof queries.studios.currentStudio>[0], studioId: string) {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return { today: (now: Date) => localDate(now, studio.timeZone) };
}

export const documentView = defineCommand({
  name: 'document.view',
  summary:
    'Read one invoice, quote or credit note: its lines, what stops a draft being issued, and what is owed.',
  input: z.strictObject({ documentId: z.uuid() }),
  output: z.strictObject({
    id: z.uuid(),
    kind: kindSchema,
    status: z.enum(['draft', 'issued']),
    number: z.string().nullable(),
    updatedAt: z.iso.datetime(),
    removed: z.boolean(),
    clientId: z.uuid().nullable(),
    appointmentId: z.uuid().nullable(),
    corrects: z.strictObject({ id: z.uuid(), number: z.string().nullable() }).nullable(),
    fields: z.strictObject({
      locale: z.enum(['de', 'en']),
      currency: z.string(),
      taxMode: z.enum(['standard', 'small_business', 'reverse_charge']),
      pricesIncludeTax: z.boolean(),
      discountMinor: z.int(),
      showCompany: z.boolean(),
      serviceFrom: z.string().nullable(),
      serviceUntil: z.string().nullable(),
      validUntil: z.string().nullable(),
      note: z.string().nullable(),
    }),
    lines: z.array(lineInput),
    problems: z.array(z.strictObject({ path: z.string(), code: z.string() })),
    /** What it says: the stored snapshot once issued, the draft as it would read before. */
    snapshot: snapshotSchema.nullable(),
    payment: stateSchema.nullable(),
    payments: z.array(
      z.strictObject({
        id: z.uuid(),
        amountMinor: z.int(),
        method: z.string(),
        reference: z.string().nullable(),
        receivedOn: z.string(),
        reversed: z.boolean(),
        source: z.enum(PAYMENT_SOURCES),
        /** What is left of a card payment to give back; 0 for any other. */
        refundableMinor: z.int(),
      }),
    ),
    /** Money given back through Stripe, and what became of it (ADR 0051). */
    refunds: z.array(
      z.strictObject({
        id: z.uuid(),
        amountMinor: z.int(),
        status: z.enum(REFUND_STATUSES),
        failure: z.string().nullable(),
        creditNoteId: z.uuid().nullable(),
        createdAt: z.iso.datetime(),
      }),
    ),
    creditNotes: z.array(
      z.strictObject({
        id: z.uuid(),
        number: z.string().nullable(),
        status: z.enum(['draft', 'issued']),
        grossMinor: z.int(),
      }),
    ),
    /** Whether the archived PDF is there yet. */
    archived: z.boolean(),
    /** Where the archived PDF lies in the private bucket, for a signed download; admin only. */
    fileKey: z.string().nullable(),
  }),
  permission: 'invoicing:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, input) {
    const document = await queries.invoicing.findDocument(ctx.tx, input.documentId);
    if (document === undefined) throw new CommandError('not_found', 'document');
    const issued = document.status === 'issued';
    const assembled = issued ? undefined : await assemble(ctx.tx, document);
    const snapshot = issued
      ? snapshotSchema.parse(document.snapshot)
      : (assembled?.snapshot ?? null);
    const lines = await queries.invoicing.linesOf(ctx.tx, document.id);
    const file = issued ? await queries.invoicing.findDocumentFile(ctx.tx, document.id) : undefined;
    const corrected =
      document.correctsId === null
        ? undefined
        : await queries.invoicing.findDocument(ctx.tx, document.correctsId);

    let payment: z.infer<typeof stateSchema> | null = null;
    let payments: Awaited<ReturnType<typeof queries.invoicing.paymentsOf>> = [];
    let creditNotes: queries.invoicing.Document[] = [];
    let refunds: Awaited<ReturnType<typeof queries.payments.refundsOf>> = [];
    if (document.kind === 'invoice' && issued) {
      const clock = await todayOf(ctx.tx, ctx.studioId);
      // The state is added up from the very lists the screen shows. Each statement of a
      // transaction sees what was committed when it began, so sums read apart from the
      // lists could miss a credit note the list already holds.
      payments = await queries.invoicing.paymentsOf(ctx.tx, document.id);
      creditNotes = await queries.invoicing.creditNotesOf(ctx.tx, document.id);
      refunds = await queries.payments.refundsOf(ctx.tx, document.id);
      const sum = (amounts: number[]) => amounts.reduce((total, each) => total + each, 0);
      const creditedMinor = sum(
        creditNotes.filter((note) => note.status === 'issued').map((note) => note.grossMinor),
      );
      const paidMinor =
        sum(payments.filter((each) => each.reversedAt === null).map((each) => each.amountMinor)) -
        sum(refunds.filter((each) => each.status === 'succeeded').map((each) => each.amountMinor));
      payment = {
        ...paymentState({
          grossMinor: document.grossMinor,
          creditedMinor,
          paidMinor,
          dueDate: document.dueDate,
          today: clock.today(ctx.now),
        }),
        paidMinor,
        creditedMinor,
      };
    }

    return {
      id: document.id,
      kind: document.kind,
      status: document.status,
      number: document.number,
      updatedAt: document.updatedAt.toISOString(),
      removed: document.deletedAt !== null,
      clientId: document.clientId,
      appointmentId: document.appointmentId,
      corrects: corrected === undefined ? null : { id: corrected.id, number: corrected.number },
      fields: {
        locale: document.locale === 'de' ? ('de' as const) : ('en' as const),
        currency: document.currency,
        taxMode: document.taxMode,
        pricesIncludeTax: document.pricesIncludeTax,
        discountMinor: document.discountMinor,
        showCompany: document.showCompany,
        serviceFrom: document.serviceFrom,
        serviceUntil: document.serviceUntil,
        validUntil: document.validUntil,
        note: document.note,
      },
      lines: lines.map((line) => ({
        description: line.description,
        quantityMilli: line.quantityMilli,
        unitPriceMinor: line.unitPriceMinor,
        rateBp: line.rateBp,
        discountMinor: line.discountMinor,
      })),
      problems: assembled?.problems ?? [],
      snapshot,
      payment,
      payments: await Promise.all(
        payments.map(async (each) => ({
          id: each.id,
          amountMinor: each.amountMinor,
          method: each.method,
          reference: each.reference,
          receivedOn: each.receivedOn,
          reversed: each.reversedAt !== null,
          source: each.source,
          refundableMinor:
            each.source === 'stripe' && each.reversedAt === null
              ? each.amountMinor - (await queries.payments.refundedOf(ctx.tx, each.id))
              : 0,
        })),
      ),
      refunds: refunds.map((refund) => ({
        id: refund.id,
        amountMinor: refund.amountMinor,
        status: refund.status,
        failure: refund.failure,
        creditNoteId: refund.creditNoteId,
        createdAt: refund.createdAt.toISOString(),
      })),
      creditNotes: creditNotes.map((note) => ({
        id: note.id,
        number: note.number,
        status: note.status,
        grossMinor: note.grossMinor,
      })),
      archived: file !== undefined,
      fileKey: file?.storageKey ?? null,
    };
  },
});

export const documentList = defineCommand({
  name: 'document.list',
  summary:
    'List the studio’s invoices, quotes or credit notes, newest first, with what is owed on each invoice.',
  input: z.strictObject({ kind: kindSchema, removed: z.boolean().default(false) }),
  output: z.strictObject({
    documents: z.array(
      z.strictObject({
        id: z.uuid(),
        number: z.string().nullable(),
        status: z.enum(['draft', 'issued']),
        clientName: z.string().nullable(),
        grossMinor: z.int(),
        currency: z.string(),
        issueDate: z.string().nullable(),
        dueDate: z.string().nullable(),
        payment: stateSchema.nullable(),
      }),
    ),
  }),
  permission: 'invoicing:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, input) {
    const clock = await todayOf(ctx.tx, ctx.studioId);
    const today = clock.today(ctx.now);
    const rows = await queries.invoicing.documentRows(ctx.tx, input.kind, input.removed);
    return {
      documents: rows.map((row) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        clientName: row.clientName,
        grossMinor: row.grossMinor,
        currency: row.currency,
        issueDate: row.issueDate,
        dueDate: row.dueDate,
        payment:
          row.kind === 'invoice' && row.status === 'issued'
            ? {
                ...paymentState({
                  grossMinor: row.grossMinor,
                  creditedMinor: row.creditedMinor,
                  paidMinor: row.paidMinor,
                  dueDate: row.dueDate,
                  today,
                }),
                paidMinor: row.paidMinor,
                creditedMinor: row.creditedMinor,
              }
            : null,
      })),
    };
  },
});
