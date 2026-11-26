import { describe, expect, it } from 'vitest';
import {
  contrastProblems,
  contrastRatio,
  DEFAULT_LOOK,
  LAYOUTS,
  lookOrDefault,
  lookSchema,
  nearestPalette,
  PALETTE_NAMES,
  PALETTES,
  type PaletteTokens,
} from './look.ts';

describe('contrast', () => {
  it('measures the two ends of the scale', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#3A3431', '#3a3431')).toBe(1);
  });

  it('does not depend on which colour is named first', () => {
    expect(contrastRatio('#A5442B', '#F7F5F2')).toBe(contrastRatio('#F7F5F2', '#A5442B'));
  });

  it('agrees with the well-known borderline grey: #767676 on white just passes, #777777 just fails', () => {
    expect(contrastRatio('#767676', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });

  it('refuses anything that is not a six-digit hex colour', () => {
    expect(() => contrastRatio('red', '#FFFFFF')).toThrow(/hex colour/);
    expect(() => contrastRatio('#FFF', '#FFFFFF')).toThrow(/hex colour/);
  });
});

describe('palettes', () => {
  it.each(PALETTE_NAMES)('%s is readable: every text and graphic pair meets its ratio', (name) => {
    expect(contrastProblems(PALETTES[name].tokens)).toEqual([]);
  });

  it('a palette with pale secondary text is caught, with the pair and the ratio', () => {
    const pale: PaletteTokens = { ...PALETTES.atelier.tokens, muted: '#A8A29E' };
    const problems = contrastProblems(pale);
    expect(problems.map((problem) => `${problem.text} on ${problem.on}`)).toEqual([
      'muted on ground',
      'muted on band',
      'muted on card',
    ]);
    expect(problems.every((problem) => problem.ratio < 4.5 && problem.atLeast === 4.5)).toBe(true);
  });

  it('no two palettes are the same colours under different names', () => {
    const signatures = PALETTE_NAMES.map((name) => JSON.stringify(PALETTES[name].tokens));
    expect(new Set(signatures).size).toBe(PALETTE_NAMES.length);
  });

  it('there are two layouts and nine palettes', () => {
    expect(LAYOUTS).toEqual(['classic', 'editorial']);
    expect(PALETTE_NAMES).toHaveLength(9);
  });
});

describe('a studio’s look', () => {
  it('is the default until the studio chooses', () => {
    expect(lookOrDefault(undefined)).toEqual(DEFAULT_LOOK);
    expect(DEFAULT_LOOK).toEqual({ layout: 'classic', palette: 'atelier' });
  });

  it('is what the studio chose', () => {
    expect(lookOrDefault({ layout: 'editorial', palette: 'onyx' })).toEqual({
      layout: 'editorial',
      palette: 'onyx',
    });
  });

  it('falls back to the default when a stored key no longer exists, instead of breaking the site', () => {
    expect(lookOrDefault({ layout: 'classic', palette: 'retired-palette' })).toEqual(DEFAULT_LOOK);
    expect(lookOrDefault({ layout: 'sideways', palette: 'onyx' })).toEqual(DEFAULT_LOOK);
  });

  it('accepts only known keys, and nothing extra', () => {
    expect(lookSchema.safeParse({ layout: 'classic', palette: 'noir' }).success).toBe(true);
    expect(lookSchema.safeParse({ layout: 'classic', palette: 'neon' }).success).toBe(false);
    expect(
      lookSchema.safeParse({ layout: 'classic', palette: 'noir', brand: '#FF0000' }).success,
    ).toBe(false);
  });
});

describe('the palette nearest to a colour', () => {
  it('is the palette itself for each palette’s own button colour', () => {
    const own = PALETTE_NAMES.map((name) => nearestPalette([PALETTES[name].tokens.brand]));
    // Two palettes may share a button colour; then the first of them is the answer.
    for (const [index, name] of PALETTE_NAMES.entries()) {
      const answer = own[index];
      expect(answer === undefined ? undefined : PALETTES[answer].tokens.brand).toBe(
        PALETTES[name].tokens.brand,
      );
    }
  });

  it('follows the first real colour in the list, and is nothing without one', () => {
    expect(nearestPalette(['#A5442B', '#0000FF'])).toBe('atelier');
    expect(nearestPalette(['not-a-colour', '#a5442b'])).toBe('atelier');
    expect(nearestPalette([])).toBeUndefined();
    expect(nearestPalette(['red', '#FFF'])).toBeUndefined();
  });
});
