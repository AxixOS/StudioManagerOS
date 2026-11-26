import { describe, expect, it } from 'vitest';
import { checkDescription } from './describe.ts';

describe('a drafted description', () => {
  it('is kept, trimmed and without a closing full stop, when it says what the photograph shows', () => {
    expect(checkDescription('  Two children run laughing across a meadow.  ')).toEqual({
      ok: true,
      description: 'Two children run laughing across a meadow',
    });
    expect(checkDescription('Ein Paar lacht vor einem hellen Hintergrund')).toEqual({
      ok: true,
      description: 'Ein Paar lacht vor einem hellen Hintergrund',
    });
  });

  it('is nothing when the model could not tell, or wrote nothing', () => {
    expect(checkDescription(null)).toEqual({ ok: false, problem: 'empty' });
    expect(checkDescription('   ')).toEqual({ ok: false, problem: 'empty' });
  });

  it('does not start by saying it is a picture', () => {
    for (const filler of [
      'A photo of a dog on a beach',
      'Image of a dog on a beach',
      'Photograph showing a dog',
      'Ein Foto von einem Hund',
      'Bild eines Hundes am Strand',
      'This shows a dog',
    ]) {
      expect(checkDescription(filler), filler).toEqual({
        ok: false,
        problem: 'starts_with_filler',
      });
    }
    // A word that only begins like one is fine.
    expect(checkDescription('Photographer and bride share a laugh')).toMatchObject({ ok: true });
  });

  it('is one line, names no address, and fits where a description is kept', () => {
    expect(checkDescription('A dog\non a beach')).toEqual({ ok: false, problem: 'not_one_line' });
    expect(checkDescription('A sign reading www.example.com')).toEqual({
      ok: false,
      problem: 'names_an_address',
    });
    expect(checkDescription('A dog '.repeat(40))).toEqual({ ok: false, problem: 'too_long' });
  });
});
