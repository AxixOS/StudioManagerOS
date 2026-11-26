/**
 * The reports and the accounting export (ADR 0060). The rows are loaded here,
 * every moment written as a day on the studio's clock, and handed to the one
 * definition of each figure.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { bmdPostings, documentsCsv, type ExportDocument } from '../domain/accounting.ts';
import {
  bookings,
  bySource,
  conversion,
  enquiries,
  invoicedNet,
  open,
  openOn,
  received,
  topClients,
  type MoneyRows,
  type Period,
} from '../domain/metrics.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const periodFields = { from: z.string().regex(DAY), to: z.string().regex(DAY) };
const forwards = (period: Period) => period.from <= period.to;
const backwards = { message: 'period_backwards', path: ['to'] };
const periodSchema = z.strictObject(periodFields).refine(forwards, backwards);
const exportSchema = z
  .strictObject({ ...periodFields, format: z.enum(['csv', 'bmd']) })
  .refine(forwards, backwards);

const dayOn = (moment: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(moment);

type Snapshot = {
  netMinor?: number;
  taxMinor?: number;
  rates?: { rateBp: number; netMinor: number; taxMinor: number }[];
  buyer?: { name?: string; company?: string | null };
};

/** Everything the figures are computed from, in the studio's currency and on its clock. */
async function loadRows(tx: StudioTx, studioId: string) {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  const zone = studio.timeZone;
  const documents = await queries.reports.issuedDocuments(tx);
  const invoices = documents.filter((row) => row.kind === 'invoice' && row.issueDate !== null);
  const credits = documents.filter((row) => row.kind === 'credit_note' && row.issueDate !== null);
  const netOf = (row: (typeof documents)[number]) =>
    (row.snapshot as Snapshot | null)?.netMinor ?? 0;
  const money: MoneyRows = {
    currency: studio.currency,
    invoices: invoices.map((row) => ({
      id: row.id,
      clientId: row.clientId,
      issueDate: row.issueDate ?? '',
      currency: row.currency,
      netMinor: netOf(row),
      grossMinor: row.grossMinor,
    })),
    creditNotes: credits.map((row) => ({
      id: row.id,
      clientId: row.clientId,
      invoiceId: row.correctsId,
      issueDate: row.issueDate ?? '',
      currency: row.currency,
      netMinor: netOf(row),
      grossMinor: row.grossMinor,
    })),
    payments: (await queries.reports.allPayments(tx)).map((row) => ({
      invoiceId: row.documentId,
      clientId: row.clientId,
      receivedOn: row.receivedOn,
      currency: row.currency,
      amountMinor: row.amountMinor,
      reversed: row.reversedAt !== null,
    })),
    refunds: (await queries.reports.succeededRefunds(tx)).flatMap((row) =>
      row.settledAt === null
        ? []
        : [
            {
              invoiceId: row.documentId,
              clientId: row.clientId,
              succeededOn: dayOn(row.settledAt, zone),
              currency: row.currency,
              amountMinor: row.amountMinor,
            },
          ],
    ),
  };
  const leads = (await queries.reports.allEnquiries(tx)).map((row) => ({
    receivedOn: dayOn(row.createdAt, zone),
    sourceId: row.sourceId,
    converted: row.status === 'converted',
  }));
  const appointments = (await queries.reports.allAppointments(tx)).map((row) => ({
    startsOn: dayOn(row.startsAt, zone),
    cancelled: row.status === 'cancelled',
  }));
  return { studio, documents, money, leads, appointments };
}

