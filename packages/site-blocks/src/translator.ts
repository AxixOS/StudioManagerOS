/**
 * The few words the site itself says ("Skip to content", "from €290"), in the
 * language of the page being shown (ADR 0014). Everything else on a public page
 * is the studio's own text. A repository test holds both files to the same keys.
 */
import { createTranslator } from 'use-intl/core';
import de from './messages/de.json' with { type: 'json' };
import en from './messages/en.json' with { type: 'json' };

export const SITE_LOCALES = ['de', 'en'] as const;
export type SiteLocale = (typeof SITE_LOCALES)[number];

export type SiteMessages = typeof en;

const catalogues: Record<SiteLocale, SiteMessages> = { de, en };

type Leaves<Messages> = {
  [Key in keyof Messages & string]: Messages[Key] extends string
    ? Key
    : `${Key}.${Leaves<Messages[Key]>}`;
}[keyof Messages & string];

export type SiteMessageKey = Leaves<SiteMessages>;

type Values = Record<string, string | number>;

/** Says a message of the site in one language. */
export type SiteTranslate = (key: SiteMessageKey, values?: Values) => string;

export function siteTranslator(locale: SiteLocale): SiteTranslate {
  const translate = createTranslator({ locale, messages: catalogues[locale] });
  // The keys are checked by `SiteMessageKey`; the library's own key type is wider than we need here.
  const loose = translate as unknown as (key: string, values?: Values) => string;
  return (key, values) => loose(key, values);
}

/** A language's name in that language, for the link that switches to it. */
export const LANGUAGE_NAMES: Record<SiteLocale, string> = { de: 'Deutsch', en: 'English' };
