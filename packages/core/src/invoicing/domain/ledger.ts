/**
 * What is still owed on an invoice, and when to remind the client (ADR 0008).
 * The state is derived from the ledger, never stored: the total, less what
 * credit notes took off, less what was paid. Overdue is a separate flag, so a
 * part-payment is never hidden by it (the old system's `overdue` overwrote
 * `partially_paid`).
 *
 * Reminders keep the old system's stages (`lib/paymentReminders.ts`): three
 * days before the due date, on it, and seven and fourteen days after, then
 * silence. Each stage is sent once; after a pause only the latest stage that
 * is due goes out, never a backlog. A reminder states the balance, not the
 * total, and a quote is never reminded.
 *
 * Pure code.
 */

export const REMINDER_STAGES = [-3, 0, 7, 14] as const;

export type PaymentStatus = 'paid' | 'partially_paid' | 'unpaid' | 'credited';

export interface PaymentState {
  balanceMinor: number;
  status: PaymentStatus;
  overdue: boolean;
}

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to`, both `YYYY-MM-DD`: negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function paymentState(invoice: {
  grossMinor: number;
  creditedMinor: number;
  paidMinor: number;
  dueDate: string | null;
  /** On the studio's clock. */
  today: string;
}): PaymentState {
  const owed = Math.max(0, invoice.grossMinor - invoice.creditedMinor);
  const balanceMinor = Math.max(0, owed - invoice.paidMinor);
  const status: PaymentStatus =
    owed === 0 && invoice.grossMinor > 0
      ? 'credited'
      : balanceMinor === 0
        ? 'paid'
        : invoice.paidMinor > 0
          ? 'partially_paid'
          : 'unpaid';
  const overdue =
    balanceMinor > 0 && invoice.dueDate !== null && daysBetween(invoice.dueDate, invoice.today) > 0;
  return { balanceMinor, status, overdue };
}

/**
 * The stage to send today, or `null`: the latest stage whose day has come,
 * unless it was sent already or nothing is owed any more.
 */
export function reminderDue(invoice: {
  balanceMinor: number;
  dueDate: string;
  today: string;
  sentStages: readonly number[];
}): number | null {
  if (invoice.balanceMinor <= 0) return null;
  const late = daysBetween(invoice.dueDate, invoice.today);
  const reached = REMINDER_STAGES.filter((stage) => stage <= late);
  const latest = reached.at(-1);
  if (latest === undefined || invoice.sentStages.includes(latest)) return null;
  // A later stage already went out (the dates were read differently once): never step back.
  if (invoice.sentStages.some((stage) => stage > latest)) return null;
  return latest;
}

/** The due date of an invoice issued on `issueDate` with `termsDays` to pay. */
export function dueDateOf(issueDate: string, termsDays: number): string {
  return new Date(Date.parse(`${issueDate}T00:00:00Z`) + termsDays * DAY_MS)
    .toISOString()
    .slice(0, 10);
}
