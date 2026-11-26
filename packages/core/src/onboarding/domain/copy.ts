/**
 * The words a model writes for a draft site, and the second guard: what
 * written copy must not contain.
 *
 * Extraction copies from the pages; this step writes new sentences from the
 * confirmed facts. New sentences cannot be held against the pages word for
 * word, so the guard looks for what does the damage:
 *
 *   - a number the facts do not contain, a claim of standing they do not make,
 *     a testimonial, or another person than the site speaks in: the one guard
 *     for written copy (`inventions`, ADR 0061)
 *
 * Copy that fails is not repaired. It is thrown away, and the draft is built
 * from the site's own sentences instead.
 */
import { z } from 'zod';
import { flat } from './confirm.ts';
import { SITE_LANGUAGES, type SiteFacts } from './facts.ts';
import { inventions } from '../../writing/domain/guard.ts';

export const copyInputSchema = z.strictObject({
  language: z.enum(SITE_LANGUAGES),
  studioName: z.string(),
  place: z.string().nullable(),
  /** What the site says about the studio, in its own words. */
  about: z.array(z.string()),
  services: z.array(z.strictObject({ name: z.string(), summary: z.string() })),
});
export type CopyInput = z.infer<typeof copyInputSchema>;

/** What the model is asked for. Lengths are enforced by `checkCopy`, as in `facts.ts`. */
export const copySchema = z.strictObject({
  heroHeading: z.string(),
  heroText: z.string(),
  servicesHeading: z.string(),
  /** One short text per service, under the service's own name. */
  services: z.array(z.strictObject({ name: z.string(), text: z.string() })),
  aboutHeading: z.string().nullable(),
  aboutText: z.string().nullable(),
  closingHeading: z.string(),
  closingText: z.string().nullable(),
  /** One sentence for search results. */
  searchDescription: z.string(),
});
export type WrittenCopy = z.infer<typeof copySchema>;

/** Copy that passed the guard, cut to what a block can hold. */
export interface SiteCopy {
  heroHeading: string;
  heroText: string;
  servicesHeading: string;
  /** By the service's name as the facts spell it. */
  services: ReadonlyMap<string, string>;
  about: { heading: string; text: string } | null;
  closing: { heading: string; text: string | null };
  searchDescription: string;
}

export function copyInputFrom(facts: SiteFacts, studioName: string): CopyInput {
  return {
    language: facts.language,
    studioName: facts.studioName ?? studioName,
    place: facts.place,
    about: facts.about,
    services: facts.services.map(({ name, summary }) => ({ name, summary })),
  };
}

const clip = (text: string, max: number): string => {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= max ? tidy : `${tidy.slice(0, max - 1).trimEnd()}…`;
};

export type CopyCheck = { ok: true; copy: SiteCopy } | { ok: false; problems: string[] };

/** Holds written copy against the facts it was written from. See the head of this file. */
export function checkCopy(written: WrittenCopy, input: CopyInput): CopyCheck {
  const texts = [
    written.heroHeading,
    written.heroText,
    written.servicesHeading,
    ...written.services.map((service) => service.text),
    written.aboutHeading ?? '',
    written.aboutText ?? '',
    written.closingHeading,
    written.closingText ?? '',
    written.searchDescription,
  ];
  // The one guard for written copy (ADR 0061), the same the studio's AI drafts are held to.
  const problems = new Set(
    inventions({
      texts,
      known: [
        input.studioName,
        input.place ?? '',
        ...input.about,
        ...input.services.flatMap((service) => [service.name, service.summary]),
      ],
      language: input.language,
      voiceFrom: [...input.about, ...input.services.map((service) => service.summary)],
    }),
  );
  if (written.heroHeading.trim() === '' || written.heroText.trim() === '') problems.add('empty');
  if (problems.size > 0) return { ok: false, problems: [...problems].sort() };

  // A text is kept only under a service the facts name. One for an unknown service is dropped.
  const byName = new Map(input.services.map((service) => [flat(service.name), service.name]));
  const services = new Map<string, string>();
  for (const { name, text } of written.services) {
    const spelled = byName.get(flat(name));
    if (spelled !== undefined && text.trim() !== '') services.set(spelled, clip(text, 400));
  }
  const aboutText = written.aboutText?.trim() ?? '';
  return {
    ok: true,
    copy: {
      heroHeading: clip(written.heroHeading, 120),
      heroText: clip(written.heroText, 400),
      servicesHeading: clip(written.servicesHeading, 120) || input.studioName,
      services,
      about:
        aboutText === ''
          ? null
          : { heading: clip(written.aboutHeading ?? '', 120), text: clip(aboutText, 1200) },
      closing: {
        heading: clip(written.closingHeading, 120),
        text: written.closingText === null ? null : clip(written.closingText, 400) || null,
      },
      searchDescription: clip(written.searchDescription, 200),
    },
  };
}
