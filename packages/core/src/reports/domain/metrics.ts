/**
 * Every figure the reports show, one definition each (ADR 0060). The old
 * system had three conversion rates and two revenues; here a figure has one
 * function, of plain rows, and a test computes it on its own.
 *
 * A period is whole days on the studio's clock, `from` to `to` inclusive, as
 * `YYYY-MM-DD`; the loader has written every moment as such a day already.
 * Amounts are minor units of the studio's currency; rows in another currency
 * are not counted.
 *
 * Pure code.
 */

export interface Period {
  from: string;
  to: string;
}

export interface MoneyDocument {
  id: string;
  clientId: string | null;
  issueDate: string;
  currency: string;
  netMinor: number;
  grossMinor: number;
}

export interface CreditNote extends MoneyDocument {
  /** The invoice it corrects, if it names one. */
  invoiceId: string | null;
}

export interface Payment {
  invoiceId: string | null;
  clientId: string | null;
  receivedOn: string;
  currency: string;
  amountMinor: number;
  /** Reversed payments count for nothing, whenever they were reversed. */
  reversed: boolean;
}

export interface Refund {
  invoiceId: string | null;
  clientId: string | null;
  succeededOn: string;
  currency: string;
  amountMinor: number;
}

export interface Enquiry {
  receivedOn: string;
  sourceId: string | null;
  converted: boolean;
}

export interface Booking {
  startsOn: string;
  cancelled: boolean;
}

export interface MoneyRows {
  currency: string;
  invoices: readonly MoneyDocument[];
  creditNotes: readonly CreditNote[];
  payments: readonly Payment[];
  refunds: readonly Refund[];
}

const within = (day: string, period: Period): boolean => day >= period.from && day <= period.to;
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** Invoiced (net): the net of invoices issued in the period, less the net of its credit notes. */
export function invoicedNet(rows: MoneyRows, period: Period): number {
  const ours = <T extends { currency: string; issueDate: string }>(list: readonly T[]) =>
    list.filter((row) => row.currency === rows.currency && within(row.issueDate, period));
  return (
    sum(ours(rows.invoices).map((row) => row.netMinor)) -
    sum(ours(rows.creditNotes).map((row) => row.netMinor))
  );
}

/** Received: payments received in the period and not reversed, less refunds that succeeded in it. */
export function received(rows: MoneyRows, period: Period): number {
  return (
    sum(
      rows.payments
        .filter(
          (row) =>
            row.currency === rows.currency && !row.reversed && within(row.receivedOn, period),
        )
        .map((row) => row.amountMinor),
    ) -
    sum(
      rows.refunds
        .filter((row) => row.currency === rows.currency && within(row.succeededOn, period))
        .map((row) => row.amountMinor),
    )
  );
}

/** What is still owed on one invoice at the end of a day: never less than nothing. */
export function openOn(rows: MoneyRows, invoice: MoneyDocument, day: string): number {
  const paid = sum(
    rows.payments
      .filter((row) => row.invoiceId === invoice.id && !row.reversed && row.receivedOn <= day)
      .map((row) => row.amountMinor),
  );
  const refunded = sum(
    rows.refunds
      .filter((row) => row.invoiceId === invoice.id && row.succeededOn <= day)
      .map((row) => row.amountMinor),
  );
  const credited = sum(
    rows.creditNotes
      .filter((row) => row.invoiceId === invoice.id && row.issueDate <= day)
      .map((row) => row.grossMinor),
  );
  return Math.max(0, invoice.grossMinor - (paid - refunded) - credited);
}

/** Open: what is still owed on every invoice issued by the end of the period. */
export function open(rows: MoneyRows, period: Period): number {
  return sum(
    rows.invoices
      .filter((row) => row.currency === rows.currency && row.issueDate <= period.to)
      .map((invoice) => openOn(rows, invoice, period.to)),
  );
}

/** Enquiries: those received in the period. */
export const enquiries = (rows: readonly Enquiry[], period: Period): number =>
  rows.filter((row) => within(row.receivedOn, period)).length;

/**
 * Conversion: of the enquiries received in the period, the share that became
 * a client, in basis points (2500 is 25 %). `null` when there were none.
 */
export function conversion(rows: readonly Enquiry[], period: Period): number | null {
  const inPeriod = rows.filter((row) => within(row.receivedOn, period));
  if (inPeriod.length === 0) return null;
  return Math.round((inPeriod.filter((row) => row.converted).length * 10_000) / inPeriod.length);
}

/** Bookings: appointments that start in the period and were not cancelled. */
export const bookings = (rows: readonly Booking[], period: Period): number =>
  rows.filter((row) => !row.cancelled && within(row.startsOn, period)).length;

/** By source: enquiries and their conversion per lead source (`null`: no source), most first. */
export function bySource(
  rows: readonly Enquiry[],
  period: Period,
): { sourceId: string | null; enquiries: number; converted: number; conversion: number }[] {
  const groups = new Map<string | null, Enquiry[]>();
  for (const row of rows.filter((each) => within(each.receivedOn, period))) {
    groups.set(row.sourceId, [...(groups.get(row.sourceId) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([sourceId, list]) => ({
      sourceId,
      enquiries: list.length,
      converted: list.filter((row) => row.converted).length,
      conversion: conversion(list, period) ?? 0,
    }))
    .sort(
      (a, b) => b.enquiries - a.enquiries || String(a.sourceId).localeCompare(String(b.sourceId)),
    );
}

/** Top clients: by what they paid (not reversed, less refunds), all time, the first `limit`. */
export function topClients(
  rows: MoneyRows,
  limit = 10,
): { clientId: string; paidMinor: number; invoices: number }[] {
  const paid = new Map<string, number>();
  for (const row of rows.payments) {
    if (row.clientId === null || row.reversed || row.currency !== rows.currency) continue;
    paid.set(row.clientId, (paid.get(row.clientId) ?? 0) + row.amountMinor);
  }
  for (const row of rows.refunds) {
    if (row.clientId === null || row.currency !== rows.currency) continue;
    paid.set(row.clientId, (paid.get(row.clientId) ?? 0) - row.amountMinor);
  }
  const invoiceCount = (clientId: string) =>
    rows.invoices.filter((row) => row.clientId === clientId && row.currency === rows.currency)
      .length;
  return [...paid.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([clientId, paidMinor]) => ({ clientId, paidMinor, invoices: invoiceCount(clientId) }))
    .sort((a, b) => b.paidMinor - a.paidMinor || a.clientId.localeCompare(b.clientId))
    .slice(0, limit);
}
