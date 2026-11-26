import { describe, expect, it } from 'vitest';
import {
  addressKey,
  addressLeadsTo,
  oldAddressFrom,
  OLD_ADDRESS_MAX_LENGTH,
  pagePathFromTyped,
  readRedirectLines,
  redirectLineSchema,
} from './redirect.ts';

describe('the one spelling of an address somebody asks for', () => {
  it.each([
    ['/', '/'],
    ['/preise', '/preise'],
    ['/Preise', '/preise'],
    ['/preise/', '/preise'],
    ['/Galerie/Hochzeit/', '/galerie/hochzeit'],
    ['/galerie//hochzeit', '/galerie/hochzeit'],
    ['/galerie.html', '/galerie.html'],
    ['/index.php', '/index.php'],
    ['/ueber_uns', '/ueber_uns'],
    ['/%C3%BCber-uns', '/über-uns'],
    ['/Über-Uns', '/über-uns'],
    ['/preise?utm_source=mail', '/preise'],
    ['/preise/#faq', '/preise'],
    ['/zwei%20worte', '/zwei%20worte'],
    ['/zwei worte', '/zwei%20worte'],
    ['/100%', '/100%'],
  ])('%j is %j', (asked, key) => {
    expect(addressKey(asked)).toBe(key);
  });

  it('is the same however often it is taken', () => {
    for (const asked of ['/Galerie/', '/%C3%BCber-uns', '/zwei worte', '/A//B/?c=1']) {
      const once = addressKey(asked);
      expect(once).toBeDefined();
      expect(addressKey(once ?? '')).toBe(once);
    }
  });

  it.each(['', 'preise', 'https://old.example/preise', '/zeile\numbruch', `/${'x'.repeat(400)}`])(
    'has none for %j',
    (asked) => {
      expect(addressKey(asked)).toBeUndefined();
    },
  );

  it('keeps an address as long as an old website may have had it', () => {
    const long = `/${'x'.repeat(OLD_ADDRESS_MAX_LENGTH - 1)}`;
    expect(addressKey(long)).toBe(long);
  });
});

describe('where a request is sent before any page is drawn', () => {
  const kept: Record<string, string> = { '/galerie.html': '/portfolio', '/alt': '/' };
  const asked: string[] = [];
  const lookup = (key: string): Promise<string | undefined> => {
    asked.push(key);
    return Promise.resolve(kept[key]);
  };

  it.each([
    // A redirect, found whatever the spelling of the request.
    ['/galerie.html', '/portfolio'],
    ['/Galerie.HTML', '/portfolio'],
    ['/alt/', '/'],
    ['/alt?utm_source=mail', '/'],
    // Another spelling of an address a page could have leads to the one spelling.
    ['/Preise', '/preise'],
    ['/preise/', '/preise'],
    ['/en//prices/', '/en/prices'],
  ])('%j leads to %j', async (request, target) => {
    expect(await addressLeadsTo(request, lookup)).toBe(target);
  });

  it.each([
    // Asked for in its one spelling, and no redirect starts there: the page answers.
    '/',
    '/preise',
    // No page could have these, and no redirect starts there: "not found", where they are.
    '/unbekannt.html',
    '/Über-Uns',
    '/%C3%BCber-uns',
  ])('%j is answered where it is', async (request) => {
    expect(await addressLeadsTo(request, lookup)).toBeUndefined();
  });

  it('never asks about the site’s own files, and asks in the one spelling', async () => {
    asked.length = 0;
    expect(await addressLeadsTo('/robots.txt', lookup)).toBeUndefined();
    expect(await addressLeadsTo('/sitemap.xml', lookup)).toBeUndefined();
    expect(asked).toEqual([]);
    await addressLeadsTo('/Galerie/Hochzeit/?x=1', lookup);
    expect(asked).toEqual(['/galerie/hochzeit']);
  });
});

describe('an old address as a person types it', () => {
  it.each([
    ['galerie.html', '/galerie.html'],
    [' /Galerie/ ', '/galerie'],
    ['https://www.old-studio.example/Leistungen/Hochzeit/?ref=1', '/leistungen/hochzeit'],
    ['HTTP://old-studio.example', '/'],
  ])('%j is %j', (typed, key) => {
    expect(oldAddressFrom(typed)).toBe(key);
  });

  it.each(['', '   ', 'https://'])('%j is no address', (typed) => {
    expect(oldAddressFrom(typed)).toBeUndefined();
  });
});

describe('where an address should lead, as a person types it', () => {
  it.each([
    ['preise', '/preise'],
    ['/Preise/', '/preise'],
    ['/', '/'],
    ['en/prices', '/en/prices'],
  ])('%j is the page %j', (typed, path) => {
    expect(pagePathFromTyped(typed)).toBe(path);
  });

  it.each(['galerie.html', '/über-uns', '/api/x', ''])('%j is no page of a site', (typed) => {
    expect(pagePathFromTyped(typed)).toBeUndefined();
  });
});

describe('a pasted list of old addresses', () => {
  it('is read pair by pair, whatever stands between the two addresses', () => {
    const pasted = [
      '/galerie.html /portfolio',
      'https://old.example/Preise/ -> preise',
      '/kontakt.php\t/kontakt',
      '',
      '/ueber-uns, /ueber-uns/team',
      '/alt → /neu',
    ].join('\n');
    expect(readRedirectLines(pasted)).toEqual({
      lines: [
        { line: 1, from: '/galerie.html', to: '/portfolio' },
        { line: 3, from: '/kontakt.php', to: '/kontakt' },
        { line: 5, from: '/ueber-uns', to: '/ueber-uns/team' },
        { line: 6, from: '/alt', to: '/neu' },
      ],
      // The old site's "/Preise/" is this site's "/preise" already: nothing to lead anywhere.
      unreadable: [{ line: 2, code: 'same_address' }],
    });
  });

  it('names every line it cannot read by its number, and guesses nothing', () => {
    const pasted = ['/nur-eine', '/a /b /c', '/alt /Neu Seite', 'https:// /neu', '/gut /ziel'].join(
      '\r\n',
    );
    expect(readRedirectLines(pasted)).toEqual({
      lines: [{ line: 5, from: '/gut', to: '/ziel' }],
      unreadable: [
        { line: 1, code: 'two_addresses' },
        { line: 2, code: 'two_addresses' },
        { line: 3, code: 'two_addresses' },
        { line: 4, code: 'from_invalid' },
      ],
    });
  });

  it('refuses a destination that is no page address', () => {
    expect(readRedirectLines('/alt /neu.html').unreadable).toEqual([
      { line: 1, code: 'to_invalid' },
    ]);
  });
});

describe('a redirect as a command takes it', () => {
  it('holds both addresses in their one spelling already', () => {
    expect(redirectLineSchema.safeParse({ from: '/galerie.html', to: '/portfolio' }).success).toBe(
      true,
    );
    for (const from of ['/Galerie', '/galerie/', 'galerie', '/a?b=1']) {
      expect(redirectLineSchema.safeParse({ from, to: '/portfolio' }).success, from).toBe(false);
    }
    expect(redirectLineSchema.safeParse({ from: '/alt', to: '/Neu' }).success).toBe(false);
  });
});
