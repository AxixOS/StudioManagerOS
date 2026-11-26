/**
 * Non-negotiable 4: every job has retries and an idempotency key. This reads the
 * configuration of every function the app serves, so a function added later is
 * checked the day it is written.
 */
import { EVENT_NAMES } from '@studio/core';
import { Inngest } from 'inngest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { Container } from '../src/container.ts';
import { functionsOf } from '../src/functions/index.ts';

/** Enough of a container to define the functions. None of them runs here. */
const container = {
  inngest: new Inngest({ id: 'studio-jobs-test', isDev: true }),
  db: { health: () => Promise.resolve({ environment: 'test', migrationsApplied: 0 }) },
  // No signing key: the functions are served as on a developer's machine.
  env: {},
} as unknown as Container;

interface Trigger {
  event?: string;
  cron?: string;
}
interface Options {
  id: string;
  triggers?: Trigger[];
  retries?: number;
  idempotency?: string;
  concurrency?: unknown;
  onFailure?: unknown;
}

const functions = functionsOf(container).map((fn) => (fn as unknown as { opts: Options }).opts);

describe('job functions', () => {
  it('are the ones this phase needs', () => {
    expect(functions.map((fn) => fn.id).sort()).toEqual([
      'asset.erase',
      'asset.expire',
      'assistant.reply',
      'auth.magic-link.send',
      'automation.run',
      'booking.changed',
      'booking.confirm',
      'booking.remind',
      'calendar.connect',
      'calendar.sweep',
      'contract.execute',
      'document.archive',
      'document.send',
      'gallery.selection.notify',
      'gallery.sweep',
      'gallery.zip',
      'image.process',
      'invoice.reminders',
      'lead.notify',
      'mail.domain.check',
      'member.invitation.send',
      'migration.copy-photos',
      'migration.import',
      'migration.survey',
      'onboarding.run',
      'outbox.sweep',
      'page.publish-scheduled',
      'page.schedules-sweep',
      'paperwork.sweep',
      'payment.receipt',
      'payments.check',
      'payments.checkout',
      'payments.onboarding',
      'payments.reconcile',
      'payments.refund',
      'portal.link.send',
      'print.account',
      'print.event',
      'print.place',
      'print.price',
      'print.sweep',
      'sequence.deliver',
      'sequence.enroll',
      'sequence.sweep',
      'stripe.event',
      'studio.export.build',
      'voucher.send',
      'writing.write',
    ]);
  });

  it.each(functions)('$id declares its retries and a concurrency limit', (fn) => {
    expect(fn.retries, 'retries').toBeTypeOf('number');
    expect(fn.concurrency, 'concurrency').toBeDefined();
  });

  it.each(functions)(
    '$id is idempotent: by a key from its event, or because it is a sweep',
    (fn) => {
      const triggers = fn.triggers ?? [];
      expect(triggers.length).toBeGreaterThan(0);
      for (const trigger of triggers) {
        if (trigger.cron !== undefined) {
          // A schedule has no event to key on. What it does must be safe to repeat:
          // each of these only asks what is due, and marks or sends a thing once.
          expect([
            'asset.expire',
            'calendar.sweep',
            'gallery.sweep',
            'invoice.reminders',
            'outbox.sweep',
            'page.schedules-sweep',
            'paperwork.sweep',
            'payments.reconcile',
            'print.sweep',
            'sequence.sweep',
          ]).toContain(fn.id);
        } else {
          // An expression over the event's own data, e.g. `event.data.invitationId`.
          expect(fn.idempotency, 'idempotency key').toMatch(/^event\.data\.\w+/);
        }
      }
    },
  );

  it('never work on two facts about one invitation at the same moment', () => {
    // "Created" and "put back" can both be under way within a second. Each run asks whether
    // the email was sent, sends, and records it: two runs side by side would both send.
    const send = functions.find((fn) => fn.id === 'member.invitation.send');
    expect(send?.concurrency).toContainEqual({ key: 'event.data.invitationId', limit: 1 });
    expect(send?.triggers?.map((trigger) => trigger.event).sort()).toEqual([
      'member/invitation.created',
      'member/invitation.restored',
    ]);
  });

  it('listen only to events the command layer can emit', () => {
    const listened = functions
      .flatMap((fn) => fn.triggers ?? [])
      .flatMap((trigger) => (trigger.event === undefined ? [] : [trigger.event]));
    // Every event is heard, and nothing else; one fact may start more than one function
    // (a booking is confirmed, and its reminder starts to wait).
    expect([...new Set(listened)].sort()).toEqual([...EVENT_NAMES].sort());
  });
});

describe('the jobs app', () => {
  const app = createApp(container);

  it('answers its health check', async () => {
    const response = await app.request('/healthz');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('serves every function to the job system and nothing else to anyone', async () => {
    const served = await app.request('/api/inngest');
    expect(served.status).toBe(200);
    // A function that says what to do when every retry has failed is served as two:
    // itself, and that last step.
    const lastSteps = functions.filter((fn) => fn.onFailure !== undefined);
    expect(lastSteps.map((fn) => fn.id)).toEqual([
      'image.process',
      'onboarding.run',
      'assistant.reply',
      'studio.export.build',
      'writing.write',
      'migration.import',
    ]);
    expect(await served.json()).toMatchObject({
      function_count: functions.length + lastSteps.length,
    });
    expect((await app.request('/')).status).toBe(404);
    expect((await app.request('/api/inngest/extra')).status).toBe(404);
  });
});
