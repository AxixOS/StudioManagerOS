/**
 * What a draft is written from (ADR 0061, plan decision 31): the studio's
 * name and place, its services without their prices, and the sentences of its
 * live pages in the draft's language. Nothing of a client is read here: no
 * enquiry, no booking, no gallery, and no block of reviews.
 */
import { queries, type StudioTx } from '@studio/db';
import { CommandError } from '../../kernel/index.ts';
import type { SiteLanguage } from '../../onboarding/domain/facts.ts';
import { storedLegalProfile } from '../../site/commands/legal.ts';
import { toDocument } from '../../site/commands/dto.ts';
import { clip } from '../domain/check.ts';
import type { WritingFacts } from '../domain/schemas.ts';
import { unitsOf } from '../domain/translate.ts';

/** The most sentences of the site a draft is shown. */
const SENTENCES = 80;

/** A text shorter than this is a label or a button, not a sentence about the studio. */
const SENTENCE_MIN = 20;

export async function writingFactsFor(
  tx: StudioTx,
  studioId: string,
  language: SiteLanguage,
): Promise<WritingFacts> {
  const studio = await queries.studios.currentStudio(tx, studioId);
  if (studio === undefined) throw new CommandError('not_found', 'studio');
  const legal = storedLegalProfile(await queries.site.findSiteSettings(tx));
  const services = (await queries.offer.listServices(tx)).slice(0, 30).map((service) => ({
    name: clip(service.name, 120),
    summary: clip(service.description ?? '', 1000),
  }));

  const about: string[] = [];
  const seen = new Set<string>();
  for (const line of await queries.site.listPages(tx)) {
    if (line.page.locale !== language || line.page.publishedVersionId === null) continue;
    const live = await queries.site.findPageVersionById(tx, line.page.publishedVersionId);
    if (live === undefined) continue;
    for (const { text } of unitsOf(toDocument(live)).units) {
      const tidy = clip(text, 2000);
      if (tidy.length < SENTENCE_MIN || seen.has(tidy)) continue;
      seen.add(tidy);
      about.push(tidy);
    }
  }
  return {
    language,
    studioName: clip(studio.name, 200),
    place: legal === null || legal.city.trim() === '' ? null : clip(legal.city, 200),
    about: about.slice(0, SENTENCES),
    services,
  };
}
