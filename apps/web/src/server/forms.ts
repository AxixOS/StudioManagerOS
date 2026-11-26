import { isCommandError } from '@studio/core/kernel';
import type { FormState } from '@/features/shell/form-state.ts';

export type { FormState };

/** Turns a refusal of the command layer into something a form can show. Anything else is a bug and is rethrown. */
export function failure(error: unknown): FormState {
  if (!isCommandError(error)) throw error;
  return {
    status: 'error',
    code: error.reason ?? error.code,
    fields: Object.fromEntries(error.issues.map((issue) => [issue.path, issue.code])),
  };
}

/** A form field as text. A missing field or an uploaded file counts as empty. */
export const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};
