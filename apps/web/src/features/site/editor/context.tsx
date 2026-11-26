'use client';

import type { AssetDto } from '@studio/core';
import type { DraftDocument, DraftIssue, DraftValue } from '@studio/core/site';
import { useTranslations } from 'next-intl';
import { createContext, useContext } from 'react';

/** One value in a working copy: text, a number, a list or a record of those. */
export type Json = DraftValue;
export type JsonRecord = DraftDocument['blocks'][number];

export const isRecord = (value: Json | undefined): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

export const listOf = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : []);

/** Where a field lies: its place in the working copy, and the start of its controls' ids. */
export interface Place {
  path: readonly (string | number)[];
  id: string;
}

export const below = (place: Place, key: string | number): Place => ({
  path: [...place.path, key],
  id: `${place.id}-${key}`,
});

/** A page of the site a link can lead to. */
export interface LinkTarget {
  path: string;
  title: string;
}

export type Change = (current: Json | undefined) => Json | undefined;

export interface EditorSurroundings {
  slug: string;
  /**
   * Changes one place of the page. The change is given what stands there at
   * that moment, so no field can write back a page it was handed earlier.
   */
  update: (path: readonly (string | number)[], change: Change) => void;
  /** What is missing in the working copy, by place. Empty until the person asked to publish. */
  problems: ReadonlyMap<string, string>;
  /** The library's photographs that a page can show, by the name a block uses for them. */
  pictures: ReadonlyMap<string, AssetDto>;
  mediaUrl: string;
  links: readonly LinkTarget[];
  /** The anchors of the blocks on this page. */
  anchors: readonly string[];
  /** The studio's currency: what a new price is in. */
  currency: string;
  /** Asks the library again, after the person uploaded or described photographs elsewhere. */
  refreshPictures: () => void;
}

const Surroundings = createContext<EditorSurroundings | null>(null);
export const EditorProvider = Surroundings.Provider;

export function useSurroundings(): EditorSurroundings {
  const value = useContext(Surroundings);
  if (value === null) throw new Error('A field of the page editor was drawn outside the editor.');
  return value;
}

/** How a field writes its own value: `undefined` takes it out of its record. */
export function useSetter(place: Place): (next: Json | undefined) => void {
  const { update } = useSurroundings();
  return (next) => {
    update(place.path, () => next);
  };
}

const keyOf = (path: readonly (string | number)[]): string => path.join('.');

export const problemsByPlace = (issues: readonly DraftIssue[]): Map<string, string> =>
  new Map(issues.map((issue) => [keyOf(issue.path), issue.code]));

interface Words {
  (key: string, values?: Record<string, string | number>): string;
  has: (key: string) => boolean;
}

/**
 * The editor's words. Its labels are looked up by the name of a field or the
 * code of a problem, which are only known while the page is drawn, so the key
 * is not checked when the code is compiled. A repository test checks instead
 * that every message under these names exists in both languages and is used.
 */
export function useWords(): Words {
  return useTranslations() as unknown as Words;
}

/** What is wrong at one place, as a sentence, or `undefined`. */
export function useProblem(place: Place): string | undefined {
  const { problems } = useSurroundings();
  const words = useWords();
  const code = problems.get(keyOf(place.path));
  if (code === undefined) return undefined;
  const key = `site.editor.problems.${code}`;
  return words.has(key) ? words(key) : words('site.editor.problems.invalid');
}
