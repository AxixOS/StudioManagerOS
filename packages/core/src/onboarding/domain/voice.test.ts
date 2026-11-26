/**
 * The person a studio speaks in, and the guard that keeps written copy to it.
 * The first real website belonged to one photographer who writes "I"; the
 * first copy a model wrote for her said "we".
 */
import { describe, expect, it } from 'vitest';
import { checkCopy, type CopyInput, type WrittenCopy } from './copy.ts';
import { speaks, voiceOf } from './voice.ts';

describe('the person a studio speaks in', () => {
  it('is one person, when its sentences say "I" and "my"', () => {
    expect(
      voiceOf(
        [
          'Shoots will take place at my studio in Hove.',
          'I’d love to help you create a character.',
        ],
        'en',
      ),
    ).toBe('one');
    expect(voiceOf(['Ich fotografiere in meinem Studio am Hafen.'], 'de')).toBe('one');
  });

  it('is several, when they say "we" and "our"', () => {
    expect(voiceOf(['We photograph families in our studio.'], 'en')).toBe('many');
    expect(
      voiceOf(['Wir fotografieren Familien.', 'Unser Studio liegt unter dem Dach.'], 'de'),
    ).toBe('many');
  });

  it('is left open when they use neither, or both', () => {
    expect(voiceOf(['Portraits in daylight, by appointment.'], 'en')).toBeUndefined();
    expect(voiceOf(['I founded the studio; today we are three.'], 'en')).toBeUndefined();
    expect(voiceOf([], 'de')).toBeUndefined();
  });

  it('is not fooled by words that only contain one', () => {
    // "Meinung" is not "mein", "Wirbel" is not "wir", "image" is not "I", "tour" is not "our".
    expect(speaks('Eine Meinung, ein Wirbel, unserioes ist hier nichts.', 'de')).toEqual({
      one: 0,
      many: 0,
    });
    expect(speaks('An image from the tour, and a mystery.', 'en')).toEqual({ one: 0, many: 0 });
  });
});

const solo: CopyInput = {
  language: 'en',
  studioName: 'Wren Portraits',
  place: 'Seaford',
  about: ['I photograph people in my studio by the sea.'],
  services: [{ name: 'Portrait sittings', summary: 'I photograph one person at a time.' }],
};

const written = (change: Partial<WrittenCopy> = {}): WrittenCopy => ({
  heroHeading: 'Portraits by the sea',
  heroText: 'I photograph people in my studio, one at a time.',
  servicesHeading: 'What I photograph',
  services: [{ name: 'Portrait sittings', text: 'I photograph one person at a time.' }],
  aboutHeading: null,
  aboutText: null,
  closingHeading: 'Write to me',
  closingText: null,
  searchDescription: 'Wren Portraits in Seaford: portrait sittings.',
  ...change,
});

describe('written copy keeps the person the site speaks in', () => {
  it('passes when one photographer still says "I"', () => {
    expect(checkCopy(written(), solo).ok).toBe(true);
  });

  it('is thrown away when it turns one photographer into a team', () => {
    const team = checkCopy(
      written({
        heroText: 'We are a portrait studio by the sea.',
        closingHeading: 'Get in touch with us',
      }),
      solo,
    );
    expect(team).toEqual({ ok: false, problems: ['voice:we'] });
    // One word is enough: "our" in a single service's text.
    const slip = checkCopy(
      written({ services: [{ name: 'Portrait sittings', text: 'In our studio, in daylight.' }] }),
      solo,
    );
    expect(slip).toEqual({ ok: false, problems: ['voice:we'] });
  });

  it('is thrown away when it turns a team into one person', () => {
    const team: CopyInput = {
      ...solo,
      about: ['We photograph people in our studio by the sea.'],
      services: [{ name: 'Portrait sittings', summary: '' }],
    };
    expect(checkCopy(written(), team)).toEqual({ ok: false, problems: ['voice:i'] });
  });

  it('is not held to a person the site never chose', () => {
    const neither: CopyInput = {
      ...solo,
      about: ['Portraits in daylight, by appointment.'],
      services: [{ name: 'Portrait sittings', summary: '' }],
    };
    expect(checkCopy(written(), neither).ok).toBe(true);
    expect(checkCopy(written({ heroText: 'We photograph people.' }), neither).ok).toBe(true);
  });
});
