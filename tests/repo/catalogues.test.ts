/**
 * Interface text exists in German and English from day one (ADR 0014). This
 * check finds every pair of catalogues in the repository, wherever a package
 * keeps them, and fails when one language lacks a message the other has, or
 * when the two disagree about what a message is given to fill in.
 */
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const LOCALES = ['de', 'en'];

const folders = globSync('{apps,packages}/**/messages/en.json', {
  cwd: root,
  exclude: (name) => name === 'node_modules' || name === '.next' || name === '.turbo',
})
  .map((file) => dirname(file).replaceAll('\\', '/'))
  .sort();

type Tree = { [key: string]: Tree | string };

function load(folder: string, locale: string): Tree {
  return JSON.parse(readFileSync(join(root, folder, `${locale}.json`), 'utf8')) as Tree;
}

/** `{ a: { b: 'text' } }` → `{ 'a.b': 'text' }` */
function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string') flat[path] = value;
    else Object.assign(flat, flatten(value, path));
  }
  return flat;
}

function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === '{') depth++;
    if (text[index] === '}' && --depth === 0) return index;
  }
  throw new Error(`Unbalanced braces in message: ${text}`);
}

/**
 * The names a message expects, e.g. `{count, plural, one {# photo} other {# photos}}` → `count`.
 * Reads the ICU syntax far enough to tell an argument from the text of a branch.
 */
function argumentsOf(text: string, names = new Set<string>()): Set<string> {
  for (let index = text.indexOf('{'); index !== -1; index = text.indexOf('{', index)) {
    const end = closingBrace(text, index);
    const inner = text.slice(index + 1, end);
    const [name = '', type = '', ...branches] = inner.split(',');
    names.add(name.trim());
    if (/^\s*(select|plural|selectordinal)\s*$/.test(type)) {
      // Each branch is `key {text}`, and its text may hold further arguments.
      const rest = branches.join(',');
      for (let at = rest.indexOf('{'); at !== -1; at = rest.indexOf('{', at)) {
        const close = closingBrace(rest, at);
        argumentsOf(rest.slice(at + 1, close), names);
        at = close + 1;
      }
    }
    index = end + 1;
  }
  return names;
}

const shape = (tree: Tree): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(flatten(tree)).map(([path, text]) => [path, [...argumentsOf(text)].sort()]),
  );

describe('message catalogues', () => {
  it('reads the message syntax correctly', () => {
    const text =
      '{hasInviter, select, true {{inviter} invited you} other {You are invited}} to {studio} as {role, select, owner {an owner} other {Assistenz}}.';
    expect([...argumentsOf(text)].sort()).toEqual(['hasInviter', 'inviter', 'role', 'studio']);
    expect([...argumentsOf('{count, plural, one {# photo} other {# photos of {name}}}')]).toEqual([
      'count',
      'name',
    ]);
    expect([...argumentsOf('No arguments here.')]).toEqual([]);
  });

  it('finds the catalogues of this repository', () => {
    expect(folders).toContain('packages/email/src/messages');
  });

  it.each(folders)('%s says the same things in German and English', (folder) => {
    const [first = 'de', ...others] = LOCALES;
    const reference = shape(load(folder, first));
    expect(Object.keys(reference).length).toBeGreaterThan(0);
    for (const locale of others) {
      expect(shape(load(folder, locale)), `${locale} against ${first}`).toEqual(reference);
    }
  });

  /**
   * The German interface says "du" (plan decision 26). A formal sentence
   * always names its reader with one of these words, so finding none of them
   * is the whole check. Where "Sie" would mean "they" or "it", the sentence is
   * started another way, which is what keeps this test this simple.
   */
  const FORMAL = /\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)\b/;

  it('tells a formal German sentence from an informal one', () => {
    expect(FORMAL.test('Bitte wählen Sie eine andere.')).toBe(true);
    expect(FORMAL.test('Ihr Anmeldelink wartet.')).toBe(true);
    expect(FORMAL.test('Bitte wähle eine andere.')).toBe(false);
    expect(FORMAL.test('Vielleicht ist sie abgelaufen, oder ihr Siegel fehlt.')).toBe(false);
  });

  it.each(folders)('%s says "du" in German, never "Sie"', (folder) => {
    const formal = Object.entries(flatten(load(folder, 'de')))
      .filter(([, text]) => FORMAL.test(text))
      .map(([path, text]) => `${path}: ${text}`);
    expect(formal).toEqual([]);
  });

  it.each(folders)('%s has no empty message', (folder) => {
    for (const locale of LOCALES) {
      const empty = Object.entries(flatten(load(folder, locale)))
        .filter(([, text]) => text.trim() === '')
        .map(([path]) => `${locale}: ${path}`);
      expect(empty).toEqual([]);
    }
  });
});
