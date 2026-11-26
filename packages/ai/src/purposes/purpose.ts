/**
 * A purpose: one named thing a model is asked to do (ADR 0015). Nothing calls
 * a model without one. It carries who may pay, which model and how much
 * effort, the prompt in a numbered version, and the shapes of what goes in
 * and what must come out.
 */
import type { z } from 'zod';
import type { Effort, ModelPicture } from '../model.ts';

export type Payer = 'platform' | 'studio';

export interface Purpose<Input extends z.ZodType, Output extends z.ZodType> {
  /** `<feature>.<what-it-does>`. */
  name: string;
  /** Who may pay for a call. "The platform pays to show, the studio pays to use." */
  payers: readonly Payer[];
  /**
   * `false`: only a business's own public content goes in. A purpose that
   * needs a person's data must say so here, naming Matt's approval: who, when,
   * and the plan decision it was given in.
   */
  personalData: false | { approvedBy: 'Matt'; on: string; decision: string };
  model: string;
  effort: Effort;
  maxOutputTokens: number;
  /** The edition of `instructions`. Changing the prompt means a new number and a run of the evals. */
  promptVersion: number;
  /** Whether the shared copy brief goes in front. */
  usesBrief: boolean;
  instructions: string;
  input: Input;
  output: Output;
  /** The input as the message the model reads. */
  message: (input: z.output<Input>) => string;
  /** The pictures the model is shown with the message. Left out: none. */
  pictures?: (input: z.output<Input>) => readonly ModelPicture[];
  /** What the stand-in answers for this input: fixed rules, no model. */
  standIn: (input: z.output<Input>) => z.input<Output>;
}

export const definePurpose = <Input extends z.ZodType, Output extends z.ZodType>(
  purpose: Purpose<Input, Output>,
): Purpose<Input, Output> => Object.freeze(purpose);
