import { describeInputSchema, describeOutputSchema } from '@studio/core/onboarding';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v1.ts';
import { describeByRule } from './stand-in.ts';

/**
 * Drafts a description for a photograph that a studio's old website did not
 * describe (plan decision 8c). Platform-paid, inside the onboarding budget:
 * it is part of bringing a studio's website over.
 *
 * The photograph may show the studio's clients. Matt approved sending these
 * photographs, and only these: the ones onboarding brought over from the
 * studio's own public website. What comes back is a suggestion the studio
 * uses, changes or replaces; it never stands in for a description by itself.
 */
export const describePhotograph = definePurpose({
  name: 'onboarding.describe-photograph',
  payers: ['platform'],
  personalData: { approvedBy: 'Matt', on: '2026-11-17', decision: 'plan decision 8c' },
  model: 'claude-opus-5-5',
  // Looking and saying what is there: no deep reasoning, and the answer is checked afterwards.
  effort: 'low',
  maxOutputTokens: 1000,
  promptVersion: 1,
  usesBrief: false,
  instructions: INSTRUCTIONS,
  input: describeInputSchema,
  output: describeOutputSchema,
  message: ({ locale }) => `Language: ${locale}`,
  pictures: ({ picture }) => [picture],
  standIn: describeByRule,
});
