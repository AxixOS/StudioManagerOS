/**
 * How long a client has to answer a questionnaire, and when the one reminder
 * goes (ADR 0058). Pure code.
 */
const DAY = 86_400_000;

/** A sent questionnaire is open this long, then closes. */
export const ANSWER_DAYS = 14;
/** The one reminder goes this long before it closes, if nobody answered. */
export const REMIND_DAYS_BEFORE = 3;

export const answerUntil = (sentAt: Date): Date => new Date(sentAt.getTime() + ANSWER_DAYS * DAY);
/** Requests that close by this moment are due their reminder now. */
export const remindsBefore = (now: Date): Date =>
  new Date(now.getTime() + REMIND_DAYS_BEFORE * DAY);
