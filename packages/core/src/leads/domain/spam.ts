/**
 * Whether a form a visitor handed in becomes an enquiry (ADR 0045). The rules
 * are the old system's (`TN:server/lib/leadSpam.ts`, from `NA:c978dde8`), and
 * so is the reasoning behind them:
 *
 * A dropped enquiry is a lost booking. So only what a person cannot do drops a
 * form: a field nobody sees, a form sent faster than anybody types, what the
 * studio itself blocked, a burst from one sender. Everything softer only marks
 * the enquiry as suspect. It is kept and can be taken back with one click.
 *
 * There is no test of what a name looks like, on purpose: every such rule
 * measured on the old system flagged real Central and Eastern European
 * surnames, and the studio's clients have them.
 *
 * Pure: the command reads the counts and the block list and hands them in.
 */

/** Faster than this, nobody filled in the form. */
export const MIN_FILL_MS = 2_500;
/** The same address again within this time is the same enquiry. */
export const REPEAT_WINDOW_MS = 10 * 60 * 1_000;
/** Forms one sender may hand in to a studio within an hour. */
export const SENDS_PER_HOUR = 10;

export type DropReason =
  | 'hidden-field-filled'
  | 'no-stamp'
  | 'too-fast'
  | 'too-many'
  | 'blocked-address'
  | 'blocked-domain'
  | 'blocked-word'
  | 'repeat';

export type SuspectReason = 'false-austrian-number' | 'link-in-message';

export type Verdict =
  | { action: 'drop'; reason: DropReason }
  | { action: 'keep'; suspect: boolean; reasons: SuspectReason[] };

export interface Submission {
  name: string;
  email: string;
  phone: string | null;
  message: string | null;
}

export interface Signals {
  /** What was in the field a person never sees. */
  hiddenField: string;
  /** Milliseconds between drawing the form and handing it in; `null` when the form carried no valid stamp. */
  filledInMs: number | null;
  /** Forms this sender handed in to the studio in the last hour, before this one. */
  sendsInLastHour: number;
  /** Whether this address handed in a form in the last ten minutes. */
  sentRecently: boolean;
  blocks: readonly { kind: 'email' | 'domain' | 'word'; value: string }[];
}

/**
 * A number that claims Austria and cannot be Austrian: after +43 or 0043 an
 * Austrian number starts with 1 to 7 and has 6 to 12 digits. Only the claim is
 * judged: a foreign number is left alone, because clients travel.
 *
 * The old system's own example of spam, +43 4265758306, passes this rule: it
 * starts with a digit Austria uses. The rule is kept as it was, loose on
 * purpose, because it only marks an enquiry together with a link.
 */
export function claimsAustriaFalsely(phone: string | null): boolean {
  const digits = (phone ?? '').trim().replace(/[\s\-()/.]/g, '');
  const claim = /^(?:\+43|0043)(\d+)/.exec(digits);
  if (claim === null) return false;
  const rest = claim[1] ?? '';
  return !/^[1-7]/.test(rest) || rest.length < 6 || rest.length > 12;
}

const LINK = /(https?:\/\/|www\.|\[url=|<a\s+href)/i;

/** The first entry of the studio's block list the form meets, if any. */
export function blockedBy(
  submission: Submission,
  blocks: Signals['blocks'],
): Extract<DropReason, `blocked-${string}`> | undefined {
  const email = submission.email.trim().toLowerCase();
  const domain = email.includes('@') ? (email.split('@').pop() ?? '') : '';
  const words = `${submission.name} ${submission.message ?? ''}`.toLowerCase();
  for (const block of blocks) {
    const value = block.value.trim().toLowerCase();
    if (value === '') continue;
    if (block.kind === 'email' && email === value) return 'blocked-address';
    if (block.kind === 'domain' && (domain === value || domain.endsWith(`.${value}`))) {
      return 'blocked-domain';
    }
    if (block.kind === 'word' && words.includes(value)) return 'blocked-word';
  }
  return undefined;
}

/** The verdict on one form. The certain signals are tested first. */
export function judgeSubmission(submission: Submission, signals: Signals): Verdict {
  if (signals.hiddenField.trim() !== '') return { action: 'drop', reason: 'hidden-field-filled' };

  // The site draws its forms itself, so a real form always carries a stamp.
  if (signals.filledInMs === null) return { action: 'drop', reason: 'no-stamp' };
  const age = signals.filledInMs;
  if (age >= 0 && age < MIN_FILL_MS) return { action: 'drop', reason: 'too-fast' };
  // A stamp from the future, or one older than twelve hours (a tab left open overnight), tells
  // nothing and is not held against anybody: only the too-fast end counts.
  return judgeContent(submission, signals);
}

/**
 * The rules that hold for whatever hands something in, a form or a customer's
 * AI assistant asking for a time (ADR 0057): how often, the block list, a
 * repeat, and the two softer signals. A form is judged by its own two first.
 */
export function judgeContent(
  submission: Submission,
  signals: Pick<Signals, 'sendsInLastHour' | 'sentRecently' | 'blocks'>,
): Verdict {
  if (signals.sendsInLastHour >= SENDS_PER_HOUR) return { action: 'drop', reason: 'too-many' };

  const blocked = blockedBy(submission, signals.blocks);
  if (blocked !== undefined) return { action: 'drop', reason: blocked };

  // One script walks every form of a site in one pass; a person who taps Send twice is one enquiry.
  if (signals.sentRecently) return { action: 'drop', reason: 'repeat' };

  // Either signal alone is a mistyped number or a pasted link. Both together mark the enquiry.
  const reasons: SuspectReason[] = [];
  if (claimsAustriaFalsely(submission.phone)) reasons.push('false-austrian-number');
  if (LINK.test(submission.message ?? '')) reasons.push('link-in-message');
  return { action: 'keep', suspect: reasons.length === 2, reasons };
}
