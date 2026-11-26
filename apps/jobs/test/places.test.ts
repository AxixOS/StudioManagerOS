/**
 * The Google rating of a studio: whose it is, and what is said when there is
 * none. A rating is a claim about a business, so the wrong one is worse than
 * none, and "Google has no such place" is only said when Google was asked.
 */
import { describe, expect, it } from 'vitest';
import { findRating, type PlacesConfig } from '../src/functions/onboarding/places.ts';
import type { Fetcher } from '../src/outbound/fetcher.ts';

const GOOGLE: PlacesConfig = { baseUrl: 'https://places.example', apiKey: 'test-key' };
const STAND_IN: PlacesConfig = {
  baseUrl: 'http://places.localhost:3020',
  apiKey: 'stand-in',
  standIn: true,
};
const studio = {
  name: 'Lichtwerk Fotostudio',
  place: 'Beispielstadt',
  website: 'https://www.lichtwerk.example/',
};

/** A fetcher that answers every request the same way, and remembers what it was asked. */
function answering(places: unknown): Fetcher & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    request: (request) => {
      asked.push(request.url);
      return Promise.resolve({
        url: request.url,
        status: 200,
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({ places })),
      });
    },
    close: () => Promise.resolve(),
  };
}

describe('a studio’s Google rating', () => {
  it('is the rating of the place that has the studio’s own website', async () => {
    const fetcher = answering([
      { websiteUri: 'https://anderes-studio.example/', rating: 3.1, userRatingCount: 9 },
      { websiteUri: 'https://lichtwerk.example/start', rating: 4.84, userRatingCount: 120 },
    ]);
    expect(await findRating(fetcher, GOOGLE, studio)).toEqual({
      found: true,
      value: 4.8,
      count: 120,
    });
  });

  it('is never another studio’s: a place with a different website is no match', async () => {
    const fetcher = answering([
      { websiteUri: 'https://anderes-studio.example/', rating: 5, userRatingCount: 300 },
    ]);
    expect(await findRating(fetcher, GOOGLE, studio)).toEqual({
      found: false,
      reason: 'not_found',
    });
  });

  it('is not looked up without a key, or for a site that does not say what the studio is called', async () => {
    const fetcher = answering([]);
    expect(await findRating(fetcher, null, studio)).toEqual({
      found: false,
      reason: 'not_looked_up',
    });
    expect(await findRating(fetcher, GOOGLE, { ...studio, name: null })).toEqual({
      found: false,
      reason: 'not_looked_up',
    });
    expect(fetcher.asked).toEqual([]);
  });

  it('is not asked of the stand-in for a real website: "no such place" would be told as Google’s answer', async () => {
    const fetcher = answering([]);
    expect(await findRating(fetcher, STAND_IN, studio)).toEqual({
      found: false,
      reason: 'not_looked_up',
    });
    expect(fetcher.asked).toEqual([]);
    // The invented studios on this machine are what the stand-in is for.
    const invented = { ...studio, website: 'http://lichtwerk.localhost:3020/' };
    const local = answering([
      { websiteUri: 'http://lichtwerk.localhost:3020/', rating: 4.8, userRatingCount: 120 },
    ]);
    expect(await findRating(local, STAND_IN, invented)).toMatchObject({ found: true });
    expect(local.asked).toHaveLength(1);
  });

  it('is "not found" when the lookup itself fails: a rating must not stop a preview', async () => {
    const failing: Fetcher = {
      request: () => Promise.reject(new Error('no route')),
      close: () => Promise.resolve(),
    };
    expect(await findRating(failing, GOOGLE, studio)).toEqual({
      found: false,
      reason: 'not_found',
    });
  });
});
