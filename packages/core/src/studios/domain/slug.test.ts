import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS, slugify, slugSchema } from './slug.ts';

describe('slugify', () => {
  it.each([
    ['Atelier Nord', 'atelier-nord'],
    ['Atelier Nörd & Söhne', 'atelier-noerd-soehne'],
    ['  Café Élan — Photography  ', 'cafe-elan-photography'],
    ['Straße 7 Fotostudio', 'strasse-7-fotostudio'],
    ['***', ''],
  ])('%s → %s', (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it('never ends in a dash, even when cut at the length limit', () => {
    const slug = slugify(`${'a'.repeat(39)} b c d`);
    expect(slug).toHaveLength(39);
    expect(slugSchema.safeParse(slug).success).toBe(true);
  });
});

describe('slugSchema', () => {
  it('accepts a host-name label and normalises its case', () => {
    expect(slugSchema.parse(' Harbour-Light ')).toBe('harbour-light');
  });

  it.each(['ab', 'a_b_c', '-abc', 'abc-', 'ab--cd', 'has space', 'ünï', 'a'.repeat(41)])(
    'refuses "%s"',
    (slug) => {
      expect(slugSchema.safeParse(slug).success).toBe(false);
    },
  );

  it('refuses every name the platform needs for itself', () => {
    for (const slug of RESERVED_SLUGS.filter((word) => word.length >= 3)) {
      expect(slugSchema.safeParse(slug).success, slug).toBe(false);
    }
  });
});
