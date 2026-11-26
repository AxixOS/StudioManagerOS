/**
 * How a studio's public site looks (ADR 0013). Two separate choices:
 *
 *   layout   how a page is composed: tidy rows, or photographs edge to edge
 *   palette  how it is coloured: colours, heading typeface and corner radius
 *
 * A studio picks one of each, so two layouts and nine palettes give eighteen
 * looks without eighteen designs. Every palette here passes the contrast rules
 * at the bottom of this file; a test holds each one to them.
 */
import { z } from 'zod';

export const LAYOUTS = ['classic', 'editorial'] as const;
export type Layout = (typeof LAYOUTS)[number];

/** The colour roles a block may use. A block never names a raw colour. */
export interface PaletteTokens {
  /** The page. */
  ground: string;
  /** A tinted section band, which gives the classic layout its stripes. */
  band: string;
  /** The face of a card or panel, sitting above the ground. */
  card: string;
  /** Body text. */
  ink: string;
  heading: string;
  /** Secondary text: captions, notes. */
  muted: string;
  /** Hairlines. Decorative, so it carries no contrast rule. */
  line: string;
  /** Buttons and links. */
  brand: string;
  /** The same, under the pointer. */
  brandStrong: string;
  /** Text on a brand fill. */
  onBrand: string;
  /** Small highlights: rating stars, rules. Never text. */
  accent: string;
}

export interface Palette {
  tokens: PaletteTokens;
  /** Typefaces come with the reader's device: no font is downloaded. */
  headingFont: 'sans' | 'serif';
  /** Corner radius of buttons, cards and framed photographs, in rem. */
  radiusRem: number;
}

export const PALETTES = {
  /** Bone ground, ember accent. A red-brown sits well with skin tones; violet fights them. */
  atelier: {
    tokens: {
      ground: '#F7F5F2',
      band: '#EFEBE6',
      card: '#FFFFFF',
      ink: '#3A3431',
      heading: '#14110F',
      muted: '#5F564F',
      line: '#DDD6CE',
      brand: '#A5442B',
      brandStrong: '#8A3722',
      onBrand: '#FFFFFF',
      accent: '#C4633F',
    },
    headingFont: 'sans',
    radiusRem: 0.625,
  },
  /** Violet and pink: friendly and modern. */
  aurora: {
    tokens: {
      ground: '#FFFFFF',
      band: '#F6F1FE',
      card: '#FFFFFF',
      ink: '#2A2438',
      heading: '#17122B',
      muted: '#5E5873',
      line: '#E4DCF5',
      brand: '#6D28D9',
      brandStrong: '#5B21B6',
      onBrand: '#FFFFFF',
      accent: '#DB2777',
    },
    headingFont: 'sans',
    radiusRem: 0.75,
  },
  /** Navy and gold with serif headings: established and trustworthy. */
  executive: {
    tokens: {
      ground: '#FFFFFF',
      band: '#F2F5F9',
      card: '#FFFFFF',
      ink: '#243B53',
      heading: '#102A43',
      muted: '#52667A',
      line: '#D9E2EC',
      brand: '#1E3A5F',
      brandStrong: '#152B47',
      onBrand: '#FFFFFF',
      accent: '#A47708',
    },
    headingFont: 'serif',
    radiusRem: 0.375,
  },
  /** Charcoal and emerald: bold and clean. */
  noir: {
    tokens: {
      ground: '#FFFFFF',
      band: '#F3F4F6',
      card: '#FFFFFF',
      ink: '#1F2937',
      heading: '#0B0F19',
      muted: '#4B5563',
      line: '#E5E7EB',
      brand: '#111827',
      brandStrong: '#000000',
      onBrand: '#FFFFFF',
      accent: '#059669',
    },
    headingFont: 'sans',
    radiusRem: 0.25,
  },
  /** Teal and amber: fresh and calm. */
  coastal: {
    tokens: {
      ground: '#FFFFFF',
      band: '#EFFAF8',
      card: '#FFFFFF',
      ink: '#134E4A',
      heading: '#0F3D3A',
      muted: '#45635F',
      line: '#CFE9E4',
      brand: '#0F766E',
      brandStrong: '#115E59',
      onBrand: '#FFFFFF',
      accent: '#B45309',
    },
    headingFont: 'sans',
    radiusRem: 1,
  },
  /** Rose and terracotta with serif headings: soft and editorial. */
  rosewood: {
    tokens: {
      ground: '#FFFDFB',
      band: '#FBF1EC',
      card: '#FFFFFF',
      ink: '#4A3B38',
      heading: '#3D2B28',
      muted: '#74605B',
      line: '#EEDDD5',
      brand: '#9D4E4E',
      brandStrong: '#7F3D3D',
      onBrand: '#FFFFFF',
      accent: '#B5703F',
    },
    headingFont: 'serif',
    radiusRem: 0.625,
  },
  /** Near-black on white with one grey: pure and minimal. */
  mono: {
    tokens: {
      ground: '#FFFFFF',
      band: '#F5F5F5',
      card: '#FFFFFF',
      ink: '#262626',
      heading: '#0A0A0A',
      muted: '#595959',
      line: '#E5E5E5',
      brand: '#171717',
      brandStrong: '#000000',
      onBrand: '#FFFFFF',
      accent: '#737373',
    },
    headingFont: 'sans',
    radiusRem: 0.125,
  },
  /** Burnt sienna and mustard on cream with serif headings: warm and inviting. */
  terracotta: {
    tokens: {
      ground: '#FFFDF7',
      band: '#FBF1E1',
      card: '#FFFFFF',
      ink: '#44403C',
      heading: '#292524',
      muted: '#6B635C',
      line: '#EADFCB',
      brand: '#A84E08',
      brandStrong: '#92400E',
      onBrand: '#FFFFFF',
      accent: '#A16207',
    },
    headingFont: 'serif',
    radiusRem: 0.5,
  },
  /** Deep slate with violet and pink: the dark look. */
  onyx: {
    tokens: {
      ground: '#0F172A',
      band: '#172033',
      card: '#1E293B',
      ink: '#E2E8F0',
      heading: '#F8FAFC',
      muted: '#A3B1C6',
      line: '#334155',
      brand: '#A78BFA',
      brandStrong: '#C4B5FD',
      onBrand: '#17132F',
      accent: '#F472B6',
    },
    headingFont: 'sans',
    radiusRem: 0.5,
  },
} as const satisfies Record<string, Palette>;

