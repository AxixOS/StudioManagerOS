import { commands, parseEvent } from '@studio/core';
import { formatMoney } from '@studio/core/money';
import { codeHint, hashCode, voucherCodeFor } from '@studio/core/vouchers';
import { DOCUMENT_CSS, VoucherDocument, type VoucherFacts } from '@studio/documents';
import { renderVoucherEmail, type VoucherMail } from '@studio/email';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

/**
 * A paid voucher order (ADR 0052): the voucher is issued with a code made
 * from the order with the app's secret, so every retry makes the same code and
 * only its hash is kept. Its PDF is drawn by the one component and printed,
 * and sent: to the buyer at once, or, for a gift with a day, a note to the
 * buyer now and the voucher to its recipient that morning. Each email is sent
 * first and recorded after, under a key the transport sends once.
 */
type Deps = Pick<Container, 'kernel' | 'env' | 'transport' | 'sender' | 'printPdf'>;

type Letter = Awaited<ReturnType<typeof loadLetter>>;

async function loadLetter(c: Deps, studioId: string, orderId: string) {
  return runAsJobs(c.kernel.run(commands.voucher.letter, { orderId }, asJobs(studioId)));
}

/** Issues the voucher of the order, once, and gives back its code. */
export async function issue(c: Deps, studioId: string, orderId: string): Promise<string> {
  const code = voucherCodeFor(c.env.AUTH_SECRET, orderId);
  await runAsJobs(
    c.kernel.run(
      commands.voucher.issue,
      { orderId, codeHash: hashCode(code), codeHint: codeHint(code) },
      asJobs(studioId),
    ),
  );
  return code;
}

const value = (letter: Letter): string =>
  formatMoney(letter.valueMinor, letter.currency, letter.locale === 'de' ? 'de-AT' : 'en-GB', {
    cents: 'always',
  });

/** The voucher's whole page, as Chromium prints it: the one component and the one stylesheet. */
export function voucherHtml(facts: VoucherFacts): string {
  const body = renderToStaticMarkup(createElement(VoucherDocument, { voucher: facts }));
  return `<!doctype html><html lang="${facts.locale}"><head><meta charset="utf-8"><title>${facts.code}</title><style>${DOCUMENT_CSS} html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`;
}

async function send(
  c: Deps,
  studioId: string,
  letter: Letter,
  code: string,
  mail: VoucherMail,
): Promise<void> {
  const to = mail === 'gift' ? letter.recipient.email : letter.buyer.email;
  if (to === null) return;
  const rendered = await renderVoucherEmail({
    mail,
    locale: letter.locale,
    studioName: letter.studioName,
    productName: letter.productName,
    value: value(letter),
    code,
    buyerName: letter.buyer.name,
    recipientName: letter.recipient.name,
    message: letter.message,
    sendOn: letter.sendOn === null ? null : new Date(`${letter.sendOn}T00:00:00Z`),
  });
  const pdf =
    mail === 'gift-planned'
      ? undefined
      : await c.printPdf(
          voucherHtml({
            locale: letter.locale,
            studioName: letter.studioName,
            studioHost: letter.studioHost,
            kind: letter.kind,
            productName: letter.productName,
            value: value(letter),
            code,
            validUntil: letter.validUntil,
            recipientName: letter.recipient.name,
            message: letter.message,
          }),
        );
  await c.transport.send({
    template: `voucher-${mail}`,
    studioId,
    to,
    from: c.sender,
    ...rendered,
    ...(pdf === undefined
      ? {}
      : {
          attachments: [
            {
              filename: `${letter.locale === 'de' ? 'Gutschein' : 'Voucher'}-${codeHint(code)}.pdf`,
              contentType: 'application/pdf',
              content: pdf,
            },
          ],
        }),
    idempotencyKey: `voucher:${letter.voucherId}:${mail}`,
  });
  await runAsJobs(
    c.kernel.run(
      commands.voucher.markSent,
      { voucherId: letter.voucherId, to: mail === 'gift' ? 'recipient' : 'buyer' },
      asJobs(studioId),
    ),
  );
}

/** The first email: the voucher to the buyer, or, for a gift, the note that it will follow. */
export async function sendToBuyer(c: Deps, studioId: string, orderId: string): Promise<string> {
  const code = await issue(c, studioId, orderId);
  const letter = await loadLetter(c, studioId, orderId);
  if (letter.voided || letter.sentAt !== null) return 'skipped';
  await send(c, studioId, letter, code, letter.sendOn === null ? 'buyer' : 'gift-planned');
  return letter.sendOn === null ? 'sent' : 'gift_planned';
}

/** The gift, on its day: unless it was given back meanwhile. */
export async function sendGift(c: Deps, studioId: string, orderId: string): Promise<string> {
  const code = voucherCodeFor(c.env.AUTH_SECRET, orderId);
  const letter = await loadLetter(c, studioId, orderId);
  if (letter.voided || letter.giftSentAt !== null || letter.recipient.email === null) {
    return 'skipped';
  }
  await send(c, studioId, letter, code, 'gift');
  return 'sent';
}

export const voucherSend = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'voucher.send',
      name: 'Issue a paid voucher and send it',
      triggers: [{ event: 'voucher/order.paid' }],
      retries: 3,
      idempotency: 'event.data.orderId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const { studioId, orderId } = parseEvent('voucher/order.paid', event.data);
      const first = await step.run('issue it and write to the buyer', () =>
        sendToBuyer(c, studioId, orderId),
      );
      if (first !== 'gift_planned') return { buyer: first };
      const letter = await step.run('read the day of the gift', () =>
        loadLetter(c, studioId, orderId),
      );
      if (letter.sendOn !== null) {
        // Seven in the morning, Central European time, on the chosen day.
        await step.sleepUntil('wait for the day', new Date(`${letter.sendOn}T06:00:00Z`));
      }
      const gift = await step.run('send the gift', () => sendGift(c, studioId, orderId));
      return { buyer: first, gift };
    },
  );
