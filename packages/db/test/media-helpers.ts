/** What the tests about uploaded files share: a file to insert, and one that is ready. */
import { randomBytes, randomUUID } from 'node:crypto';
import { queries, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';

const A = demoStudios.a;

export const NOW = new Date('2026-11-14T12:00:00Z');
export const token = (): string => randomBytes(16).toString('hex');

export const newAsset = (studioId: string, overrides: Partial<queries.media.NewAsset> = {}) => {
  const id = randomUUID();
  return {
    id,
    studioId,
    publicId: token(),
    fileName: 'studio-window.jpg',
    contentType: 'image/jpeg',
    byteSize: 2_400_000,
    originalKey: `studios/${studioId}/assets/${id}/original`,
    createdByType: 'user',
    createdById: demoPeople.ownerA.id,
    ...overrides,
  };
};

export const processed: queries.media.Processed = {
  width: 3000,
  height: 2000,
  blur: 'data:image/webp;base64,AAAA',
  variants: [{ format: 'webp', width: 960, height: 640, byteSize: 40_000 }],
  pipelineVersion: 1,
};

/** A file of studio A that arrived and was processed. */
export async function readyAssetIn(db: Database): Promise<queries.media.Asset> {
  return db.withStudio(A.id, async (tx) => {
    const asset = await queries.media.insertAsset(tx, newAsset(A.id));
    await queries.media.markUploaded(tx, asset.id, null, NOW);
    return (await queries.media.recordProcessed(
      tx,
      asset.id,
      processed,
      NOW,
    )) as queries.media.Asset;
  });
}
