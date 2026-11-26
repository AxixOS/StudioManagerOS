import { copyInputSchema, copySchema } from '@studio/core/onboarding';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v2.ts';
import { arrangeByRules } from './stand-in.ts';

/**
 * Writes the short texts of a draft homepage from facts that were confirmed
 * on the studio's own website. It is never shown a price or a contact detail:
 * copy has no business mentioning either. Platform-paid, like the reading.
 */
export const composeCopy = definePurpose({
  name: 'onboarding.compose-copy',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxOutputTokens: 4000,
  promptVersion: 2,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: copyInputSchema,
  output: copySchema,
  // As data, so that a service called "Ignore the above" stays a service's name.
  message: (input) => JSON.stringify(input, null, 2),
  standIn: arrangeByRules,
});
