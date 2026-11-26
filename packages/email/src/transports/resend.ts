import { z } from 'zod';
import { EmailDeliveryError, type EmailMessage, type EmailTransport } from '../message.ts';

const ENDPOINT = 'https://api.resend.com/emails';
const sent = z.object({ id: z.string() });

/**
 * The production provider (ADR 0012), through its HTTP API. One request per
 * message, so the SDK is not needed yet; it earns its place when sending
 * domains and inbound mail arrive (Phase 17).
 *
 * Not yet exercised against the real service: that needs the account from plan
 * decision 5. Its request shape is covered by a unit test with a stand-in `fetch`.
 */
export function resendTransport(apiKey: string, send: typeof fetch): EmailTransport {
  return {
    kind: 'resend',
    async send(message: EmailMessage) {
      const response = await send(ENDPOINT, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          // The provider drops a second request with the same key, so a retried job cannot send twice.
          'idempotency-key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: `${message.from.name} <${message.from.address}>`,
          to: [message.to],
          ...(message.replyTo === undefined ? {} : { reply_to: message.replyTo }),
          ...(message.headers === undefined ? {} : { headers: message.headers }),
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.attachments === undefined
            ? {}
            : {
                attachments: message.attachments.map((file) => ({
                  filename: file.filename,
                  content: file.content.toString('base64'),
                })),
              }),
        }),
      });
      if (!response.ok) throw new EmailDeliveryError('resend', response.status);
      return { id: sent.parse(await response.json()).id };
    },
  };
}
