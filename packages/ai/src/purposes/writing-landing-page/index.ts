import { composeInputSchema, landingOutputSchema } from '@studio/core/writing';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v1.ts';
import { writeLandingByRules } from './stand-in.ts';

/**
 * Writes a landing page from a brief (ADR 0061): an opening, its sections and
 * a search description. Public content and the brief only; paid from the
 * monthly allowance (plan decision 31).
 */
export const writeLandingPage = definePurpose({
  name: 'writing.landing-page',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxOutputTokens: 4000,
  promptVersion: 1,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: composeInputSchema,
  output: landingOutputSchema,
  message: (input) => JSON.stringify(input, null, 2),
  standIn: writeLandingByRules,
});
