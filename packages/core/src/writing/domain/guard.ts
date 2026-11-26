/**
 * The one guard for words a model writes (ADR 0061, rule 8). Onboarding's
 * draft homepage and the studio's AI drafts are both held to it, so there is
 * one definition of "invented".
 *
 * New sentences cannot be held against the facts word for word, so the guard
 * looks for the things that do the damage:
 *
 *   - a number the facts do not contain: a price, a year, "20 years", "500 clients"
 *   - a claim of standing the facts do not make: awards, ratings, "the best"
 *   - a testimonial: words in quotation marks the facts do not hold, or "clients say"
 *   - another person than the site speaks in: "we" for a photographer who says "I"
 *
 * It answers in codes (`number:20`, `claim:best`, `testimonial`, `voice:we`).
 * Copy that fails is never repaired: it is thrown away or kept as failed.
 */
import { flat } from '../../onboarding/domain/confirm.ts';
import type { SiteLanguage } from '../../onboarding/domain/facts.ts';
import { speaks, voiceOf } from '../../onboarding/domain/voice.ts';

/**
 * Words that claim a standing: an award, a rating, being first. A studio may
 * well have earned them, and then its own site says so and they are in the
 * facts. A model must not be the first to say it.
 */
const CLAIMS =
  /(?<![\p{L}])(award-winning|prize-winning|awards?|best|leading|number one|no\.? ?1|top-rated|rated|certified|guarantee[sd]?|stars?|reviews?|preisgekrönt\p{L}*|prämiert\p{L}*|ausgezeichnet\p{L}*|beste[rnms]?|führend\p{L}*|nummer eins|zertifiziert\p{L}*|garantie\p{L}*|garantiert\p{L}*|sterne?|testsieger\p{L}*|bewertung\p{L}*)(?![\p{L}])/giu;

/** What somebody else is made to say: the shape of a testimonial, in either language. */
const SAYINGS =
  /(?<![\p{L}])(testimonials?|kundenstimmen?|(?:our|my|happy) (?:clients|customers|couples|families) (?:say|said|tell|love)|clients (?:say|said|tell us)|in (?:their|her|his) (?:own )?words|said one|(?:unsere|meine) (?:kund(?:en|innen)|paare|familien) sagen|sagt(?:e)? (?:eine )?kundin|sagt(?:e)? ein kunde)(?![\p{L}])/giu;

/** Words between double quotation marks of any typesetting: “…”, „…“, «…», »…«, "…". */
const QUOTED = /["“„«»]([^"“”„«»]{2,}?)["”“«»]/gu;

/** Whole numbers and decimals: "20" is not in the facts just because "2014" is. */
const NUMBERS = /\d+(?:[.,]\d+)*/g;

const numbersIn = (text: string): string[] => text.match(NUMBERS) ?? [];

/** Whether a quoted stretch is somebody speaking: three words or more. A word or two is a name or a term. */
const isSpeech = (words: string): boolean => words.trim().split(/\s+/u).length >= 3;

export interface GuardInput {
  /** What was written. */
  texts: readonly string[];
  /** What the facts say: the studio's own words, and what the person typed. */
  known: readonly string[];
  language: SiteLanguage;
  /** The studio's own sentences, to read the person it speaks in. None: the voice is not checked. */
  voiceFrom: readonly string[];
}

/** What written copy says that its facts do not, as sorted codes. None: it may stand. */
export function inventions({ texts, known, language, voiceFrom }: GuardInput): string[] {
  const facts = flat(known.join('\n'));
  const knownNumbers = new Set(numbersIn(facts));
  const problems = new Set<string>();
  for (const text of texts) {
    for (const number of numbersIn(text)) {
      if (!knownNumbers.has(number)) problems.add(`number:${number}`);
    }
    for (const [claim] of text.matchAll(CLAIMS)) {
      if (!facts.includes(flat(claim))) problems.add(`claim:${claim.toLowerCase()}`);
    }
    for (const [saying] of text.matchAll(SAYINGS)) {
      if (!facts.includes(flat(saying))) problems.add('testimonial');
    }
    for (const [, words = ''] of text.matchAll(QUOTED)) {
      if (isSpeech(words) && !facts.includes(flat(words))) problems.add('testimonial');
    }
  }
  const voice = voiceOf(voiceFrom, language);
  const spoken = speaks(texts.join('\n'), language);
  if (voice === 'one' && spoken.many > 0) problems.add('voice:we');
  if (voice === 'many' && spoken.one > 0) problems.add('voice:i');
  return [...problems].sort();
}

const count = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length;

/**
 * The guard for one translated text, held against its own source. The words
 * differ by design, so it compares what may not change: the numbers are the
 * source's, and a claim, a saying or a quotation stands only where the source
 * has one. The person stays the person: "I" is not translated into "we".
 */
export function translationProblems(
  source: string,
  translated: string,
  languages: { from: SiteLanguage; to: SiteLanguage },
): string[] {
  const problems = new Set<string>();
  const sourceNumbers = numbersIn(source);
  for (const number of numbersIn(translated)) {
    if (!sourceNumbers.includes(number)) problems.add(`number:${number}`);
  }
  if (count(translated, CLAIMS) > count(source, CLAIMS)) problems.add('claim');
  if (count(translated, SAYINGS) > count(source, SAYINGS)) problems.add('testimonial');
  const quoted = (text: string): number =>
    [...text.matchAll(QUOTED)].filter(([, words = '']) => isSpeech(words)).length;
  if (quoted(translated) > quoted(source)) problems.add('testimonial');
  const before = speaks(source, languages.from);
  const after = speaks(translated, languages.to);
  if (before.one > 0 && before.many === 0 && after.many > 0) problems.add('voice:we');
  if (before.many > 0 && before.one === 0 && after.one > 0) problems.add('voice:i');
  return [...problems].sort();
}
