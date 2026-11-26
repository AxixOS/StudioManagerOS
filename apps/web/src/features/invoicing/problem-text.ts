/**
 * What stops a draft being issued, in the reader's language: one sentence per
 * code of the § 11 checklist (ADR 0050). A code without wording of its own
 * falls back to a general sentence.
 */
type Translator = ((key: never, values?: never) => string) & { has(key: never): boolean };

interface Loose {
  (key: string): string;
  has(key: string): boolean;
}

export function problemText(t: Translator, code: string): string {
  const loose = t as unknown as Loose;
  const key = `invoicing.problems.${code}`;
  return loose.has(key) ? loose(key) : loose('invoicing.problems.other');
}
