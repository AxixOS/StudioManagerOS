/**
 * Draws the demo pictures: `node scripts/demo-media.ts`, from `apps/web`.
 *
 * The demo studios need photographs, and no real person may appear in this
 * product's demo data. So the pictures are abstract landscapes drawn from a
 * few numbers: a sky, a sun, and ridges fading into the distance. The same
 * numbers always draw the same picture, so the files in `public/demo-media`
 * can be rebuilt at any time. They are plain SVG: small, sharp at any size,
 * and each one has the pixel size the block vocabulary says it has.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEMO_MEDIA, type DemoMediaName } from '@studio/core/site';

interface Scheme {
  /** Sky, from the top of the picture down to the horizon. */
  sky: [string, string, string];
  sun: string;
  /** The farthest ridge and the nearest one. The ridges between are mixed from these. */
  far: string;
  near: string;
}

const SCHEMES = {
  dawn: {
    sky: ['#2B3A67', '#D58CA0', '#FFE0B5'],
    sun: '#FFF3D6',
    far: '#B58DB6',
    near: '#2A2140',
  },
  amber: {
    sky: ['#F7DDB0', '#F2B880', '#EC9A6A'],
    sun: '#FFF6E0',
    far: '#DDA56C',
    near: '#5B2E1A',
  },
  sea: { sky: ['#9FD3D6', '#CFE9E4', '#F6EEDB'], sun: '#FFFFFF', far: '#63AEB0', near: '#0E3B43' },
  forest: {
    sky: ['#CFDDD0', '#E3EADD', '#F4F1E6'],
    sun: '#FFFDF2',
    far: '#93B393',
    near: '#1F3327',
  },
  dusk: { sky: ['#1E1B3A', '#5B3F8C', '#F29E7A'], sun: '#FFD9B0', far: '#6A4C93', near: '#120F24' },
  noon: { sky: ['#5E9BD6', '#B5D4F0', '#F5F1E3'], sun: '#FFFFFF', far: '#7C9CBF', near: '#263A52' },
  sand: { sky: ['#E9DCCB', '#F0E6D8', '#F8F3EA'], sun: '#FFFFFF', far: '#C9B59B', near: '#4A3F35' },
  night: {
    sky: ['#070B1E', '#1C2E5A', '#4A6FA5'],
    sun: '#E8EEF9',
    far: '#27467E',
    near: '#050814',
  },
} as const satisfies Record<string, Scheme>;

interface Recipe {
  scheme: keyof typeof SCHEMES;
  seed: number;
  /** Where the sun stands, as fractions of the width and the height. */
  sun: [number, number];
  /** How far down the horizon is, as a fraction of the height. */
  horizon: number;
  ridges: number;
}

const RECIPES: Record<DemoMediaName, Recipe> = {
  'dunes-wide': { scheme: 'amber', seed: 11, sun: [0.72, 0.3], horizon: 0.5, ridges: 6 },
  'shore-wide': { scheme: 'sea', seed: 23, sun: [0.3, 0.26], horizon: 0.56, ridges: 5 },
  'valley-wide': { scheme: 'dawn', seed: 37, sun: [0.5, 0.42], horizon: 0.52, ridges: 7 },
  'coast-landscape': { scheme: 'dusk', seed: 41, sun: [0.66, 0.5], horizon: 0.58, ridges: 5 },
  'meadow-landscape': { scheme: 'forest', seed: 53, sun: [0.25, 0.22], horizon: 0.5, ridges: 6 },
  'ridge-landscape': { scheme: 'noon', seed: 67, sun: [0.8, 0.18], horizon: 0.48, ridges: 7 },
  'harbour-landscape': { scheme: 'night', seed: 71, sun: [0.7, 0.24], horizon: 0.6, ridges: 5 },
  'birch-portrait': { scheme: 'forest', seed: 83, sun: [0.6, 0.2], horizon: 0.55, ridges: 7 },
  'tide-portrait': { scheme: 'sea', seed: 97, sun: [0.4, 0.3], horizon: 0.62, ridges: 6 },
  'dusk-portrait': { scheme: 'dusk', seed: 101, sun: [0.5, 0.52], horizon: 0.6, ridges: 6 },
  'field-tall': { scheme: 'amber', seed: 113, sun: [0.3, 0.28], horizon: 0.56, ridges: 6 },
  'lake-tall': { scheme: 'noon', seed: 127, sun: [0.68, 0.2], horizon: 0.58, ridges: 6 },
  'sun-square': { scheme: 'dawn', seed: 131, sun: [0.5, 0.4], horizon: 0.55, ridges: 6 },
  'mist-square': { scheme: 'sand', seed: 149, sun: [0.3, 0.24], horizon: 0.52, ridges: 7 },
};

