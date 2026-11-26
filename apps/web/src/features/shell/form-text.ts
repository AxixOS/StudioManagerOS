/** Any translator, whatever keys it was typed for. */
type Translator = ((key: never, values?: never) => string) & { has(key: never): boolean };

interface Loose {
  (key: string): string;
  has(key: string): boolean;
}

/**
 * The command layer answers with codes, never with prose. These two functions
 * turn a code into a sentence in the reader's language, and fall back to a
 * general sentence for a code that has no wording of its own yet. The code is
 * only known at run time, so the key is looked up without the compile-time check.
 */
export function errorText(t: Translator, code: string | undefined): string {
  const loose = t as unknown as Loose;
  const key = `shell.errors.${code ?? 'unexpected'}`;
  return loose.has(key) ? loose(key) : loose('shell.errors.unexpected');
}

export function fieldText(t: Translator, code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  const loose = t as unknown as Loose;
  const key = `shell.fields.${code}`;
  return loose.has(key) ? loose(key) : loose('shell.fields.invalid');
}
