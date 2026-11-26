/**
 * What is said in a conversation with the assistant, as the screen and the
 * stand-in read it (ADR 0056), and the question as the model is given it.
 */
import { z } from 'zod';

/** What the assistant says by itself, as a code the screen translates. */
export const NOTICES = [
  // The studio's monthly allowance is used up; it answers again next month.
  'allowance_used',
  // The answer took more steps than one answer may.
  'too_many_steps',
  // The model declined to answer.
  'refused',
  // The answer was cut off at its length.
  'cut_off',
  // The answer could not be given; the question may be asked again.
  'failed',
] as const;
export type Notice = (typeof NOTICES)[number];

export const TOOL_OUTCOMES = ['done', 'proposed', 'refused', 'failed'] as const;

const textBlock = z.strictObject({ type: z.literal('text'), text: z.string().max(100_000) });
const toolUseBlock = z.strictObject({
  type: z.literal('tool_use'),
  id: z.string().min(1).max(200),
  command: z.string().min(1).max(100),
  input: z.unknown(),
});
const toolResultBlock = z.strictObject({
  type: z.literal('tool_result'),
  toolUseId: z.string().min(1).max(200),
  command: z.string().min(1).max(100),
  outcome: z.enum(TOOL_OUTCOMES),
  proposalId: z.uuid().nullable(),
  code: z.string().max(100).nullable(),
  content: z.string().max(100_000),
});

/** A block as it is written now: a notice names one of today's codes. */
export const blockSchema = z.discriminatedUnion('type', [
  textBlock,
  toolUseBlock,
  toolResultBlock,
  z.strictObject({ type: z.literal('notice'), code: z.enum(NOTICES) }),
]);

/** A block as it was kept: a notice may name a code an older edition wrote, so it is read as text. */
export const storedBlockSchema = z.discriminatedUnion('type', [
  textBlock,
  toolUseBlock,
  toolResultBlock,
  z.strictObject({ type: z.literal('notice'), code: z.string() }),
]);

/** Blocks as checked here: at least one. */
export const blocksSchema = z.array(blockSchema).min(1);

/**
 * A question as the model is given it: what changes from one question to the
 * next (the day, the studio's clock, the person's language) goes here, never
 * into the system prompt, so the conversation stays the same before it (ADR 0056).
 */
export function questionForModel(question: {
  text: string;
  now: Date;
  timeZone: string;
  locale: 'de' | 'en';
}): string {
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: question.timeZone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(question.now);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: question.timeZone }).format(
    question.now,
  );
  return [
    `<context>Today is ${day} (${date}) on the studio's clock, ${question.timeZone}. Answer in ${question.locale === 'de' ? 'German, addressing the person as "du"' : 'English'}.</context>`,
    '',
    question.text,
  ].join('\n');
}
