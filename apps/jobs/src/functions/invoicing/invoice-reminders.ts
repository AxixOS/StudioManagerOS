import { commands } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { formatMoney } from '@studio/core/money';
import { ibanForPrint } from '@studio/core/invoicing';
import { renderReminderEmail } from '@studio/email';
import type { Container } from '../../container.ts';
import { emailLocale } from '../../container.ts';

/**
 * Payment reminders (ADR 0008), only where a studio switched them on: that
 * switch is a standing approval a person gave (ADR 0020), and each reminder
 * names it in the audit log. Once a day the sweep asks each such studio which
 * reminders are due, sends them, and records each one. Sending first and
 * recording after is safe: the transport sends a key once, so a retry after a
 * failed record does not write to the client twice.
 */
type Deps = Pick<Container, 'kernel' | 'db' | 'transport' | 'sender'>;

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

export async function remindStudio(c: Deps, studioId: string): Promise<number> {
  const listed = await c.kernel.run(commands.invoicing.remindersDue, {}, asJobs(studioId));
  if (listed.status !== 'done') throw new Error('Listing must not need approval.');
  const { approvalId, due } = listed.output;
  if (approvalId === null) return 0;
  let sent = 0;
  for (const reminder of due) {
    const { snapshot } = reminder;
    if (snapshot.buyer.email === null || snapshot.number === null || snapshot.dueDate === null) {
      continue;
    }
    const locale = emailLocale(snapshot.locale);
    const rendered = await renderReminderEmail({
      locale,
      studioName: snapshot.seller.name,
      clientName: snapshot.buyer.name,
      number: snapshot.number,
      balance: formatMoney(
        reminder.balanceMinor,
        snapshot.currency,
        locale === 'de' ? 'de-AT' : 'en-GB',
        // What is owed is written with its cents, as on the invoice.
        { cents: 'always' },
      ),
      dueDate: new Date(`${snapshot.dueDate}T00:00:00Z`),
      overdue: reminder.overdue,
      payment:
        snapshot.payment === null
          ? null
          : { ...snapshot.payment, iban: ibanForPrint(snapshot.payment.iban) },
    });
    await c.transport.send({
      template: 'invoice-reminder',
      studioId,
      to: snapshot.buyer.email,
      from: c.sender,
      ...rendered,
      idempotencyKey: `invoice:${reminder.documentId}:reminder:${String(reminder.stage)}`,
    });
    await c.kernel.run(
      commands.invoicing.markReminded,
      {
        documentId: reminder.documentId,
        stage: reminder.stage,
        balanceMinor: reminder.balanceMinor,
        approvalId,
      },
      asJobs(studioId),
    );
    sent += 1;
  }
  return sent;
}

/** Every studio that switched reminders on, each on its own. */
export async function sweepReminders(c: Deps): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const studioId of await c.db.invoiceReminderScopes()) {
    try {
      sent += await remindStudio(c, studioId);
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

/** Once a day, in the morning in Europe. */
export const invoiceReminders = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'invoice.reminders',
      name: 'Send the payment reminders that are due',
      triggers: [{ cron: '0 8 * * *' }],
      retries: 2,
      // Never two at once.
      concurrency: { limit: 1 },
    },
    async () => sweepReminders(c),
  );
