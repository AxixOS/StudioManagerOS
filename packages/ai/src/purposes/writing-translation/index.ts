import { translationInputSchema, translationOutputSchema } from '@studio/core/writing';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v1.ts';
import { translateByGlossary } from './stand-in.ts';

/**
 * Translates one page's texts into the site's other language, as a draft the
 * person applies to the page in that language (ADR 0061). Only the studio's
 * own words are sent: a block of reviews never is. Paid from the monthly
 * allowance (plan decision 31).
 */
export const writeTranslation = definePurpose({
  name: 'writing.translation',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  // Saying the same thing in another language: little to reason about, and every unit is checked.
  effort: 'low',
  maxOutputTokens: 16000,
  promptVersion: 1,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: translationInputSchema,
  output: translationOutputSchema,
  message: (input) => JSON.stringify(input, null, 2),
  standIn: translateByGlossary,
});
