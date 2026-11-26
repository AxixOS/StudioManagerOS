/**
 * Drafts of invoices and quotes (ADR 0008): made empty, from a booking, from
 * the price list or from a quote, then changed freely. A draft has no number
 * and binds nobody; issuing it is a proposal (`issue.ts`).
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { localTimeOf } from '../../site/domain/schedule.ts';
import { dueDateOf } from '../domain/ledger.ts';
import { standardRate, type TaxCountry } from '../domain/tax.ts';
import { computeTotals, TotalsError, type TaxMode } from '../domain/totals.ts';
import { settingsOf } from './settings.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(DAY, 'date_invalid');
/** How long a quote stands by default. */
const QUOTE_DAYS = 30;

export const lineInput = z.strictObject({
  description: z.string().trim().max(500, 'too_long'),
  quantityMilli: z.int().min(1, 'too_small').max(100_000_000, 'too_big'),
  unitPriceMinor: z.int().min(0, 'too_small').max(1_000_000_000, 'too_big'),
  rateBp: z.int().min(0).max(10_000),
  discountMinor: z.int().min(0, 'too_small').max(1_000_000_000, 'too_big'),
});

const draftFields = z.strictObject({
  clientId: z.uuid().nullable(),
  locale: z.enum(['de', 'en']),
  taxMode: z.enum(['standard', 'small_business', 'reverse_charge']),
  pricesIncludeTax: z.boolean(),
  discountMinor: z.int().min(0, 'too_small').max(1_000_000_000, 'too_big'),
  showCompany: z.boolean(),
  serviceFrom: day.nullable(),
  serviceUntil: day.nullable(),
  validUntil: day.nullable(),
  note: z
    .string()
    .trim()
    .max(2_000, 'too_long')
    .transform((value) => (value === '' ? null : value))
    .nullable(),
  lines: z.array(lineInput).max(100, 'too_many'),
});

/** What the lines add up to, for the list; 0 while they cannot be added up. */
function grossOf(fields: {
  lines: z.infer<typeof lineInput>[];
  discountMinor: number;
  pricesIncludeTax: boolean;
  taxMode: TaxMode;
}): number {
  try {
    return computeTotals(fields).grossMinor;
  } catch (error) {
    if (error instanceof TotalsError) return 0;
    throw error;
  }
}

async function studioOf(ctx: CommandContext) {
  const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return studio;
}

/** A draft of this studio, locked for the change. */
export async function draftOf(tx: StudioTx, documentId: string) {
  const document = await queries.invoicing.findDocument(tx, documentId, true);
  if (document === undefined || document.deletedAt !== null) {
    throw new CommandError('not_found', 'document');
  }
  if (document.status !== 'draft') throw new CommandError('conflict', 'document_issued');
  return document;
}

