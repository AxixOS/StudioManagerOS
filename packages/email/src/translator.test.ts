import { describe, expect, it } from 'vitest';
import { catalogues, EMAIL_LOCALES, translator } from './translator.ts';

// That both languages hold the same messages is checked for every catalogue in
// the repository at once, in tests/repo/catalogues.test.ts.
describe('email catalogues', () => {
  it('exist for German and English', () => {
    expect(Object.keys(catalogues).sort()).toEqual([...EMAIL_LOCALES].sort());
  });

  it('never name the product: it comes from one constant', () => {
    for (const locale of EMAIL_LOCALES) {
      expect(JSON.stringify(catalogues[locale]).toLowerCase()).not.toContain('studiomanager');
    }
  });

  it('fill in what a message is given', () => {
    expect(translator('en', 'magicLink')('subject', { product: 'Example' })).toBe(
      'Sign in to Example',
    );
    expect(translator('de', 'magicLink')('subject', { product: 'Example' })).toBe(
      'Bei Example anmelden',
    );
  });
});
