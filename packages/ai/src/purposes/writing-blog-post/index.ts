import { composeInputSchema, postOutputSchema } from '@studio/core/writing';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v1.ts';
import { writePostByRules } from './stand-in.ts';

/**
 * Writes a blog post from a brief (ADR 0061). Public content and the brief
 * only, never a client's story; paid from the monthly allowance (plan
 * decision 31).
 */
export const writeBlogPost = definePurpose({
  name: 'writing.blog-post',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxOutputTokens: 6000,
  promptVersion: 1,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: composeInputSchema,
  output: postOutputSchema,
  message: (input) => JSON.stringify(input, null, 2),
  standIn: writePostByRules,
});
