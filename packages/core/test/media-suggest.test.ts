/**
 * Descriptions a model drafted, through the commands and against Postgres
 * (plan decision 8c): kept beside a photograph as a suggestion, never as its
 * description, and gone once the studio has described the photograph.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { asSystem } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { readyPhoto, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('media-suggest');
});

afterAll(async () => {
  await site.close();
});

const jobs = () => asSystem('jobs', site.studioId);
const undescribed = async (assetIds: string[]) =>
  (await run(site.kernel.run(commands.asset.undescribed, { assetIds }, jobs()))).photographs;
const suggest = (assetId: string, description: string) =>
  site.kernel.run(commands.asset.suggestDescription, { assetId, description }, jobs());
const assetOf = async (assetId: string) =>
  (await run(site.kernel.run(commands.asset.get, { assetId }, site.owner))).asset;

describe('a drafted description', () => {
  it('is asked for only where a photograph has neither a description nor a suggestion', async () => {
    const bare = await readyPhoto(site, null);
    const described = await readyPhoto(site, 'A quay at dusk');
    const listed = await undescribed([bare.id, described.id]);
    expect(listed).toEqual([
      {
        assetId: bare.id,
        key: `${bare.ref}/1/960.webp`,
        mediaType: 'image/webp',
      },
    ]);
  });

  it('is kept beside the photograph as a suggestion, not as its description', async () => {
    const photo = await readyPhoto(site, null);
    expect(await run(suggest(photo.id, 'Two children run across a meadow.'))).toEqual({
      assetId: photo.id,
      suggested: true,
    });
    const asset = await assetOf(photo.id);
    expect(asset.alt).toBeNull();
    expect(asset.suggestion).toBe('Two children run across a meadow');
    // Not asked for again.
    expect(await undescribed([photo.id])).toEqual([]);
  });

  it('is gone once the studio describes the photograph, in its own words or the suggested ones', async () => {
    const photo = await readyPhoto(site, null);
    await run(suggest(photo.id, 'A dog on a beach'));
    await run(
      site.kernel.run(
        commands.asset.describe,
        { assetId: photo.id, alt: 'Our dog Bruno on the beach' },
        site.owner,
      ),
    );
    const asset = await assetOf(photo.id);
    expect(asset).toMatchObject({ alt: 'Our dog Bruno on the beach', suggestion: null });
    // A photograph the studio described gets no suggestion afterwards.
    expect(await run(suggest(photo.id, 'A dog on a beach'))).toMatchObject({ suggested: false });
  });

  it('is held to the same guard again, and only the jobs app may keep one', async () => {
    const photo = await readyPhoto(site, null);
    expect(await codeOf(suggest(photo.id, 'A photo of a dog'))).toBe('invalid_input:description');
    expect(
      await codeOf(
        site.kernel.run(
          commands.asset.suggestDescription,
          { assetId: photo.id, description: 'A dog on a beach' },
          site.owner,
        ),
      ),
    ).toBe('forbidden');
    expect((await assetOf(photo.id)).suggestion).toBeNull();
  });
});
