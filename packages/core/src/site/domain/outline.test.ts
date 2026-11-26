import { describe, expect, it } from 'vitest';
import { alternatesOf, homesOf, localeForPath, menuOf, trailOf, type LivePage } from './outline.ts';

const page = (
  path: string,
  locale: string,
  groupId: string,
  navOrder: number | null = null,
): LivePage => ({ path, locale, groupId, navOrder, title: `Title of ${path}` });

// A German site with an English side. The English home lives at /en.
const home = page('/', 'de', 'home');
const homeEn = page('/en', 'en', 'home');
const prices = page('/preise', 'de', 'prices', 2);
const pricesEn = page('/en/prices', 'en', 'prices', 2);
const sessions = page('/fotoshootings', 'de', 'sessions', 1);
const business = page('/fotoshootings/business', 'de', 'business');
const contact = page('/kontakt', 'de', 'contact', 3);
const live = [contact, business, pricesEn, home, sessions, prices, homeEn];

describe('the outline of a site', () => {
  it('finds the homepage of each language through the page at /', () => {
    expect(homesOf(live)).toEqual([
      { locale: 'de', path: '/' },
      { locale: 'en', path: '/en' },
    ]);
  });

  it('has no homepages while nothing is live at /', () => {
    expect(homesOf([prices, pricesEn])).toEqual([]);
  });

  it('builds each language’s menu from its own pages, in the studio’s order', () => {
    expect(menuOf(live, 'de').map((link) => link.path)).toEqual([
      '/fotoshootings',
      '/preise',
      '/kontakt',
    ]);
    expect(menuOf(live, 'en')).toEqual([{ title: 'Title of /en/prices', path: '/en/prices' }]);
  });

  it('keeps a page out of the menu unless the studio put it there', () => {
    expect(menuOf(live, 'de').map((link) => link.path)).not.toContain('/fotoshootings/business');
    expect(menuOf(live, 'de').map((link) => link.path)).not.toContain('/');
  });

  it('names the other languages of a page, and only those that are live', () => {
    expect(alternatesOf(live, prices)).toEqual([{ locale: 'en', path: '/en/prices' }]);
    expect(alternatesOf(live, home)).toEqual([{ locale: 'en', path: '/en' }]);
    // The contact page was never translated.
    expect(alternatesOf(live, contact)).toEqual([]);
    // Take the English prices offline: the German page stands alone again.
    expect(
      alternatesOf(
        live.filter((other) => other !== pricesEn),
        prices,
      ),
    ).toEqual([]);
  });

  it('leads from the homepage of the page’s language down to the page above it', () => {
    expect(trailOf(live, business).map((link) => link.path)).toEqual(['/', '/fotoshootings']);
    expect(trailOf(live, prices).map((link) => link.path)).toEqual(['/']);
    expect(trailOf(live, pricesEn).map((link) => link.path)).toEqual(['/en']);
  });

  it('a homepage has nothing above it', () => {
    expect(trailOf(live, home)).toEqual([]);
    expect(trailOf(live, homeEn)).toEqual([]);
  });

  it('skips a level that is not live instead of linking to a 404', () => {
    const withoutSessions = live.filter((other) => other !== sessions);
    expect(trailOf(withoutSessions, business).map((link) => link.path)).toEqual(['/']);
  });
});

describe('the language of an address that is not a page', () => {
  it('is that of the homepage the address sits under', () => {
    expect(localeForPath(live, '/en/no-such-page', 'de')).toBe('en');
    expect(localeForPath(live, '/en', 'de')).toBe('en');
    expect(localeForPath(live, '/gibt-es-nicht', 'en')).toBe('de');
    // `/english` is not under `/en`.
    expect(localeForPath(live, '/english', 'en')).toBe('de');
  });

  it('is the studio’s own language while nothing is live at /', () => {
    expect(localeForPath([], '/anything', 'de')).toBe('de');
    expect(localeForPath([prices, pricesEn], '/en/prices-old', 'en')).toBe('en');
  });
});
