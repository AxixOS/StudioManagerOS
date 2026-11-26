/** What payments read of the invoicing ledger: the balance now, on the studio's clock. */
import { queries, type StudioTx } from '@studio/db';
import { CommandError } from '../../kernel/index.ts';
import { localDate } from '../../site/domain/document.ts';
import { paymentState, type PaymentState } from '../../invoicing/domain/ledger.ts';

export async function todayFor(tx: StudioTx, studioId: string, now: Date): Promise<string> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  return localDate(now, studio.timeZone);
}

/** What is owed on an issued invoice now: its total, less credit notes, less what was paid. */
export async function balanceOf(
  tx: StudioTx,
  studioId: string,
  invoice: { id: string; grossMinor: number; dueDate: string | null },
  now: Date,
): Promise<PaymentState> {
  return paymentState({
    grossMinor: invoice.grossMinor,
    creditedMinor: await queries.invoicing.creditedOn(tx, invoice.id),
    paidMinor: await queries.invoicing.paidOn(tx, invoice.id),
    dueDate: invoice.dueDate,
    today: await todayFor(tx, studioId, now),
  });
}

/** Whether the studio's own Stripe account can take a card now. */
export async function takesCards(tx: StudioTx): Promise<string | undefined> {
  const account = await queries.payments.findStripeAccount(tx);
  return account?.accountId !== null && account?.cardPayments === 'active'
    ? account.accountId
    : undefined;
}
