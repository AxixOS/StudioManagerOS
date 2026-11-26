import { describe, expect, it } from 'vitest';
import { arrange, galleryStyle, placementStyle, ROWS_PER_WIDTH, VARIANTS } from './masonry.ts';

const LANDSCAPE = 3 / 2;
const PORTRAIT = 2 / 3;
const SQUARE = 1;
const WIDE = 16 / 9;

describe('laying photographs out in columns', () => {
  it('the first pictures in the list open the columns, left to right', () => {
    const placed = arrange([WIDE, PORTRAIT, SQUARE, LANDSCAPE, PORTRAIT], VARIANTS.b);
    expect(placed.slice(0, 3).map((placement) => placement.column)).toEqual([1, 2, 3]);
    const placedNarrow = arrange([WIDE, PORTRAIT, SQUARE], VARIANTS.a);
    expect(placedNarrow.slice(0, 2).map((placement) => placement.column)).toEqual([1, 2]);
  });

  it('each later picture goes on the column that is shortest so far', () => {
    // A tall portrait opens column 1 and a wide landscape column 2: the third goes under the landscape.
    const [, , third, fourth] = arrange([PORTRAIT, WIDE, SQUARE, SQUARE], VARIANTS.a);
    expect(third?.column).toBe(2);
    // Column 2 now holds a landscape and a square and is the taller one.
    expect(fourth?.column).toBe(1);
  });

  it.each(Object.entries(VARIANTS))(
    'in arrangement %s every picture keeps its own shape, to within a row',
    (_name, variant) => {
      const columnWidth = (ROWS_PER_WIDTH - (variant.columns - 1) * variant.gap) / variant.columns;
      for (const ratio of [WIDE, LANDSCAPE, SQUARE, 4 / 5, PORTRAIT]) {
        const [placement] = arrange([ratio], variant);
        const pictureRows = (placement?.span ?? 0) - variant.gap;
        // The picture's box against the shape of the photograph itself.
        expect(Math.abs(pictureRows - columnWidth / ratio)).toBeLessThanOrEqual(0.5);
      }
    },
  );

  it('keeps the columns level: none ends far below another', () => {
    const many = Array.from(
      { length: 30 },
      (_, index) => [WIDE, PORTRAIT, SQUARE, LANDSCAPE][index % 4] ?? 1,
    );
    for (const variant of Object.values(VARIANTS)) {
      const heights = Array.from({ length: variant.columns }, () => 0);
      for (const placement of arrange(many, variant)) {
        heights[placement.column - 1] = (heights[placement.column - 1] ?? 0) + placement.span;
      }
      // No column is longer than another by more than the tallest picture.
      const tallest = Math.max(...arrange([PORTRAIT], variant).map((placement) => placement.span));
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(tallest);
    }
  });

  const heightsOf = (ratios: number[], variant: (typeof VARIANTS)[keyof typeof VARIANTS]) => {
    const heights = Array.from({ length: variant.columns }, () => 0);
    for (const placement of arrange(ratios, variant)) {
      heights[placement.column - 1] = (heights[placement.column - 1] ?? 0) + placement.span;
    }
    return heights;
  };

  it('a short gallery ends level too', () => {
    // Six pictures in three columns. Dealt out by the plain rule alone, the
    // middle column ended at 54% of the tallest: a hole in the page.
    const six = [LANDSCAPE, PORTRAIT, 4 / 5, LANDSCAPE, PORTRAIT, SQUARE];
    for (const variant of [VARIANTS.b, VARIANTS.d]) {
      const heights = heightsOf(six, variant);
      expect(Math.min(...heights) / Math.max(...heights)).toBeGreaterThan(0.9);
    }
    // And the first three still open the columns, left to right.
    expect(
      arrange(six, VARIANTS.d)
        .slice(0, 3)
        .map((placement) => placement.column),
    ).toEqual([1, 2, 3]);
  });

  it('never ends less level than the plain rule would', () => {
    const plain = (ratios: number[], variant: (typeof VARIANTS)[keyof typeof VARIANTS]) => {
      const columnWidth = (ROWS_PER_WIDTH - (variant.columns - 1) * variant.gap) / variant.columns;
      const heights = Array.from({ length: variant.columns }, () => 0);
      for (const ratio of ratios) {
        const shortest = heights.indexOf(Math.min(...heights));
        heights[shortest] =
          (heights[shortest] ?? 0) + Math.round(columnWidth / ratio) + variant.gap;
      }
      return Math.max(...heights) - Math.min(...heights);
    };
    const shapes = [WIDE, PORTRAIT, SQUARE, LANDSCAPE, 4 / 5];
    for (let length = 1; length <= 14; length++) {
      for (let shift = 0; shift < shapes.length; shift++) {
        const ratios = Array.from(
          { length },
          (_, index) => shapes[(index * (shift + 1) + shift) % shapes.length] ?? 1,
        );
        for (const variant of Object.values(VARIANTS)) {
          const heights = heightsOf(ratios, variant);
          expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(
            plain(ratios, variant),
          );
        }
      }
    }
  });

  it('is the same every time: the page and the stylesheet must agree', () => {
    const ratios = [WIDE, PORTRAIT, SQUARE, LANDSCAPE];
    expect(arrange(ratios, VARIANTS.b)).toEqual(arrange(ratios, VARIANTS.b));
    expect(arrange([], VARIANTS.a)).toEqual([]);
  });

  it('gives each picture its column and height for all four arrangements', () => {
    const [first, second] = placementStyle([WIDE, PORTRAIT]);
    expect(Object.keys(first ?? {}).sort()).toEqual([
      '--col-a',
      '--col-b',
      '--col-c',
      '--col-d',
      '--span-a',
      '--span-b',
      '--span-c',
      '--span-d',
    ]);
    expect(first?.['--col-a']).toBe(1);
    expect(second?.['--col-a']).toBe(2);
    // A portrait is taller than a wide picture in every arrangement.
    for (const name of ['a', 'b', 'c', 'd']) {
      expect(second?.[`--span-${name}`]).toBeGreaterThan(first?.[`--span-${name}`] ?? 0);
    }
  });

  it('tells the stylesheet the row size and every gap it was computed with', () => {
    expect(galleryStyle()).toEqual({
      '--rows': 400,
      '--gap-a': 10,
      '--gap-b': 6,
      '--gap-c': 4,
      '--gap-d': 2,
    });
  });
});
