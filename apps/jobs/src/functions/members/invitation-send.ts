import { commands, parseEvent, type EventName } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { renderInvitationEmail } from '@studio/email';
import type { Container } from '../../container.ts';

/** The two facts that mean "this invitation's email still has to go out". */
const TRIGGERS = [
  'member/invitation.created',
  'member/invitation.restored',
] as const satisfies readonly EventName[];

/**
 * A person approved an invitation. Email it.
 *
 * The job holds no business logic: it loads what the email needs through one
 * command, sends, and records the fact through another, both as `system:jobs`
 * inside the studio's context (ADR 0007, ADR 0020).
 */
export const invitationSend = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'member.invitation.send',
      name: 'Send an invitation',
      triggers: TRIGGERS.map((event) => ({ event })),
      retries: 3,
      // Once per invitation and fact. That an email goes out at most once is decided
      // below, by the invitation itself: it is only deliverable while it was never sent.
      idempotency: 'event.data.invitationId + "-" + event.name',
      concurrency: [
        // One studio's backlog cannot hold up another studio's email.
        { key: 'event.data.studioId', limit: 5 },
        // Two facts about one invitation are never worked on at the same moment. An
        // invitation that is withdrawn and put back within a second has two of them
        // under way at once. Side by side, both runs found the email unsent and both
        // sent it; one after the other, the second finds it sent and has nothing to do.
        { key: 'event.data.invitationId', limit: 1 },
      ],
    },
    async ({ event }) => {
      const received: string = event.name;
      const fact = TRIGGERS.find((name) => name === received) ?? TRIGGERS[0];
      const { studioId, invitationId } = parseEvent(fact, event.data);
      const jobs: SystemActor = { kind: 'system', door: 'system', source: 'jobs', studioId };

      const loaded = await c.kernel.run(commands.member.invitationEmail, { invitationId }, jobs);
      if (loaded.status !== 'done')
        throw new Error('Loading an invitation must not need approval.');
      const invitation = loaded.output;
      // Withdrawn, accepted, expired or already sent: there is nothing left to do.
      if (!invitation.deliverable) return { outcome: 'skipped' as const };

      const rendered = await renderInvitationEmail({
        locale: invitation.locale,
        url: `${c.env.APP_URL}/join/${studioId}/${invitationId}`,
        studioName: invitation.studioName,
        inviterName: invitation.inviterName,
        role: invitation.role,
        email: invitation.to,
        expiresAt: new Date(invitation.expiresAt),
        timeZone: invitation.timeZone,
      });
      await c.transport.send({
        template: 'invitation',
        studioId,
        to: invitation.to,
        from: c.sender,
        ...rendered,
        idempotencyKey: `invitation:${invitationId}`,
      });
      await c.kernel.run(commands.member.markInvitationSent, { invitationId }, jobs);
      return { outcome: 'sent' as const };
    },
  );
