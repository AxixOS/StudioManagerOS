import { queries, type Database } from '@studio/db';
import type { EmailMessage, EmailTransport } from '../message.ts';

/**
 * The sandbox: the message is stored instead of sent, and the app shows it.
 * No network call is made at all. A studio's message is written inside that
 * studio's context; a platform message (a sign-in link) with no studio.
 */
export function sandboxTransport(db: Database): EmailTransport {
  return {
    kind: 'sandbox',
    send(message: EmailMessage) {
      const row = {
        studioId: message.studioId,
        template: message.template,
        toAddress: message.to,
        fromAddress: message.from.address,
        subject: message.subject,
        html: message.html,
        // The sandbox keeps a file's name, never its bytes.
        text:
          message.attachments === undefined || message.attachments.length === 0
            ? message.text
            : `${message.text}\n\n[${message.attachments.map((file) => file.filename).join(', ')}]`,
      };
      return message.studioId === null
        ? db.withPlatform((tx) => queries.sandbox.insertSandboxMessage(tx, row))
        : db.withStudio(message.studioId, (tx) => queries.sandbox.insertSandboxMessage(tx, row));
    },
  };
}
