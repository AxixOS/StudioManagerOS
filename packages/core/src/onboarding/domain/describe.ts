/**
 * A description a model drafts for a photograph that the studio's old website
 * did not describe (plan decision 8c). What goes in, what must come out, and
 * the guard every draft passes before anybody sees it.
 *
 * A draft is a suggestion. It is kept beside the photograph and never stands
 * in for its description: the studio uses it, changes it or writes its own.
 */
import { z } from 'zod';
import { altSchema } from '../../site/domain/media.ts';

/** The picture formats a model reads, as onboarding stores them. */
export const DESCRIBE_MEDIA_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const;

export const describeInputSchema = z.strictObject({
  /** The language the description is written in: the studio's. */
  locale: z.enum(['de', 'en']),
  /** The photograph, as one of the sizes the pipeline made. */
  picture: z.strictObject({
    mediaType: z.enum(DESCRIBE_MEDIA_TYPES),
    // A model takes up to five megabytes of picture; base64 makes that a third longer.
    base64: z.string().max(7_000_000),
  }),
});
export type DescribeInput = z.infer<typeof describeInputSchema>;

/** What a model answers: one description, or none when it cannot tell what the photograph shows. */
export const describeOutputSchema = z.strictObject({
  description: z.string().max(400).nullable(),
});
export type DescribeOutput = z.infer<typeof describeOutputSchema>;

/**
 * Words a description never starts with. A screen reader says "image" by
 * itself, and "a photo of" says nothing about the photo.
 */
const FILLER =
  /^(an?\s+)?(image|picture|photo|photograph|foto|fotografie|bild|aufnahme)\b|^(ein|eine)\s+(foto|bild|fotografie|aufnahme)\b|^(this|dieses|dieses?\s+bild)\b/i;

export type DescriptionProblem =
  'empty' | 'too_long' | 'starts_with_filler' | 'not_one_line' | 'names_an_address';

/**
 * Whether a drafted description may be shown to the studio as a suggestion,
 * and in which form: trimmed, one line, as a description is stored.
 */
export function checkDescription(
  text: string | null,
): { ok: true; description: string } | { ok: false; problem: DescriptionProblem } {
  const trimmed = (text ?? '').trim();
  if (trimmed === '') return { ok: false, problem: 'empty' };
  if (/[\r\n]/.test(trimmed)) return { ok: false, problem: 'not_one_line' };
  // A link or an address in a description could only have been made up, or copied from a sign.
  if (/https?:\/\/|www\.|@[\w-]+\.\w/i.test(trimmed))
    return { ok: false, problem: 'names_an_address' };
  if (FILLER.test(trimmed)) return { ok: false, problem: 'starts_with_filler' };
  // A description ends without the full stop of a sentence, as the library's own do.
  const description = trimmed.replace(/\.$/, '');
  if (!altSchema.safeParse(description).success) return { ok: false, problem: 'too_long' };
  return { ok: true, description };
}
