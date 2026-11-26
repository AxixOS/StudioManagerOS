/**
 * A sequence's steps and when each one is due (ADR 0059). A step is due a
 * number of minutes, hours or days after the trigger, or before or after the
 * booked session. A step anchored to a session has no moment without one,
 * and a step whose moment is already past when the client is enrolled is not
 * sent late: it is skipped.
 *
 * Pure code.
 */
import { z } from 'zod';

export const SEQUENCE_TRIGGERS = ['booking-confirmed', 'enquiry-received'] as const;
export type SequenceTrigger = (typeof SEQUENCE_TRIGGERS)[number];

export const STEP_UNITS = ['minutes', 'hours', 'days'] as const;
export const STEP_ANCHORS = ['after-trigger', 'before-session', 'after-session'] as const;
export const MAX_STEPS = 20;

const MINUTE = 60_000;
const UNIT_MS = { minutes: MINUTE, hours: 60 * MINUTE, days: 24 * 60 * MINUTE } as const;

/** A step's key: eight letters and digits, made once by the command that adds it. */
export const stepKey = z.string().regex(/^[a-z0-9]{8}$/);

export const stepSchema = z.strictObject({
  key: stepKey,
  templateId: z.uuid(),
  amount: z.int().min(0).max(1000),
  unit: z.enum(STEP_UNITS),
  anchor: z.enum(STEP_ANCHORS),
});
export type SequenceStep = z.infer<typeof stepSchema>;

export const stepsSchema = z
  .array(stepSchema)
  .min(1)
  .max(MAX_STEPS)
  .superRefine((steps, ctx) => {
    const keys = new Set<string>();
    steps.forEach((step, index) => {
      if (keys.has(step.key)) {
        ctx.addIssue({ code: 'custom', path: [index, 'key'], message: 'step_key_twice' });
      }
      keys.add(step.key);
    });
  });

/** Steps anchored to a session belong to a trigger that has one: a booking. */
export const stepFitsTrigger = (step: SequenceStep, trigger: SequenceTrigger): boolean =>
  step.anchor === 'after-trigger' || trigger === 'booking-confirmed';

/** When a step is due, or `null` when it has no moment for this enrollment. */
export function dueAt(
  step: Pick<SequenceStep, 'amount' | 'unit' | 'anchor'>,
  moments: { triggeredAt: Date; sessionStartsAt: Date | null },
): Date | null {
  const offset = step.amount * UNIT_MS[step.unit];
  if (step.anchor === 'after-trigger') return new Date(moments.triggeredAt.getTime() + offset);
  if (moments.sessionStartsAt === null) return null;
  const sign = step.anchor === 'before-session' ? -1 : 1;
  return new Date(moments.sessionStartsAt.getTime() + sign * offset);
}

/**
 * The sends an enrollment plans: one per step with a moment that is not
 * already past, in the order they fall due.
 */
export function plannedSends(
  steps: readonly SequenceStep[],
  moments: { triggeredAt: Date; sessionStartsAt: Date | null },
  now: Date,
): { stepKey: string; templateId: string; dueAt: Date }[] {
  return steps
    .flatMap((step) => {
      const due = dueAt(step, moments);
      // A minute's grace: a step "0 minutes after" a booking is sent, not skipped.
      if (due === null || due.getTime() < now.getTime() - MINUTE) return [];
      return [{ stepKey: step.key, templateId: step.templateId, dueAt: due }];
    })
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}

/** Why a send was not delivered, as a code the screen translates. */
export const SEND_OUTCOMES = [
  'sent',
  'approval-withdrawn',
  'booking-cancelled',
  'not-a-client',
  'unsubscribed',
  'no-address',
  'missing-field',
  'template-gone',
] as const;
export type SendOutcome = (typeof SEND_OUTCOMES)[number];
