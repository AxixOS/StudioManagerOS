import { commands, parseEvent } from '@studio/core';
import { formatMoney } from '@studio/core/money';
import { hashShareToken, SHARE_PREFIX, shareTokenFor } from '@studio/core/payments';
import { siteOrigin } from '@studio/core/site';
import { renderInvoiceEmail, renderReceiptEmail } from '@studio/email';
import type { Container } from '../../container.ts';
import { emailLocale } from '../../container.ts';
import { asJobs, runAsJobs } from './account.ts';

/**
 * What goes to a client about money (ADR 0051), each sent first and recorded
 * after: the transport sends a key once, so a retry after a failed record
 * does not write twice. The link in an invoice's email is made here from the
 * share and its approval, so a retry makes the same link, and only its hash
 * is kept.
 */
type Deps = Pick<Container, 'kernel' | 'env' | 'transport' | 'sender'>;

const money = (minor: number, currency: string, locale: 'de' | 'en'): string =>
  formatMoney(minor, currency, locale === 'de' ? 'de-AT' : 'en-GB', { cents: 'always' });

export async function sendInvoice(c: Deps, studioId: string, documentId: string): Promise<string> {
  const actor = asJobs(studioId);
  const mail = await runAsJobs(c.kernel.run(commands.document.shareMail, { documentId }, actor));
  const { snapshot, shareId, approvalId } = mail;
  if (!mail.deliverable || snapshot === null || shareId === null || approvalId === null) {
    return 'skipped';
  }
  if (snapshot.buyer.email === null || snapshot.number === null || mail.studioHost === null) {
    return 'nowhere_to_send';
  }
  const token = shareTokenFor(c.env.AUTH_SECRET, shareId, approvalId);
  await runAsJobs(
    c.kernel.run(commands.document.shareLink, { shareId, tokenHash: hashShareToken(token) }, actor),
  );
  const locale = emailLocale(snapshot.locale);
  const rendered = await renderInvoiceEmail({
    locale,
    studioName: snapshot.seller.name,
    clientName: snapshot.buyer.name,
    number: snapshot.number,
    total: money(snapshot.grossMinor, snapshot.currency, locale),
    balance: money(mail.balanceMinor, snapshot.currency, locale),
    dueDate: snapshot.dueDate === null ? null : new Date(`${snapshot.dueDate}T00:00:00Z`),
    url: `${siteOrigin(c.env.APP_URL, mail.studioHost)}${SHARE_PREFIX}${token}`,
  });
  await c.transport.send({
    template: 'invoice-sent',
    studioId,
    to: snapshot.buyer.email,
    from: c.sender,
    ...rendered,
    idempotencyKey: `document:${documentId}:share:${shareId}:${approvalId}`,
  });
  await runAsJobs(c.kernel.run(commands.document.markShared, { shareId }, actor));
  return 'sent';
}

export async function sendReceipt(c: Deps, studioId: string, paymentId: string): Promise<string> {
  const actor = asJobs(studioId);
  const receipt = await runAsJobs(c.kernel.run(commands.payment.receipt, { paymentId }, actor));
  const { snapshot, approvalId } = receipt;
  // Receipts are off, it went out already, or it is not a payment by card.
  if (approvalId === null || snapshot === null) return 'skipped';
  if (snapshot.buyer.email === null || snapshot.number === null) return 'nowhere_to_send';
  const locale = emailLocale(snapshot.locale);
  const rendered = await renderReceiptEmail({
    locale,
    studioName: snapshot.seller.name,
    clientName: snapshot.buyer.name,
    number: snapshot.number,
    amount: money(receipt.amountMinor, snapshot.currency, locale),
    paidOn: new Date(`${receipt.receivedOn}T00:00:00Z`),
    balance:
      receipt.balanceMinor > 0 ? money(receipt.balanceMinor, snapshot.currency, locale) : null,
  });
  await c.transport.send({
    template: 'payment-receipt',
    studioId,
    to: snapshot.buyer.email,
    from: c.sender,
    ...rendered,
    idempotencyKey: `payment:${paymentId}:receipt`,
  });
  await runAsJobs(c.kernel.run(commands.payment.markReceipted, { paymentId, approvalId }, actor));
  return 'sent';
}

export const documentSend = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'document.send',
      name: 'Email an invoice to its client, with its link',
      triggers: [{ event: 'document/send.approved' }],
      retries: 3,
      // Each approved send once: sending again is a new approval and a new event.
      idempotency: 'event.data.documentId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const { studioId, documentId } = parseEvent('document/send.approved', event.data);
      return step.run('send the invoice', () => sendInvoice(c, studioId, documentId));
    },
  );

export const paymentReceipt = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'payment.receipt',
      name: 'Send the receipt for a payment by card',
      triggers: [{ event: 'payment/received' }],
      retries: 3,
      idempotency: 'event.data.paymentId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const { studioId, paymentId } = parseEvent('payment/received', event.data);
      return step.run('send the receipt', () => sendReceipt(c, studioId, paymentId));
    },
  );
