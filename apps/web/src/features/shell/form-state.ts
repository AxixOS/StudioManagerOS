/**
 * What a form's server action returns to the form. Codes only: the form
 * translates them. Kept apart from the server helpers so a client component can
 * import it without pulling server code into the browser.
 */
export interface FormState {
  status: 'idle' | 'error' | 'done';
  /** A code under `shell.errors`. */
  code?: string;
  /** Field name → a code under `shell.fields`. */
  fields?: Record<string, string>;
}

export const idle: FormState = { status: 'idle' };
