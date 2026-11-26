/**
 * Sign-in emails that a preview deployment captured instead of sending
 * (ADR 0007). A preview has no mailbox, so this is how a reviewer gets their
 * link. The web app shows it only when it runs as a preview, whose database is
 * guaranteed to hold seeded data only (ADR 0024).
 */
import { queries, type Database } from '@studio/db';

export interface SandboxEmail {
  id: string;
  to: string;
  subject: string;
  text: string;
  capturedAt: Date;
}

const toEmail = (message: queries.sandbox.SandboxMessage): SandboxEmail => ({
  id: message.id,
  to: message.toAddress,
  subject: message.subject,
  text: message.text,
  capturedAt: message.createdAt,
});

/** Platform emails only: with no studio set, row-level security hides every studio's messages. */
export async function listSandboxSignInEmails(db: Database): Promise<SandboxEmail[]> {
  const messages = await db.withPlatform((tx) => queries.sandbox.listSandboxMessages(tx, 20));
  return messages.map(toEmail);
}
