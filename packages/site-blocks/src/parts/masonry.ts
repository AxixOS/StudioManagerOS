/**
 * Lays photographs out in columns the way a mason lays stones: each one goes
 * on the column that is shortest so far, at its own aspect ratio, and the last
 * few are dealt out so that the columns end level.
 *
 * It is worked out here, from the sizes the page already knows, and not left
 * to the browser's column layout. That has two effects a visitor notices:
 *
 *   - the first pictures in the list are the ones at the top of the columns, so
 *     the page can load exactly those at once, and reading order (for a screen
 *     reader, or a keyboard) is the order the eye sees
 *   - every picture's place is known before any picture has arrived
 *
 * The stylesheet does the drawing with a grid whose rows are a fixed fraction
 * of the gallery's own width, so the arrangement holds at every screen size.
 */

/** How many rows span the gallery's width. A row is one 400th of it: under 3 px on a wide screen. */
export const ROWS_PER_WIDTH = 400;

interface Variant {
  columns: number;
  /** The space between pictures, in rows. */
  gap: number;
}

/**
 * The four arrangements a gallery can be drawn in: two layouts, each on a
 * narrow and a wide screen. The stylesheet picks one; the page carries all four.
 */
export const VARIANTS = {
  /** Classic, narrow screen. */
  a: { columns: 2, gap: 10 },
  /** Classic, wide screen. */
  b: { columns: 3, gap: 6 },
  /** Editorial, narrow screen: photographs nearly edge to edge. */
  c: { columns: 2, gap: 4 },
  /** Editorial, wide screen. */
  d: { columns: 3, gap: 2 },
} as const satisfies Record<string, Variant>;

export type VariantName = keyof typeof VARIANTS;

export interface Placement {
  /** Which column, counted from 1. */
  column: number;
  /** How many rows tall, including the gap below the picture. */
  span: number;
}

/**
 * How many of the last pictures are placed by trying every possibility. Six
 * pictures in three columns are 729 possibilities: nothing, for a server.
 */
const LEVELLED = 6;

/** Endings within this many rows of the most level one count as just as level (1% of the width). */
const LEVEL_TOLERANCE = 4;

/**
 * Places pictures of the given width-to-height ratios, in order.
 *
 * The first `columns` pictures open the columns, and each later one goes on
 * the column that is shortest so far (the leftmost, when two are level). That
 * rule alone leaves a ragged end: whichever picture comes last lands on one
 * column, and with few pictures that column can end twice as low as its
 * neighbour. So the last few are placed differently: every way of dealing them
 * out is tried, and the one whose columns end most level wins. Among endings
 * that are equally level, the one closest to the plain rule wins, so pictures
 * still run from the top down in the order of the list.
 */
export function arrange(ratios: readonly number[], variant: Variant): Placement[] {
  const { columns, gap } = variant;
  const columnWidth = (ROWS_PER_WIDTH - (columns - 1) * gap) / columns;
  const spans = ratios.map((ratio) => Math.max(1, Math.round(columnWidth / ratio) + gap));
  const free = Math.min(LEVELLED, Math.max(0, spans.length - columns));
  const settled = spans.length - free;

  const heights = Array.from({ length: columns }, () => 0);
  const chosen: number[] = [];
  for (const span of spans.slice(0, settled)) {
    const shortest = heights.indexOf(Math.min(...heights));
    heights[shortest] = (heights[shortest] ?? 0) + span;
    chosen.push(shortest);
  }

  chosen.push(...level(heights, spans.slice(settled)));
  return spans.map((span, index) => ({ column: (chosen[index] ?? 0) + 1, span }));
}

interface Ending {
  columns: number[];
  /** How far the longest column ends below the shortest. */
  spread: number;
  /** How far the pictures were put below where the plain rule would have put them. */
  detour: number;
}

/** The most level way to add the last pictures to columns of the given heights. */
function level(start: readonly number[], spans: readonly number[]): number[] {
  const count = start.length;
  const endings: Ending[] = [];
  for (let code = 0; code < count ** spans.length; code++) {
    const heights = [...start];
    const columns: number[] = [];
    let detour = 0;
    let rest = code;
    for (const span of spans) {
      const column = rest % count;
      rest = Math.floor(rest / count);
      detour += (heights[column] ?? 0) - Math.min(...heights);
      heights[column] = (heights[column] ?? 0) + span;
      columns.push(column);
    }
    endings.push({ columns, spread: Math.max(...heights) - Math.min(...heights), detour });
  }
  const best = Math.min(...endings.map((ending) => ending.spread));
  const [winner] = endings
    .filter((ending) => ending.spread <= best + LEVEL_TOLERANCE)
    .sort((a, b) => a.detour - b.detour || a.spread - b.spread);
  return winner?.columns ?? [];
}

/** The custom properties one picture carries: its column and its height in each arrangement. */
export function placementStyle(ratios: readonly number[]): Record<string, number>[] {
  const styles: Record<string, number>[] = ratios.map(() => ({}));
  for (const [name, variant] of Object.entries(VARIANTS)) {
    arrange(ratios, variant).forEach((placement, index) => {
      const style = styles[index];
      if (style === undefined) return;
      style[`--col-${name}`] = placement.column;
      style[`--span-${name}`] = placement.span;
    });
  }
  return styles;
}

/** The custom properties of the gallery itself: the row size and each arrangement's gap. */
export function galleryStyle(): Record<string, number> {
  const style: Record<string, number> = { '--rows': ROWS_PER_WIDTH };
  for (const [name, variant] of Object.entries(VARIANTS)) style[`--gap-${name}`] = variant.gap;
  return style;
}
