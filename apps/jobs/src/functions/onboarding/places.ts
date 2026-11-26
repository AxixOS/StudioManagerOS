/**
 * A studio's Google rating, for its preview (kickoff: "Found your Google
 * rating — 4.8 from 120 reviews").
 *
 * Google is asked for the studio by name. Its answer counts only if the place
 * it names has the same website as the one being read: a rating is a claim
 * about a business, and a studio must never be shown another studio's. No
 * match is "not found", and that is what the studio is told.
 *
 * The platform's key pays for this while a preview is built, and for nothing
 * else. Without a key nothing is looked up, and the feed says so.
 */
import { z } from 'zod';
import type { Fetcher } from '../../outbound/fetcher.ts';

export interface PlacesConfig {
  /** `https://places.googleapis.com`, or the stand-in on this machine. */
  baseUrl: string;
  apiKey: string;
  /**
   * `true`: this is the stand-in, which knows the invented studios on this
   * machine and nobody else. It is never asked about a real website: it would
   * answer "no such place", and that would be told as Google's answer.
   */
  standIn?: boolean;
}

const onThisMachine = (address: string): boolean => {
  if (!URL.canParse(address)) return false;
  const { hostname } = new URL(address);
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1';
};

export type RatingLookup =
  | { found: true; value: number; count: number }
  | { found: false; reason: 'not_looked_up' | 'not_found' };

const answerSchema = z.object({
  places: z
    .array(
      z.object({
        websiteUri: z.string().optional(),
        rating: z.number().min(1).max(5).optional(),
        userRatingCount: z.number().int().min(1).optional(),
      }),
    )
    .optional(),
});

const siteOf = (address: string): string | undefined =>
  URL.canParse(address) ? new URL(address).hostname.toLowerCase().replace(/^www\./, '') : undefined;

export async function findRating(
  fetcher: Fetcher,
  config: PlacesConfig | null,
  studio: { name: string | null; place: string | null; website: string },
): Promise<RatingLookup> {
  if (config === null || studio.name === null) return { found: false, reason: 'not_looked_up' };
  if (config.standIn === true && !onThisMachine(studio.website)) {
    return { found: false, reason: 'not_looked_up' };
  }
  let answer;
  try {
    const response = await fetcher.request({
      url: `${config.baseUrl}/v1/places:searchText`,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': config.apiKey,
        // Only what is used is asked for: Google bills by the fields in this list.
        'x-goog-fieldmask': 'places.websiteUri,places.rating,places.userRatingCount',
      },
      body: JSON.stringify({ textQuery: [studio.name, studio.place].filter(Boolean).join(' ') }),
      maxBytes: 200_000,
      timeoutMs: 8000,
    });
    if (response.status !== 200) return { found: false, reason: 'not_found' };
    answer = answerSchema.safeParse(JSON.parse(response.body.toString('utf8')));
  } catch {
    // A rating is a nice thing to have. Its lookup failing must not stop a preview.
    return { found: false, reason: 'not_found' };
  }
  if (!answer.success) return { found: false, reason: 'not_found' };

  const own = siteOf(studio.website);
  const place = (answer.data.places ?? []).find(
    (candidate) => candidate.websiteUri !== undefined && siteOf(candidate.websiteUri) === own,
  );
  if (place?.rating === undefined || place.userRatingCount === undefined) {
    return { found: false, reason: 'not_found' };
  }
  return { found: true, value: Math.round(place.rating * 10) / 10, count: place.userRatingCount };
}
