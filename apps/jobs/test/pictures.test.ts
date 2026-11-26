/**
 * What counts as a site's description of a photograph. A photograph goes on a
 * page only with one, so words that describe nothing must not count.
 */
import { describe, expect, it } from 'vitest';
import { describedBy } from '../src/functions/onboarding/pictures.ts';

describe('what a site says a photograph shows', () => {
  it('is its description, when the site gave it one of its own', () => {
    const all = [
      'Eine Familie lacht auf einer Sommerwiese',
      'Ein Neugeborenes schläft auf einer weichen Decke',
      '',
    ];
    expect(describedBy('  Eine Familie lacht   auf einer Sommerwiese ', all)).toBe(
      'Eine Familie lacht auf einer Sommerwiese',
    );
  });

  it('is nothing when it is one or two words: a name of a file, a label', () => {
    expect(describedBy('Vorschau', ['Vorschau'])).toBeNull();
    expect(describedBy('Studio Lichtwerk', ['Studio Lichtwerk'])).toBeNull();
    expect(describedBy('', [''])).toBeNull();
  });

  it('is nothing when the same words stand on picture after picture', () => {
    // The first real website put the photographer's name on all forty of its photographs.
    const name = 'Wren Portraits Seaford';
    const all = [name, name, 'wren  portraits seaford', 'A sitter by the window in daylight'];
    expect(describedBy(name, all)).toBeNull();
    // The one photograph that was described keeps its description.
    expect(describedBy('A sitter by the window in daylight', all)).toBe(
      'A sitter by the window in daylight',
    );
  });

  it('is kept when two photographs happen to share it: twice is not a slogan', () => {
    const all = ['A family on the beach', 'A family on the beach', 'A baby asleep on a blanket'];
    expect(describedBy('A family on the beach', all)).toBe('A family on the beach');
  });
});
