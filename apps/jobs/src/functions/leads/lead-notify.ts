import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { renderLeadEmail } from '@studio/email';
import type { Container } from '../../container.ts';

/**
 * A visitor's form became an enquiry. Tell the studio's owners (ADR 0045).
 *
 * The job holds no business logic: it loads what the email needs through one
 * command, as `system:jobs` inside the studio's context, and sends one email
 * to each owner. Each email has its own key, so a retry after a partial send
 * sends only what is missing.
 */
export const leadNotify = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'lead.notify',
      name: 'Tell the studio about an enquiry',
      triggers: [{ event: 'lead/received' }],
      retries: 3,
      idempotency: 'event.data.leadId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const { studioId, leadId } = parseEvent('lead/received', event.data);
      const jobs: SystemActor = { kind: 'system', door: 'system', source: 'jobs', studioId };
      const loaded = await c.kernel.run(commands.lead.notification, { leadId }, jobs);
      if (loaded.status !== 'done') throw new Error('Loading an enquiry must not need approval.');
      const notice = loaded.output;
      // Marked as spam or put away before the job ran: nobody needs to hear of it.
      if (!notice.deliverable) return { outcome: 'skipped' as const };

      const rendered = await renderLeadEmail({
        locale: notice.locale,
        url: `${c.env.APP_URL}/studio/${notice.studioSlug}/leads/${leadId}`,
        studioName: notice.studioName,
        name: notice.name,
        form: notice.form,
        pagePath: notice.pagePath,
        receivedAt: new Date(notice.receivedAt),
        timeZone: notice.timeZone,
      });
      for (const to of notice.to) {
        await c.transport.send({
          template: 'lead',
          studioId,
          to,
          from: c.sender,
          ...rendered,
          idempotencyKey: `lead:${leadId}:${to}`,
        });
      }
      return { outcome: 'sent' as const, recipients: notice.to.length };
    },
  );
