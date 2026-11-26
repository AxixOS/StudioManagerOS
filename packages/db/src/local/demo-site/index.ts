/**
 * The public sites of the two demo studios. Between them they use every block
 * type, both layouts, two palettes and two languages, so the smoke suite's
 * accessibility and speed checks see all of it.
 */
import { atelierNordHome } from './atelier-nord-home.ts';
import { atelierNordPages } from './atelier-nord-pages.ts';
import type { DemoSite } from './build.ts';
import { harbourLightPages } from './harbour-light.ts';

export type { DemoPage, DemoSite } from './build.ts';

export const demoSites = {
  /** German with an English side; the classic layout in the default palette. */
  a: {
    look: { layout: 'classic', palette: 'atelier' },
    pages: [...atelierNordHome, ...atelierNordPages],
  },
  /** English only; the editorial layout in the dark palette. */
  b: {
    look: { layout: 'editorial', palette: 'onyx' },
    pages: harbourLightPages,
  },
} as const satisfies Record<'a' | 'b', DemoSite>;
