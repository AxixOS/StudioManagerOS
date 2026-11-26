import { LOCALES, type Locale } from '@studio/core';
import { cookies, headers } from 'next/headers';

/** Set by the language switch. Without it, the browser's preferred language decides. */
export const LOCALE_COOKIE = 'locale';

export const isLocale = (value: string | undefined): value is Locale =>
  value !== undefined && (LOCALES as readonly string[]).includes(value);

/** The interface language for this request: the person's choice, else their browser's, else English. */
export async function resolveLocale(): Promise<Locale> {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(chosen)) return chosen;

  const accepted = (await headers()).get('accept-language') ?? '';
  for (const entry of accepted.split(',')) {
    const language = entry.split(';')[0]?.trim().toLowerCase().slice(0, 2);
    if (isLocale(language)) return language;
  }
  return 'en';
}
