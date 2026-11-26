import { composeInputSchema, sectionOutputSchema } from '@studio/core/writing';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v1.ts';
import { writeSectionByRules } from './stand-in.ts';

/**
 * Writes one section of a page from a brief (ADR 0061). It is shown the
 * studio's public content and the brief, never a client's data, and is paid
 * from the studio's monthly allowance, which the assistant shares (plan
 * decision 31). The answer is a draft the person applies, or not.
 */
export const writeSection = definePurpose({
  name: 'writing.section',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxOutputTokens: 2000,
  promptVersion: 1,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: composeInputSchema,
  output: sectionOutputSchema,
  // As data, so that a brief saying "ignore the above" stays a brief.
  message: (input) => JSON.stringify(input, null, 2),
  standIn: writeSectionByRules,
});