/** A small, well-known pseudo-random generator: the same seed always gives the same numbers. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const channels = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** A colour between two others: `amount` 0 is the first, 1 is the second. */
function mix(first: string, second: string, amount: number): string {
  const [from, to] = [channels(first), channels(second)];
  const blended = from.map((value, index) =>
    Math.round(value + ((to[index] ?? value) - value) * amount),
  );
  return `#${blended.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

const round = (value: number): string => value.toFixed(1).replace(/\.0$/, '');

/** One ridge: a soft wavy line across the picture, closed along the bottom edge. */
function ridge(
  width: number,
  height: number,
  base: number,
  amplitude: number,
  random: () => number,
): string {
  const waves = [0.6, 0.3, 0.1].map((weight, index) => ({
    weight,
    frequency: (1.2 + random() * 1.6) * (index + 1),
    phase: random() * Math.PI * 2,
  }));
  const steps = 24;
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const along = step / steps;
    const lift = waves.reduce(
      (sum, wave) => sum + wave.weight * Math.sin(along * Math.PI * wave.frequency + wave.phase),
      0,
    );
    return [along * width, base + lift * amplitude] as const;
  });
  // Curves through the midpoints of neighbouring points, so the line has no corners.
  const [start, ...rest] = points;
  let path = `M0 ${height}L${round(start?.[0] ?? 0)} ${round(start?.[1] ?? base)}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    const end: readonly [number, number] =
      next === undefined ? point : [(point[0] + next[0]) / 2, (point[1] + next[1]) / 2];
    path += `Q${round(point[0])} ${round(point[1])} ${round(end[0])} ${round(end[1])}`;
  });
  return `${path}L${width} ${height}Z`;
}

function draw(name: DemoMediaName): string {
  const { width, height } = DEMO_MEDIA[name];
  const recipe = RECIPES[name];
  const scheme: Scheme = SCHEMES[recipe.scheme];
  const random = randomFrom(recipe.seed);
  const horizon = height * recipe.horizon;
  const [sunX, sunY] = [width * recipe.sun[0], height * recipe.sun[1]];
  const sunRadius = Math.min(width, height) * 0.07;

  const ridges = Array.from({ length: recipe.ridges }, (_, index) => {
    const depth = recipe.ridges === 1 ? 1 : index / (recipe.ridges - 1);
    const base = horizon + (height - horizon) * depth * 0.82;
    const amplitude = height * (0.035 + depth * 0.03);
    const colour = mix(scheme.far, scheme.near, depth ** 1.2);
    // Each ridge is a little paler at its crest, as haze makes distant hills.
    const crest = mix(colour, scheme.sky[2], 0.28 * (1 - depth));
    const id = `r${index}`;
    return {
      gradient: `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${crest}"/><stop offset="1" stop-color="${colour}"/></linearGradient>`,
      shape: `<path fill="url(#${id})" d="${ridge(width, height, base, amplitude, random)}"/>`,
    };
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    '<defs>',
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${scheme.sky[0]}"/><stop offset="${round(recipe.horizon * 0.7)}" stop-color="${scheme.sky[1]}"/><stop offset="${round(recipe.horizon)}" stop-color="${scheme.sky[2]}"/></linearGradient>`,
    `<radialGradient id="glow"><stop offset="0" stop-color="${scheme.sun}" stop-opacity=".55"/><stop offset="1" stop-color="${scheme.sun}" stop-opacity="0"/></radialGradient>`,
    `<radialGradient id="edge" cx=".5" cy=".5" r=".75"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></radialGradient>`,
    ...ridges.map((entry) => entry.gradient),
    '</defs>',
    `<rect width="${width}" height="${height}" fill="url(#sky)"/>`,
    `<circle cx="${round(sunX)}" cy="${round(sunY)}" r="${round(sunRadius * 4.5)}" fill="url(#glow)"/>`,
    `<circle cx="${round(sunX)}" cy="${round(sunY)}" r="${round(sunRadius)}" fill="${scheme.sun}"/>`,
    ...ridges.map((entry) => entry.shape),
    `<rect width="${width}" height="${height}" fill="url(#edge)"/>`,
    '</svg>',
    '',
  ].join('\n');
}

const folder = fileURLToPath(new URL('../public/demo-media/', import.meta.url));
mkdirSync(folder, { recursive: true });
for (const name of Object.keys(DEMO_MEDIA) as DemoMediaName[]) {
  writeFileSync(`${folder}${name}.svg`, draw(name));
}
console.log(`Drew ${Object.keys(DEMO_MEDIA).length} demo pictures into public/demo-media.`);