export type PaletteName = keyof typeof PALETTES;
export const PALETTE_NAMES = Object.keys(PALETTES) as [PaletteName, ...PaletteName[]];

export const lookSchema = z.strictObject({
  layout: z.enum(LAYOUTS),
  palette: z.enum(PALETTE_NAMES),
});
export type Look = z.infer<typeof lookSchema>;

/** What a studio gets before it chooses: a designed look, not a framework default. */
export const DEFAULT_LOOK: Look = { layout: 'classic', palette: 'atelier' };

/** The stored look, or the default when none was chosen or a stored key no longer exists. */
export function lookOrDefault(stored: { layout: string; palette: string } | undefined): Look {
  const parsed = lookSchema.safeParse(
    stored === undefined ? undefined : { layout: stored.layout, palette: stored.palette },
  );
  return parsed.success ? parsed.data : DEFAULT_LOOK;
}

// --- Contrast (WCAG 2.2, success criteria 1.4.3 and 1.4.11) -----------------

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex: string): number {
  if (!HEX.test(hex)) throw new Error(`"${hex}" is not a six-digit hex colour.`);
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The WCAG contrast ratio of two colours, from 1 (identical) to 21 (black on white). */
export function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [
    number,
    number,
  ];
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastRule {
  text: keyof PaletteTokens;
  on: keyof PaletteTokens;
  atLeast: number;
}

const SURFACES = ['ground', 'band', 'card'] as const;

/** Which colour meets which, and how far apart they must be. */
export const CONTRAST_RULES: readonly ContrastRule[] = [
  // Text of any size on any surface: 4.5 to 1.
  ...(['ink', 'heading', 'muted', 'brand', 'brandStrong'] as const).flatMap((text) =>
    SURFACES.map((on): ContrastRule => ({ text, on, atLeast: 4.5 })),
  ),
  { text: 'onBrand', on: 'brand', atLeast: 4.5 },
  { text: 'onBrand', on: 'brandStrong', atLeast: 4.5 },
  // Graphics that carry meaning, such as rating stars: 3 to 1.
  ...SURFACES.map((on): ContrastRule => ({ text: 'accent', on, atLeast: 3 })),
];

export interface ContrastProblem extends ContrastRule {
  ratio: number;
}

/** Every rule a set of colours breaks. Empty means the palette is safe to read. */
export function contrastProblems(tokens: PaletteTokens): ContrastProblem[] {
  return CONTRAST_RULES.map((rule) => ({
    ...rule,
    ratio: contrastRatio(tokens[rule.text], tokens[rule.on]),
  })).filter((result) => result.ratio < result.atLeast);
}

/**
 * The palette whose buttons are closest in colour to a colour a studio's old
 * site used for itself. For onboarding: a draft then starts in something like
 * the studio's own colour instead of the default. Nothing for no colour at all.
 */
export function nearestPalette(colours: readonly string[]): PaletteName | undefined {
  const channels = (hex: string): number[] =>
    [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  const colour = colours.find((hex) => /^#[0-9a-f]{6}$/i.test(hex));
  if (colour === undefined) return undefined;
  const [r = 0, g = 0, b = 0] = channels(colour);

  let nearest: PaletteName | undefined;
  let least = Number.POSITIVE_INFINITY;
  for (const name of PALETTE_NAMES) {
    const [pr = 0, pg = 0, pb = 0] = channels(PALETTES[name].tokens.brand);
    const distance = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (distance < least) {
      least = distance;
      nearest = name;
    }
  }
  return nearest;
}
