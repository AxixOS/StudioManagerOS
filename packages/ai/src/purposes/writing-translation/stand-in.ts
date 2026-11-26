/**
 * What the stand-in answers for `writing.translation`: each text word by word
 * from a small glossary, the rest as it was. It reads badly on purpose: it
 * proves the path and the graders, never the quality (ADR 0061).
 */
import type { TranslationInput, TranslationOutput } from '@studio/core/writing';
import { GLOSSARY } from './glossary.ts';

const capital = (word: string): string => word.charAt(0).toLocaleUpperCase() + word.slice(1);

function translateWord(word: string, table: ReadonlyMap<string, string>): string {
  const found = table.get(word.toLocaleLowerCase());
  if (found === undefined) return word;
  return word.charAt(0) === word.charAt(0).toLocaleUpperCase() &&
    word.charAt(0) !== word.charAt(0).toLocaleLowerCase()
    ? capital(found)
    : found;
}

export function translateByGlossary(input: TranslationInput): TranslationOutput {
  const pairs = input.from === 'de' ? GLOSSARY : GLOSSARY.map(([de, en]) => [en, de] as const);
  const table = new Map(pairs.map(([from, to]) => [from, to]));
  return {
    units: input.units.map((unit) => ({
      key: unit.key,
      text:
        input.from === input.to
          ? unit.text
          : unit.text.replace(/\p{L}+/gu, (word) => translateWord(word, table)),
    })),
  };
}
