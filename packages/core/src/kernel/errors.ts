import type { z } from 'zod';

export const COMMAND_ERROR_CODES = [
  'unknown_command',
  'invalid_input',
  'forbidden',
  'not_found',
  'conflict',
  'invalid_output',
  'proposal_not_pending',
  'proposal_expired',
  'proposal_input_changed',
] as const;

export type CommandErrorCode = (typeof COMMAND_ERROR_CODES)[number];

export interface InputIssue {
  /** Dotted path of the field, e.g. `email`. Empty for the input as a whole. */
  path: string;
  /** A stable code a screen can translate, never prose. */
  code: string;
}

/**
 * The mark every command error carries, from the runtime's shared registry of
 * symbols. The web framework keeps more than one copy of this module in one
 * process (its pages and its route handlers each have their own), while the
 * kernel is shared by all of them. An error made by one copy is then no
 * `instanceof` the other copy's class, and a front door took a refused save for
 * a crash. The mark is the same in every copy.
 */
const MARK = Symbol.for('@studio/core/CommandError');

/**
 * The one error type a command may throw on purpose. A front door translates
 * `code` and `reason` into words; nothing here is shown to a person as is.
 */
export class CommandError extends Error {
  readonly [MARK] = true;
  readonly code: CommandErrorCode;
  /** A finer reason within the code, e.g. `slug_taken`. */
  readonly reason: string | undefined;
  readonly issues: readonly InputIssue[];

  constructor(code: CommandErrorCode, reason?: string, issues: readonly InputIssue[] = []) {
    super(reason === undefined ? code : `${code}: ${reason}`);
    this.name = 'CommandError';
    this.code = code;
    this.reason = reason;
    this.issues = issues;
  }
}

/** Our own schemas name their failures with a code such as `slug_reserved`; the rest keep zod's. */
const OWN_CODE = /^[a-z][a-z0-9_]*$/;

export function issuesOf(error: z.ZodError): InputIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    code: OWN_CODE.test(issue.message) ? issue.message : issue.code,
  }));
}

/** Whether `error` is a command error, from whichever copy of this module made it. */
export function isCommandError(error: unknown, code?: CommandErrorCode): error is CommandError {
  if (typeof error !== 'object' || error === null) return false;
  const marked = error as { [MARK]?: unknown; code?: unknown };
  return marked[MARK] === true && (code === undefined || marked.code === code);
}
