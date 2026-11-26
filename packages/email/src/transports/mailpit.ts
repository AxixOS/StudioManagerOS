import { z } from 'zod';
import { EmailDeliveryError, type EmailMessage, type EmailTransport } from '../message.ts';

const sent = z.object({ ID: z.string() });

/**
 * Mailpit catches every message on this machine and shows it at its web address.
 * It never relays anything, so a development or test run cannot reach an inbox.
 * The smoke suite reads the same API to assert that an email arrived.
 */
export function mailpitTransport(baseUrl: string, send: typeof fetch): EmailTransport {
  return {
    kind: 'mailpit',
    async send(message: EmailMessage) {
      const response = await send(`${baseUrl}/api/v1/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          From: { Email: message.from.address, Name: message.from.name },
          To: [{ Email: message.to }],
          ...(message.replyTo === undefined ? {} : { ReplyTo: [{ Email: message.replyTo }] }),
          Subject: message.subject,
          HTML: message.html,
          Text: message.text,
          ...(message.attachments === undefined
            ? {}
            : {
                Attachments: message.attachments.map((file) => ({
                  Filename: file.filename,
                  ContentType: file.contentType,
                  Content: file.content.toString('base64'),
                })),
              }),
          Headers: {
            ...message.headers,
            'X-Studio-Template': message.template,
            'X-Studio-Idempotency-Key': message.idempotencyKey,
          },
        }),
      });
      if (!response.ok) throw new EmailDeliveryError('mailpit', response.status);
      return { id: sent.parse(await response.json()).ID };
    },
  };
}
