/**
 * Brings photographs over from a studio's old website into its library
 * (kickoff: images from the crawl; the old system's rule: copied into the
 * studio's own storage, never shown from the old address).
 *
 * Each one goes the way an upload goes: recorded through the upload commands,
 * put into the private bucket, and handed to the image job, which makes the
 * sizes and strips what a camera wrote. Nothing here is a second pipeline.
 *
 * What is taken:
 *   - JPEG, PNG or WebP of at least 500 by 350 pixels and not more than three
 *     times as wide as tall (or as tall as wide). The old system once nearly
 *     published a bank's logo as a studio's photography.
 *   - with the description the old site gave it, if it gave one: three words
 *     or more, and not the same words on picture after picture. The first real
 *     website put the photographer's name on every photograph, which says
 *     what none of them shows. A photograph without a description is still
 *     taken, into the library; it cannot go on a page until somebody says what
 *     it shows.
 */
import { commands } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { READER } from '@studio/core/onboarding';
import sharp from 'sharp';
import type { Container } from '../../container.ts';
import type { PictureCandidate } from './html.ts';

type Deps = Pick<Container, 'kernel' | 'storage' | 'fetcher'>;

export interface Imported {
  /** Photographs found on the pages. */
  found: number;
  /** Those that are now in the library. */
  assetIds: string[];
  /** Of those, how many came with a description. */
  described: number;
}

const MIN_WIDTH = 500;
const MIN_HEIGHT = 350;
const MAX_ASPECT = 3;
const MAX_BYTES = 15 * 1024 * 1024;
const TYPES = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** How many pictures of one site may carry the same words before the words describe none of them. */
const SAME_WORDS_ON = 3;

const sameWords = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * What the old site says one picture shows, or nothing. `all` is what it says
 * about every picture it has: words that stand on three or more of them are a
 * name or a slogan, not a description.
 */
export function describedBy(alt: string, all: readonly string[]): string | null {
  const words = alt.trim().replace(/\s+/g, ' ');
  if (words.split(' ').length < 3) return null;
  const shared = all.filter((other) => sameWords(other) === sameWords(words)).length;
  return shared >= SAME_WORDS_ON ? null : words;
}

const nameOf = (address: string, extension: string): string => {
  const last = decodeURIComponent(new URL(address).pathname.split('/').at(-1) ?? '')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/\.[a-z0-9]+$/i, '')
    .slice(0, 80);
  return `${last === '' ? 'photograph' : last}.${extension}`;
};

export async function importPictures(
  c: Deps,
  jobs: SystemActor,
  candidates: readonly PictureCandidate[],
): Promise<Imported> {
  const assetIds: string[] = [];
  let described = 0;
  const everyAlt = candidates.map((candidate) => candidate.alt);
  for (const candidate of candidates) {
    if (assetIds.length >= READER.maxPictures) break;
    let body: Buffer;
    let format: keyof typeof TYPES;
    try {
      const response = await c.fetcher.request({
        url: candidate.url,
        maxBytes: MAX_BYTES,
        timeoutMs: 15_000,
      });
      if (response.status !== 200) continue;
      body = response.body;
      // What the file is, is read from the file. Its address and its announced type are only claims.
      const facts = await sharp(body, { failOn: 'error' }).metadata();
      const turned = (facts.orientation ?? 1) >= 5;
      const width = turned ? facts.height : facts.width;
      const height = turned ? facts.width : facts.height;
      if (facts.format !== 'jpeg' && facts.format !== 'png' && facts.format !== 'webp') continue;
      if (width < MIN_WIDTH || height < MIN_HEIGHT) continue;
      if (Math.max(width / height, height / width) > MAX_ASPECT) continue;
      format = facts.format;
    } catch {
      // Not fetched, or not a picture: one photograph less, and the run goes on.
      continue;
    }

    const alt = describedBy(candidate.alt, everyAlt);
    const begun = await c.kernel.run(
      commands.asset.beginUpload,
      {
        fileName: nameOf(candidate.url, format === 'jpeg' ? 'jpg' : format),
        contentType: TYPES[format],
        byteSize: body.length,
        alt,
      },
      jobs,
    );
    if (begun.status !== 'done') throw new Error('Recording an upload must not need approval.');
    // A file this small goes in one piece. `partSize` is only set from 16 MiB, above the limit here.
    await c.storage.put({
      bucket: 'originals',
      key: begun.output.key,
      body,
      contentType: TYPES[format],
    });
    await c.kernel.run(
      commands.asset.completeUpload,
      { assetId: begun.output.assetId, multipart: null },
      jobs,
    );
    assetIds.push(begun.output.assetId);
    if (alt !== null) described += 1;
  }
  return { found: candidates.length, assetIds, described };
}
