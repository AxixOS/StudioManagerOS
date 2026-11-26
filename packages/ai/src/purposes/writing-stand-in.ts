/**
 * What the stand-in writes for the writing purposes (ADR 0061): the studio's
 * own sentences, chosen by the words of the brief and arranged by fixed rules.
 * Apart from a heading made of the brief's own words and a few joining words
 * that speak in nobody's person, it writes nothing, so it cannot say more than
 * the facts and the brief do. It proves the path and the graders; how well a
 * real model writes is what the real-model evals measure.
 */
import { flat } from '@studio/core/onboarding';
import type { ComposeInput, WrittenSection } from '@studio/core/writing';

/** Joining words, and the words a brief asks with, in either language. */
const STOP = new Set(
  'a an the and or of for to in on at with about what how why section page post blog write short landing our my ein eine einen der die das und oder für mit über zum zur von im am was wie warum abschnitt seite beitrag schreib schreibe kurz kurzen'.split(
    ' ',
  ),
);

/** The words of a text that carry its subject: no joining words, three letters or more. */
export function subjectWords(text: string): string[] {
  return flat(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP.has(word));
}

/** The brief as a heading: its words, without the asking, the first in capitals. The check cuts what a block cannot hold. */
export function headingOf(brief: string): string {
  const leading =
    /^(?:please\s+)?(?:write\s+)?(?:a\s+|an\s+)?(?:short\s+)?(?:section|page|post|blog post|landing page)?\s*(?:about|on)\s+/iu;
  const leadingDe =
    /^(?:bitte\s+)?(?:schreib(?:e)?\s+)?(?:einen?\s+)?(?:kurzen?\s+)?(?:abschnitt|beitrag|seite)?\s*(?:über|zu[mr]?)\s+/iu;
  const words = brief
    .trim()
    .replace(leading, '')
    .replace(leadingDe, '')
    .replace(/[.!?]+$/u, '')
    .split(/\s+/u)
    .filter(Boolean);
  const text = words.join(' ');
  return text === '' ? '' : text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** The studio's own sentences, each one on its own. */
export function sentencesOf(input: ComposeInput): string[] {
  const { facts } = input;
  return [...facts.about, ...facts.services.map((service) => service.summary)]
    .flatMap((text) => text.split(/(?<=[.!?])\s+/u))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '');
}

/**
 * The studio's sentences that share the most words with `about`, best first; ties keep the
 * site's order. A sentence sharing none is no answer to the brief: then the first of what the
 * studio says about itself stands in.
 */
export function closest(input: ComposeInput, about: string, count: number): string[] {
  const wanted = new Set(subjectWords(about));
  const scored = sentencesOf(input).map((sentence, at) => ({
    sentence,
    at,
    score: subjectWords(sentence).filter((word) => wanted.has(word)).length,
  }));
  const related = scored.filter((entry) => entry.score > 0);
  if (related.length === 0) return sentencesOf(input).slice(0, Math.min(count, 1));
  return related
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, count)
    .map((entry) => entry.sentence);
}

/** A section from the brief: its words as the heading, the closest of the studio's sentences as its text. */
export function sectionFrom(input: ComposeInput, about: string): WrittenSection {
  const heading = headingOf(about) || input.pageTitle || input.facts.studioName;
  const sentences = closest(input, about, 3);
  const paragraphs = sentences.length === 0 ? [] : [sentences.join(' ')];
  return { heading, paragraphs };
}

/** One section per service, under the service's own name, with its own summary. */
export function serviceSections(input: ComposeInput, limit: number): WrittenSection[] {
  return input.facts.services
    .filter((service) => service.summary.trim() !== '')
    .slice(0, limit)
    .map((service) => ({ heading: service.name, paragraphs: [service.summary] }));
}

/** One sentence for search results, made of the page, the studio and its place. */
export function searchLine(input: ComposeInput): string {
  const { facts } = input;
  const where = facts.place === null ? '' : `, ${facts.place}`;
  const page = headingOf(input.brief) || input.pageTitle;
  return `${page}: ${facts.studioName}${where}.`;
}
