import { commands, parseEvent, type EventName } from '@studio/core';
import { reminderAt } from '@studio/core/booking';
import type { SystemActor } from '@studio/core/kernel';
import { siteOrigin } from '@studio/core/site';
import { renderBookingEmail, type BookingMail } from '@studio/email';
import type { Container } from '../../container.ts';

/**
 * The emails about a booking (ADR 0047). The jobs hold no business logic:
 * each loads what it writes through a command, as `system:jobs` inside the
 * studio's context, sends, and records the fact through another.
 */
type Letter = Awaited<ReturnType<typeof loadLetter>>;

const jobsIn = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

async function loadLetter(
  c: Container,
  studioId: string,
  appointmentId: string,
  mail: 'reminder' | 'cancelled' | 'moved',
) {
  const loaded = await c.kernel.run(
    commands.booking.letter,
    { appointmentId, mail },
    jobsIn(studioId),
  );
  if (loaded.status !== 'done') throw new Error('Loading a booking must not need approval.');
  return loaded.output;
}

/** Where the client manages the booking: on the studio's own site. */
const manageUrl = (c: Container, host: string | null, token: string): string | null =>
  host === null || token === '' ? null : `${siteOrigin(c.env.APP_URL, host)}/_booking/${token}`;

async function send(
  c: Container,
  studioId: string,
  mail: BookingMail,
  letter: Letter['letter'],
  to: string,
  url: string | null,
  key: string,
): Promise<void> {
  const rendered = await renderBookingEmail({
    mail,
    locale: letter.locale,
    studioName: letter.studioName,
    typeName: letter.typeName,
    startsAt: new Date(letter.startsAt),
    location: letter.location,
    clientName: letter.clientName,
    url,
    changeableUntil: new Date(letter.changeableUntil),
    // Written now: an email sent after the limit offers no change it cannot keep.
    sentAt: new Date(),
    timeZone: letter.timeZone,
  });
  await c.transport.send({
    template: `booking-${mail}`,
    studioId,
    to,
    from: c.sender,
    ...rendered,
    idempotencyKey: key,
  });
}

/** A visitor booked: the client gets a confirmation with the link, the owners a notice. */
export const bookingConfirm = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'booking.confirm',
      name: 'Confirm a booking',
      triggers: [{ event: 'booking/confirmed' }],
      retries: 3,
      idempotency: 'event.data.appointmentId',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const { studioId, appointmentId } = parseEvent('booking/confirmed', event.data);
      const loaded = await c.kernel.run(
        commands.booking.confirmationMail,
        { appointmentId },
        jobsIn(studioId),
      );
      if (loaded.status !== 'done') throw new Error('Confirming a booking must not need approval.');
      const { letter, token, deliverable } = loaded.output;
      if (!deliverable) return { outcome: 'skipped' as const };
      if (letter.clientEmail !== null) {
        await send(
          c,
          studioId,
          'confirmed',
          letter,
          letter.clientEmail,
          manageUrl(c, letter.studioHost, token),
          `booking:${appointmentId}:confirmed`,
        );
      }
      const calendar = `${c.env.APP_URL}/studio/${letter.studioSlug}/calendar`;
      for (const owner of letter.owners) {
        await send(
          c,
          studioId,
          'owner',
          letter,
          owner,
          calendar,
          `booking:${appointmentId}:owner:${owner}`,
        );
      }
      await c.kernel.run(
        commands.booking.markSent,
        { appointmentId, mail: 'confirmation' },
        jobsIn(studioId),
      );
      return { outcome: 'sent' as const };
    },
  );

const REMIND_ON = ['booking/confirmed', 'booking/moved'] as const satisfies readonly EventName[];

/**
 * The reminder the day before. The job sleeps until then, and checks again
 * when it wakes: a booking that was cancelled or moved since is not reminded
 * at the old time (a move starts a reminder of its own).
 */
export const bookingRemind = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'booking.remind',
      name: 'Remind a client of a booking',
      triggers: REMIND_ON.map((name) => ({ event: name })),
      retries: 3,
      // Each fact once: a booking moved twice is reminded for the time it has now.
      idempotency: 'event.data.appointmentId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event, step }) => {
      const received: string = event.name;
      const name = REMIND_ON.find((each) => each === received) ?? REMIND_ON[0];
      const { studioId, appointmentId } = parseEvent(name, event.data);
      const planned = await step.run('read the booking', () =>
        loadLetter(c, studioId, appointmentId, 'reminder'),
      );
      if (!planned.deliverable) return { outcome: 'skipped' as const };
      await step.sleepUntil(
        'wait for the day before',
        reminderAt(new Date(planned.letter.startsAt)),
      );
      const now = await step.run('read it again', () =>
        loadLetter(c, studioId, appointmentId, 'reminder'),
      );
      if (
        !now.deliverable ||
        now.letter.startsAt !== planned.letter.startsAt ||
        now.letter.clientEmail === null
      ) {
        return { outcome: 'skipped' as const };
      }
      const to = now.letter.clientEmail;
      await step.run('send the reminder', async () => {
        await send(
          c,
          studioId,
          'reminder',
          now.letter,
          to,
          null,
          `booking:${appointmentId}:reminder:${now.letter.startsAt}`,
        );
        await c.kernel.run(
          commands.booking.markSent,
          { appointmentId, mail: 'reminder' },
          jobsIn(studioId),
        );
      });
      return { outcome: 'sent' as const };
    },
  );

const CHANGES = ['booking/moved', 'booking/cancelled'] as const satisfies readonly EventName[];

/** A booking moved or was cancelled: the client hears of it. */
export const bookingChanged = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'booking.changed',
      name: 'Tell a client their booking changed',
      triggers: CHANGES.map((name) => ({ event: name })),
      retries: 3,
      idempotency: 'event.data.appointmentId + "-" + event.id',
      concurrency: [{ key: 'event.data.studioId', limit: 5 }],
    },
    async ({ event }) => {
      const received: string = event.name;
      const name = CHANGES.find((each) => each === received) ?? CHANGES[0];
      const { studioId, appointmentId } = parseEvent(name, event.data);
      const mail = name === 'booking/moved' ? 'moved' : 'cancelled';
      const { letter, deliverable } = await loadLetter(c, studioId, appointmentId, mail);
      if (!deliverable || letter.clientEmail === null) return { outcome: 'skipped' as const };
      await send(
        c,
        studioId,
        mail,
        letter,
        letter.clientEmail,
        null,
        `booking:${appointmentId}:${mail}:${letter.startsAt}`,
      );
      return { outcome: 'sent' as const };
    },
  );
