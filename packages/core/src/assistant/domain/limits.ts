/**
 * The assistant's limits (ADR 0056). Each is one number, so it can change
 * without anything else changing.
 */

/**
 * What the platform pays for one studio's assistant in a calendar month, at
 * list price, in millionths of a US dollar (plan decision 16: "Monthly
 * allowance"). The amount is ours until Matt names one: ten dollars is a few
 * hundred questions a month at today's prices. AI writing is paid from the
 * same allowance, one pot (plan decision 31, ADR 0061).
 */
export const ASSISTANT_MONTHLY_MICRO_USD = 10_000_000;

/** How many questions one person may ask in an hour. */
export const QUESTIONS_PER_HOUR = 30;

/**
 * How many questions one conversation takes. Nothing earlier in a conversation
 * is ever cut away, so the model keeps its reasoning; a long one ends instead.
 */
export const QUESTIONS_PER_CONVERSATION = 30;

/** How many times the model is called for one answer, commands in between. */
export const STEPS_PER_ANSWER = 8;

/** The longest result of a command the model is given; a longer one asks for a narrower question. */
export const RESULT_MAX_CHARS = 24_000;

/** The longest question a person may ask. */
export const QUESTION_MAX_CHARS = 4_000;

/** The first moment of the calendar month `now` is in, in UTC: when the allowance starts again. */
export const monthStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** The first moment of the next calendar month, in UTC: when a paused assistant answers again. */
export const nextMonthStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

/** The title of a conversation: its first question, on one line, cut short. */
export function titleOf(question: string): string {
  const line = question.replace(/\s+/g, ' ').trim();
  return line.length <= 80 ? line : `${line.slice(0, 79).trimEnd()}…`;
}

/** The edition of the system prompt a new conversation starts with; `packages/ai` keeps a prompt for each. */
export const ASSISTANT_PROMPT_VERSION = 1;
