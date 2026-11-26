/**
 * Turns a studio's look into the custom properties the stylesheet reads.
 * The page puts the result in an inline `<style>`, so the studio's colours
 * arrive with the first byte of the page and nothing repaints.
 */
import { contrastRatio, PALETTES, type Look } from '@studio/core/site';

/** Typefaces that are already on the reader's device: nothing is downloaded, nothing shifts. */
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif";

export function lookCss(look: Look): string {
  const { tokens, headingFont, radiusRem } = PALETTES[look.palette];
  const dark = contrastRatio(tokens.ground, '#FFFFFF') > contrastRatio(tokens.ground, '#000000');
  const properties: Record<string, string> = {
    '--site-ground': tokens.ground,
    '--site-band': tokens.band,
    '--site-card': tokens.card,
    '--site-ink': tokens.ink,
    '--site-heading': tokens.heading,
    '--site-muted': tokens.muted,
    '--site-line': tokens.line,
    '--site-brand': tokens.brand,
    '--site-brand-strong': tokens.brandStrong,
    '--site-on-brand': tokens.onBrand,
    '--site-accent': tokens.accent,
    '--site-radius': `${radiusRem}rem`,
    '--site-font-heading': headingFont === 'serif' ? SERIF : SANS,
    '--site-font-body': SANS,
    // Tells the browser which scrollbars and form controls to draw.
    'color-scheme': dark ? 'dark' : 'light',
  };
  const declarations = Object.entries(properties).map(([name, value]) => `${name}:${value}`);
  return `:root{${declarations.join(';')}}`;
}
