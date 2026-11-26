import { describe, expect, it } from 'vitest';
import { largestVariant, photographPaths, resolveImage, type Picture } from './media.ts';

const FIRST = 'a'.repeat(32);
const SECOND = 'b'.repeat(32);

const picture = (name: string, variants: Picture['variants']): Picture => ({
  width: 3000,
  height: 2000,
  blur: 'data:image/webp;base64,UklGRg==',
  variants: variants.map((variant) => ({ ...variant, path: `${name}/${variant.path}` })),
});

const northWindow = picture('p/1/window', [
  { format: 'avif', width: 2400, path: '2400.avif' },
  { format: 'webp', width: 960, path: '960.webp' },
  { format: 'webp', width: 2400, path: '2400.webp' },
  { format: 'webp', width: 1600, path: '1600.webp' },
]);

describe('the size a search for pictures is pointed to', () => {
  it('is the largest in the format every browser and crawler reads', () => {
    expect(largestVariant(northWindow)).toEqual({
      format: 'webp',
      width: 2400,
      path: 'p/1/window/2400.webp',
    });
  });

  it('is the largest of any format when a picture has no such size', () => {
    const onlyAvif = picture('p/1/stairs', [
      { format: 'avif', width: 960, path: '960.avif' },
      { format: 'avif', width: 1600, path: '1600.avif' },
    ]);
    expect(largestVariant(onlyAvif)?.path).toBe('p/1/stairs/1600.avif');
  });

  it('is an address the page itself offers', () => {
    const shown = resolveImage(
      { source: 'library', ref: FIRST, alt: 'A north window' },
      { pictures: { [FIRST]: northWindow }, baseUrl: 'https://media.example' },
    );
    const offered = shown?.sources.map((source) => source.srcset).join(', ') ?? '';
    expect(offered).toContain(
      `https://media.example/${largestVariant(northWindow)?.path ?? ''} 2400w`,
    );
  });
});

describe('the photographs of a page, for the site map', () => {
  it('are named in the page’s order, each by its largest size', () => {
    const stairs = picture('p/1/stairs', [{ format: 'webp', width: 1600, path: '1600.webp' }]);
    expect(photographPaths([SECOND, FIRST], { [FIRST]: northWindow, [SECOND]: stairs })).toEqual([
      'p/1/stairs/1600.webp',
      'p/1/window/2400.webp',
    ]);
  });

  it('leave out a photograph the page cannot show', () => {
    expect(photographPaths([FIRST, SECOND], { [FIRST]: northWindow })).toEqual([
      'p/1/window/2400.webp',
    ]);
    expect(photographPaths([], { [FIRST]: northWindow })).toEqual([]);
  });
});
