import { describe, expect, it } from 'vitest';
import { blockSchema } from './blocks.ts';
import { legalPage } from './legal-texts.ts';
import {
  legalPageAt,
  legalPath,
  legalProfileProblems,
  legalProfileSchema,
  type LegalProfile,
} from './legal.ts';

/** An invented studio. Every detail here belongs to nobody. */
const profile: LegalProfile = {
  businessName: 'Lichtwerk Fotostudio e.U.',
  representative: 'Lena Beispiel',
  street: 'Beispielgasse 1',
  postcode: '1070',
  city: 'Wien',
  country: 'Österreich',
  email: 'hallo@lichtwerk.example',
  phone: null,
  vatId: 'ATU00000000',
  registerNumber: 'FN 000000a',
  registerCourt: 'Handelsgericht Wien',
  gisaNumber: '00000000',
  trade: 'Berufsfotograf',
  tradeAuthority: 'Magistratisches Bezirksamt für den 7. Bezirk',
  chamber: 'Wirtschaftskammer Wien',
  editorialLine: 'Information über die Leistungen des Studios.',
};

/** All the words of a page, as one string. */
const wordsOf = (
  kind: 'imprint' | 'privacy' | 'terms',
  locale: 'de' | 'en',
  from = profile,
  analytics = false,
) => JSON.stringify(legalPage(kind, locale, from, { analytics }).blocks);

describe('a legal profile', () => {
  it('holds what the Austrian rules ask a business to say about itself', () => {
    expect(legalProfileSchema.safeParse(profile).success).toBe(true);
    expect(legalProfileSchema.safeParse({ ...profile, vatId: 'AT 123' }).success).toBe(false);
    expect(legalProfileSchema.safeParse({ ...profile, email: 'not an address' }).success).toBe(
      false,
    );
  });

  it('names a register number with its court, or neither', () => {
    expect(legalProfileProblems(profile)).toEqual([]);
    expect(legalProfileProblems({ ...profile, registerCourt: null })).toEqual([
      'register_incomplete',
    ]);
    expect(legalProfileProblems({ ...profile, registerNumber: null, registerCourt: null })).toEqual(
      [],
    );
  });
});

describe('where the legal pages live', () => {
  it('under the homepage of each language', () => {
    expect(legalPath('/', 'de', 'imprint')).toBe('/impressum');
    expect(legalPath('/', 'de', 'privacy')).toBe('/datenschutz');
    expect(legalPath('/en', 'en', 'imprint')).toBe('/en/imprint');
    expect(legalPath('/', 'en', 'privacy')).toBe('/privacy');
    expect(legalPath('/', 'de', 'terms')).toBe('/agb');
    expect(legalPath('/en', 'en', 'terms')).toBe('/en/terms');
  });

  it('an address is a legal page only for a language the site has', () => {
    const homes = [
      { locale: 'de' as const, path: '/' },
      { locale: 'en' as const, path: '/en' },
    ];
    expect(legalPageAt(homes, '/impressum')).toEqual({ kind: 'imprint', locale: 'de' });
    expect(legalPageAt(homes, '/en/privacy')).toEqual({ kind: 'privacy', locale: 'en' });
    expect(legalPageAt(homes, '/agb')).toEqual({ kind: 'terms', locale: 'de' });
    expect(legalPageAt(homes, '/privacy')).toBeUndefined();
    expect(legalPageAt([], '/impressum')).toBeUndefined();
  });
});

describe('the wording of the legal pages', () => {
  it('is made of blocks every page is made of', () => {
    for (const kind of ['imprint', 'privacy', 'terms'] as const) {
      for (const locale of ['de', 'en'] as const) {
        for (const block of legalPage(kind, locale, profile, { analytics: true }).blocks) {
          expect(blockSchema.safeParse(block).error?.issues ?? [], `${kind} ${locale}`).toEqual([]);
        }
      }
    }
  });

  it('the imprint says who runs the site, how to reach them and who oversees them', () => {
    const words = wordsOf('imprint', 'de');
    for (const fact of [
      'Lichtwerk Fotostudio e.U.',
      'Lena Beispiel',
      '1070 Wien, Österreich',
      'hallo@lichtwerk.example',
      'UID-Nummer: ATU00000000',
      'Firmenbuchnummer: FN 000000a, Firmenbuchgericht: Handelsgericht Wien',
      'GISA-Zahl: 00000000',
      'Gewerbebehörde: Magistratisches Bezirksamt für den 7. Bezirk',
      'Mitglied der Wirtschaftskammer Wien',
      'Medieninhaber: Lichtwerk Fotostudio e.U.',
    ]) {
      expect(words, fact).toContain(fact);
    }
  });

  it('says nothing about what a studio does not have', () => {
    const bare = {
      ...profile,
      vatId: null,
      registerNumber: null,
      registerCourt: null,
      gisaNumber: null,
      chamber: null,
    };
    const words = wordsOf('imprint', 'de', bare);
    for (const absent of ['UID-Nummer', 'Firmenbuch', 'GISA', 'Mitglied der']) {
      expect(words, absent).not.toContain(absent);
    }
    expect(wordsOf('imprint', 'de')).not.toContain('Telefon');
  });

  it('the privacy policy speaks of analytics only where the studio uses them', () => {
    expect(wordsOf('privacy', 'de', profile, true)).toContain('Google Analytics');
    expect(wordsOf('privacy', 'de', profile, false)).not.toContain('Google Analytics');
    expect(wordsOf('privacy', 'de', profile, false)).toContain('keine Cookies zur Analyse');
    expect(wordsOf('privacy', 'en', profile, true)).toContain('Cookie settings');
  });

  it('addresses nobody: the tone on a studio’s site is the studio’s', () => {
    for (const kind of ['imprint', 'privacy', 'terms'] as const) {
      const words = wordsOf(kind, 'de', profile, true);
      expect(words, kind).not.toMatch(/\b(Sie|Ihre?[nmrs]?|du|dein[enrms]?|dich|dir)\b/);
    }
  });

  it('the booking terms name the studio, and invent no number a booking type decides', () => {
    for (const locale of ['de', 'en'] as const) {
      const words = wordsOf('terms', locale);
      expect(words, locale).toContain('Lichtwerk Fotostudio e.U.');
      // How long a booking can be changed is the booking type’s; fees wait for Matt (ADR 0049).
      expect(words, locale).not.toMatch(/\d+\s*(%|Stunden|hours|Tage|days)/);
    }
    // The law of the studio’s own country, never one the platform assumes.
    expect(wordsOf('terms', 'de')).toContain('seinen Sitz hat (Österreich)');
    expect(wordsOf('terms', 'en', { ...profile, country: 'United Kingdom' })).toContain(
      'has its seat (United Kingdom) applies',
    );
    expect(wordsOf('terms', 'en')).toContain('raw files are not handed over');
  });
});
