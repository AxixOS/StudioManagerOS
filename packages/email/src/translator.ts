/**
 * Email copy in German and English (ADR 0014), in the same message format as
 * the app's catalogues. A test fails if the two files do not have the same keys.
 */
import { createTranslator } from 'use-intl/core';
import de from './messages/de.json' with { type: 'json' };
import en from './messages/en.json' with { type: 'json' };

export const EMAIL_LOCALES = ['de', 'en'] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

export type EmailMessages = typeof en;
export type EmailNamespace = keyof EmailMessages;

export const catalogues: Record<EmailLocale, EmailMessages> = { de, en };

type Values = Record<string, string | number | Date>;

export type Translate<Namespace extends EmailNamespace> = (
  key: keyof EmailMessages[Namespace] & string,
  values?: Values,
) => string;

export function translator<Namespace extends EmailNamespace>(
  locale: EmailLocale,
  namespace: Namespace,
): Translate<Namespace> {
  const translate = createTranslator({ locale, messages: catalogues[locale], namespace });
  // The keys are checked by `Translate`; the library's own key type is wider than we need here.
  const loose = translate as unknown as (key: string, values?: Values) => string;
  return (key, values) => loose(key, values);
}
