/**
 * The person a studio speaks in. A photographer who works alone writes "I
 * photograph …" and "my studio"; a team writes "we" and "our". Written copy
 * keeps that: turning "I" into "we" tells clients there are several people,
 * and the site never said so.
 *
 * The first real website the reader met said "I". The first copy a model wrote
 * for it said "we", because the prompt had asked for that.
 */
import type { SiteLanguage } from './facts.ts';

/** `one`: "I"; `many`: "we"; nothing: the texts use neither, or both. */
export type Voice = 'one' | 'many' | undefined;

const SPEAKS: Record<SiteLanguage, { one: RegExp; many: RegExp }> = {
  de: {
    one: /(?<![\p{L}])(?:ich|mich|mir|mein(?:e[mnrs]?)?)(?![\p{L}])/gu,
    many: /(?<![\p{L}])(?:wir|uns|unser(?:e[mnrs]?)?)(?![\p{L}])/gu,
  },
  en: {
    one: /(?<![\p{L}'])(?:i|i'm|i've|i'd|i'll|me|my|myself)(?![\p{L}'])/gu,
    many: /(?<![\p{L}'])(?:we|we're|we've|we'd|we'll|us|our|ourselves)(?![\p{L}'])/gu,
  },
};

/** Lower case, with the apostrophes people type and the ones typesetters use made the same. */
const plain = (text: string): string => text.toLowerCase().replace(/[‘’′`]/g, "'");

const times = (text: string, words: RegExp): number => (plain(text).match(words) ?? []).length;

/** How often `text` speaks as one person and as several, in `language`. */
export function speaks(text: string, language: SiteLanguage): { one: number; many: number } {
  return { one: times(text, SPEAKS[language].one), many: times(text, SPEAKS[language].many) };
}

/** The person the studio's own sentences speak in, when they speak in one only. */
export function voiceOf(sentences: readonly string[], language: SiteLanguage): Voice {
  const { one, many } = speaks(sentences.join('\n'), language);
  if (one > 0 && many === 0) return 'one';
  if (many > 0 && one === 0) return 'many';
  return undefined;
}
