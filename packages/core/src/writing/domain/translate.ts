/**
 * A page's texts, sent unit by unit to be translated, and put back where they
 * came from (ADR 0061).
 *
 * Only words the studio wrote leave: the texts under the keys below. A link,
 * a picture's name, an amount, a day or a block's kind never does. A block of
 * reviews stays as it is: its words are clients', and they are not sent.
 */
import { flat } from '../../onboarding/domain/confirm.ts';
import type { SiteLanguage } from '../../onboarding/domain/facts.ts';
import type { PageDocument } from '../../site/domain/document.ts';
import type { DraftValue } from '../../site/domain/draft.ts';
import { translationProblems } from './guard.ts';
import type { WritingCheck } from './check.ts';
import type {
  TranslationOutput,
  TranslationUnit,
  Written,
  WrittenBlock,
  WrittenField,
} from './schemas.ts';

/** The keys of the vocabulary that hold words a visitor reads. */
const TEXT_KEYS = new Set([
  'heading',
  'text',
  'eyebrow',
  'intro',
  'title',
  'name',
  'description',
  'label',
  'question',
  'note',
  'thanks',
  'message',
  'alt',
]);

/** Blocks whose words are not the studio's. */
const NOT_SENT = new Set(['reviews']);

type Path = (string | number)[];

interface Place {
  key: string;
  /** Into `blocks`, or a field of the page. */
  path: Path;
}

const isRecord = (value: DraftValue | undefined): value is Record<string, DraftValue> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function walk(value: DraftValue, path: Path, found: (path: Path, text: string) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item, at) => {
      walk(item, [...path, at], found);
    });
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'id' || key === 'type') continue;
    if (typeof inner === 'string') {
      if (TEXT_KEYS.has(key) && inner.trim() !== '') found([...path, key], inner);
    } else {
      walk(inner, [...path, key], found);
    }
  }
}

const FIELDS: readonly WrittenField[] = ['title', 'seoTitle', 'seoDescription'];

/** The texts of a page in the order a reader meets them, each under a short key. */
export function unitsOf(document: PageDocument): {
  units: TranslationUnit[];
  places: Place[];
} {
  const units: TranslationUnit[] = [];
  const places: Place[] = [];
  const add = (path: Path, text: string): void => {
    const key = `t${String(units.length + 1)}`;
    units.push({ key, text });
    places.push({ key, path });
  };
  for (const field of FIELDS) {
    const text = document[field];
    if (typeof text === 'string' && text.trim() !== '') add([field], text);
  }
  document.blocks.forEach((block, at) => {
    if (NOT_SENT.has(block.type)) return;
    walk(block, ['blocks', at], add);
  });
  return { units, places };
}

function setAt(value: DraftValue, path: readonly (string | number)[], text: string): DraftValue {
  const [key, ...rest] = path;
  if (key === undefined) return text;
  if (typeof key === 'number') {
    if (!Array.isArray(value)) return value;
    return value.map((item, at) => (at === key ? setAt(item, rest, text) : item));
  }
  if (!isRecord(value)) return value;
  return { ...value, [key]: setAt(value[key] ?? null, rest, text) };
}

/**
 * The translation held to its source, unit by unit, and put back into the
 * source's blocks. A unit that is missing or empty, or says what its source
 * does not, fails the whole translation: half a page in the other language is
 * no draft.
 */
export function checkTranslation(
  output: TranslationOutput,
  source: PageDocument,
  languages: { from: SiteLanguage; to: SiteLanguage },
): WritingCheck {
  const { units, places } = unitsOf(source);
  const answered = new Map(output.units.map((unit) => [unit.key, unit.text.trim()]));
  const problems = new Set<string>();
  for (const unit of units) {
    const translated = answered.get(unit.key) ?? '';
    if (translated === '') {
      problems.add('missing');
      continue;
    }
    for (const problem of translationProblems(unit.text, translated, languages)) {
      problems.add(problem);
    }
  }
  // Nothing was translated at all: the same words came back.
  if (
    problems.size === 0 &&
    units.length > 0 &&
    units.every((unit) => flat(answered.get(unit.key) ?? '') === flat(unit.text))
  ) {
    problems.add('untranslated');
  }
  if (problems.size > 0) return { ok: false, problems: [...problems].sort() };

  let blocks: DraftValue = source.blocks.map((block) => {
    // A block gets its name when it is added to a page: the source's is left behind.
    return Object.fromEntries(Object.entries(block).filter(([key]) => key !== 'id'));
  });
  const fields: Partial<Record<WrittenField, string>> = {};
  for (const place of places) {
    const text = answered.get(place.key) ?? '';
    const [first, ...rest] = place.path;
    if (first === 'blocks') blocks = setAt(blocks, rest, text);
    else fields[first as WrittenField] = text;
  }
  const written: Written = { blocks: blocks as WrittenBlock[], fields };
  return { ok: true, written };
}