export const reportOverview = defineCommand({
  name: 'report.overview',
  summary:
    'Read the studio’s figures for a period: invoiced, received, open, enquiries, conversion, bookings, sources and top clients.',
  input: periodSchema,
  output: z.strictObject({
    currency: z.string(),
    invoicedMinor: z.int(),
    receivedMinor: z.int(),
    openMinor: z.int(),
    enquiries: z.int(),
    /** Basis points; `null` when no enquiry came in the period. */
    conversionBp: z.int().nullable(),
    bookings: z.int(),
    sources: z.array(
      z.strictObject({
        name: z.string().nullable(),
        enquiries: z.int(),
        converted: z.int(),
        conversionBp: z.int(),
      }),
    ),
    topClients: z.array(
      z.strictObject({ id: z.uuid(), name: z.string(), paidMinor: z.int(), invoices: z.int() }),
    ),
  }),
  permission: 'reports:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, period: Period) {
    const { studio, money, leads, appointments } = await loadRows(ctx.tx, ctx.studioId);
    const sourceNames = new Map(
      (await queries.offer.listLeadSources(ctx.tx)).map((source) => [source.id, source.name]),
    );
    const top = topClients(money);
    const names = new Map<string, string>();
    for (const row of top) {
      const client = await queries.clients.findClient(ctx.tx, row.clientId);
      names.set(row.clientId, `${client?.firstName ?? ''} ${client?.lastName ?? ''}`.trim());
    }
    return {
      currency: studio.currency,
      invoicedMinor: invoicedNet(money, period),
      receivedMinor: received(money, period),
      openMinor: open(money, period),
      enquiries: enquiries(leads, period),
      conversionBp: conversion(leads, period),
      bookings: bookings(appointments, period),
      sources: bySource(leads, period).map((row) => ({
        name: row.sourceId === null ? null : (sourceNames.get(row.sourceId) ?? null),
        enquiries: row.enquiries,
        converted: row.converted,
        conversionBp: row.conversion,
      })),
      topClients: top.map((row) => ({
        id: row.clientId,
        name: names.get(row.clientId) ?? '',
        paidMinor: row.paidMinor,
        invoices: row.invoices,
      })),
    };
  },
});

export const accountingExport = defineCommand({
  name: 'accounting.export',
  summary:
    'Write the invoices and credit notes of a period for the accountant: a plain CSV, or BMD postings.',
  input: exportSchema,
  output: z.strictObject({ filename: z.string(), contentType: z.string(), body: z.string() }),
  permission: 'reports:export',
  effect: 'read',
  category: 'data-export',
  async handler(ctx, input) {
    const { documents, money } = await loadRows(ctx.tx, ctx.studioId);
    const inPeriod = documents
      .filter(
        (row) => row.issueDate !== null && row.issueDate >= input.from && row.issueDate <= input.to,
      )
      .sort(
        (a, b) =>
          (a.issueDate ?? '').localeCompare(b.issueDate ?? '') ||
          (a.number ?? '').localeCompare(b.number ?? ''),
      );
    const exported: ExportDocument[] = inPeriod.map((row) => {
      const snapshot = (row.snapshot ?? {}) as Snapshot;
      const invoice = money.invoices.find((each) => each.id === row.id);
      const paid = money.payments
        .filter((payment) => payment.invoiceId === row.id && !payment.reversed)
        .reduce((total, payment) => total + payment.amountMinor, 0);
      return {
        kind: row.kind === 'credit_note' ? 'credit_note' : 'invoice',
        number: row.number ?? '',
        issueDate: row.issueDate ?? '',
        currency: row.currency,
        client: snapshot.buyer?.name ?? '',
        company: snapshot.buyer?.company ?? null,
        netMinor: snapshot.netMinor ?? 0,
        taxMinor: snapshot.taxMinor ?? 0,
        grossMinor: row.grossMinor,
        rates: snapshot.rates ?? [],
        paidMinor: row.kind === 'invoice' ? paid : 0,
        openMinor: invoice === undefined ? 0 : openOn(money, invoice, input.to),
      };
    });
    const span = `${input.from}_${input.to}`;
    return input.format === 'bmd'
      ? {
          filename: `bmd-${span}.csv`,
          contentType: 'text/csv; charset=utf-8',
          body: bmdPostings(exported),
        }
      : {
          filename: `documents-${span}.csv`,
          contentType: 'text/csv; charset=utf-8',
          body: documentsCsv(exported),
        };
  },
});