export const documentCreate = defineCommand({
  name: 'document.create',
  summary:
    'Start a draft invoice or quote: empty, for a booking, from services of the price list, or from a quote.',
  input: z.strictObject({
    kind: z.enum(['invoice', 'quote']),
    clientId: z.uuid().nullable(),
    appointmentId: z.uuid().optional(),
    serviceIds: z.array(z.uuid()).max(50).optional(),
    fromQuoteId: z.uuid().optional(),
  }),
  output: z.strictObject({ id: z.uuid() }),
  permission: 'invoicing:edit',
  effect: 'write',
  // The assistant may prepare a draft; a person starts it, and issuing is a proposal of its own (ADR 0056).
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  async preview(ctx, input) {
    const client =
      input.clientId === null
        ? undefined
        : await queries.clients.findClient(ctx.tx, input.clientId);
    if (input.clientId !== null && client === undefined) {
      throw new CommandError('not_found', 'client');
    }
    return {
      facts: [
        { key: 'kind', value: input.kind },
        {
          key: 'client',
          value: client === undefined ? '' : `${client.firstName} ${client.lastName}`.trim(),
        },
        { key: 'services', value: String(input.serviceIds?.length ?? 0) },
        { key: 'fromBooking', value: input.appointmentId === undefined ? '' : 'yes' },
      ],
    };
  },
  async handler(ctx, input) {
    const studio = await studioOf(ctx);
    const settings = settingsOf(await queries.invoicing.findInvoiceSettings(ctx.tx));
    const rate = standardRate(settings.country as TaxCountry);
    const today = localDate(ctx.now, studio.timeZone);
    const lines: z.infer<typeof lineInput>[] = [];
    let clientId = input.clientId;
    let serviceFrom: string | null = null;
    let taxMode: TaxMode = settings.taxMode;
    let pricesIncludeTax = settings.pricesIncludeTax;
    let discountMinor = 0;
    let note: string | null = null;

    if (input.appointmentId !== undefined) {
      const appointment = await queries.booking.findAppointment(ctx.tx, input.appointmentId);
      if (appointment === undefined) throw new CommandError('not_found', 'appointment');
      clientId ??= appointment.clientId;
      serviceFrom = localTimeOf(appointment.startsAt, studio.timeZone).slice(0, 10);
      const type =
        appointment.bookingTypeId === null
          ? undefined
          : await queries.booking.findBookingType(ctx.tx, appointment.bookingTypeId);
      lines.push({
        description: type?.name ?? appointment.title,
        quantityMilli: 1000,
        unitPriceMinor: type?.currency === studio.currency ? (type.amountMinor ?? 0) : 0,
        rateBp: rate,
        discountMinor: 0,
      });
    }
    for (const serviceId of input.serviceIds ?? []) {
      const service = await queries.offer.findService(ctx.tx, serviceId);
      if (service === undefined || service.deletedAt !== null) {
        throw new CommandError('not_found', 'service');
      }
      lines.push({
        description: service.name,
        quantityMilli: 1000,
        unitPriceMinor: service.currency === studio.currency ? (service.amountMinor ?? 0) : 0,
        rateBp: rate,
        discountMinor: 0,
      });
    }
    if (input.fromQuoteId !== undefined) {
      if (input.kind !== 'invoice') throw new CommandError('invalid_input', 'from_quote');
      const quote = await queries.invoicing.findDocument(ctx.tx, input.fromQuoteId);
      if (quote === undefined || quote.kind !== 'quote')
        throw new CommandError('not_found', 'quote');
      clientId ??= quote.clientId;
      taxMode = quote.taxMode;
      pricesIncludeTax = quote.pricesIncludeTax;
      discountMinor = quote.discountMinor;
      note = quote.note;
      for (const row of await queries.invoicing.linesOf(ctx.tx, quote.id)) {
        lines.push({
          description: row.description,
          quantityMilli: row.quantityMilli,
          unitPriceMinor: row.unitPriceMinor,
          rateBp: row.rateBp,
          discountMinor: row.discountMinor,
        });
      }
    }
    if (clientId !== null && (await queries.clients.findClient(ctx.tx, clientId)) === undefined) {
      throw new CommandError('not_found', 'client');
    }

    const document = await queries.invoicing.insertDocument(ctx.tx, {
      studioId: ctx.studioId,
      kind: input.kind,
      appointmentId: input.appointmentId ?? null,
      correctsId: null,
      fromQuoteId: input.fromQuoteId ?? null,
      clientId,
      locale: studio.defaultLocale === 'de' ? 'de' : 'en',
      currency: studio.currency,
      taxMode,
      pricesIncludeTax,
      discountMinor,
      showCompany: true,
      serviceFrom,
      serviceUntil: null,
      validUntil: input.kind === 'quote' ? dueDateOf(today, QUOTE_DAYS) : null,
      note,
      grossMinor: grossOf({ lines, discountMinor, pricesIncludeTax, taxMode }),
      now: ctx.now,
    });
    await queries.invoicing.replaceLines(ctx.tx, ctx.studioId, document.id, lines);
    ctx.entity('document', document.id);
    return { id: document.id };
  },
});

export const documentSave = defineCommand({
  name: 'document.save',
  summary:
    'Change a draft: its client, dates, tax, discount, note and lines. An issued document cannot change.',
  input: draftFields.extend({ documentId: z.uuid() }),
  output: z.strictObject({ saved: z.literal(true) }),
  permission: 'invoicing:edit',
  effect: 'write',
  async handler(ctx, input) {
    const document = await draftOf(ctx.tx, input.documentId);
    const settings = settingsOf(await queries.invoicing.findInvoiceSettings(ctx.tx));
    // A small business charges no VAT on anything; a standard one never claims to be small.
    if ((settings.taxMode === 'small_business') !== (input.taxMode === 'small_business')) {
      throw new CommandError('invalid_input', 'tax_mode', [
        { path: 'taxMode', code: 'tax_mode_not_yours' },
      ]);
    }
    if (
      input.clientId !== null &&
      (await queries.clients.findClient(ctx.tx, input.clientId)) === undefined
    ) {
      throw new CommandError('not_found', 'client');
    }
    const { documentId, lines, ...fields } = input;
    await queries.invoicing.updateDraft(
      ctx.tx,
      documentId,
      { ...fields, currency: document.currency, grossMinor: grossOf({ ...fields, lines }) },
      ctx.now,
    );
    await queries.invoicing.replaceLines(ctx.tx, ctx.studioId, documentId, lines);
    ctx.entity('document', documentId);
    return { saved: true as const };
  },
});

export const documentRemove = defineCommand({
  name: 'document.remove',
  summary:
    'Remove a draft, or put it back. An issued document is never removed: it is corrected by a credit note.',
  input: z.strictObject({ documentId: z.uuid(), removed: z.boolean() }),
  output: z.strictObject({ removed: z.boolean() }),
  permission: 'invoicing:edit',
  effect: 'write',
  async handler(ctx, input) {
    const document = await queries.invoicing.findDocument(ctx.tx, input.documentId, true);
    if (document === undefined) throw new CommandError('not_found', 'document');
    if (document.status !== 'draft') throw new CommandError('conflict', 'document_issued');
    await queries.invoicing.setDraftRemoved(
      ctx.tx,
      document.id,
      input.removed ? ctx.now : null,
      ctx.now,
    );
    ctx.entity('document', document.id);
    return { removed: input.removed };
  },
});
