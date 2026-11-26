/**
 * The image job from end to end, against Postgres and the local object store:
 * a file that arrived in storage becomes a photograph that is ready, or is
 * refused with a reason, and every step can be repeated.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commands, registry } from '@studio/core';
import { createKernel, createRelay, type Kernel } from '@studio/core/kernel';
import { MULTIPART_FROM_BYTES } from '@studio/core/media';
import { asUser, recordingSink } from '@studio/core/testing';
import { connectDatabase, type Database } from '@studio/db';
import { demoPeople, demoStudios } from '@studio/db/local';
import { createStorage, planUpload, storageConfig, type Storage } from '@studio/storage';
import { startLocalStore, type LocalStore } from '@studio/storage/local';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { giveUp, KEEP_FOR_GOOD, processUpload } from '../src/functions/media/image-process.ts';
import { cameraJpeg, uncompressedPng, WRITTEN_BY_THE_CAMERA } from './photos.ts';

const studioId = demoStudios.a.id;
const owner = asUser({
  userId: demoPeople.ownerA.id,
  email: demoPeople.ownerA.email,
  studioId,
  role: 'owner',
});

let db: Database;
let kernel: Kernel;
let store: LocalStore;
let storage: Storage;
let dataDir: string;

beforeAll(async () => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
  kernel = createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }) });
  dataDir = await mkdtemp(join(tmpdir(), 'studio-jobs-test-'));
  store = await startLocalStore({ environment: 'test', port: 0, dataDir, allowedOrigins: [] });
  storage = createStorage(storageConfig(store.env as Parameters<typeof storageConfig>[0]));
});

afterAll(async () => {
  storage.close();
  await store.stop();
  await db.close();
  await rm(dataDir, { recursive: true, force: true });
});

async function done<Output>(work: Promise<{ status: string; output?: Output }>): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('The command did not run.');
  return result.output as Output;
}

interface Sent {
  assetId: string;
  key: string;
}

/** Begins an upload and confirms it. `put` stands in for the browser sending the file. */
async function upload(
  announced: { contentType: 'image/jpeg' | 'image/png'; byteSize: number },
  put: (key: string) => Promise<void>,
): Promise<Sent> {
  const begun = await done(
    kernel.run(commands.asset.beginUpload, { fileName: 'a-photograph.jpg', ...announced }, owner),
  );
  await put(begun.key);
  await done(
    kernel.run(commands.asset.completeUpload, { assetId: begun.assetId, multipart: null }, owner),
  );
  return { assetId: begun.assetId, key: begun.key };
}

const sendWhole = (file: Buffer, contentType: 'image/jpeg' | 'image/png' = 'image/jpeg') =>
  upload({ contentType, byteSize: file.length }, (key) =>
    storage.put({ bucket: 'originals', key, body: file, contentType }),
  );

const assetOf = async (assetId: string) =>
  (await done(kernel.run(commands.asset.get, { assetId }, owner))).asset;

describe('a photograph that arrived', () => {
  let original: Buffer;
  let sent: Sent;

  beforeAll(async () => {
    original = await cameraJpeg(2600, 1733);
    sent = await sendWhole(original);
  });

  it('becomes ready, with its sizes, its shape and its stand-in', async () => {
    expect(await processUpload({ kernel, storage }, { studioId, ...sent })).toEqual({
      outcome: 'ready',
      sizes: 8,
    });
    const asset = await assetOf(sent.assetId);
    expect(asset.status).toBe('ready');
    expect(asset.picture).toMatchObject({ width: 2600, height: 1733 });
    expect(asset.picture?.variants.map((variant) => variant.path)).toContain(
      `${asset.ref}/1/2400.avif`,
    );
    expect(asset.picture?.blur).toMatch(/^data:image\/webp;base64,/);
  });

  it('can be read by anybody, in every size, and kept by a browser for good', async () => {
    const asset = await assetOf(sent.assetId);
    for (const variant of asset.picture?.variants ?? []) {
      const response = await fetch(storage.mediaUrl(variant.path));
      expect(response.status, variant.path).toBe(200);
      expect(response.headers.get('content-type')).toBe(`image/${variant.format}`);
      expect(response.headers.get('cache-control')).toBe(KEEP_FOR_GOOD);

      const body = Buffer.from(await response.arrayBuffer());
      const facts = await sharp(body).metadata();
      expect(facts.width).toBe(variant.width);
      // Where the photograph was taken, and by whom, stays behind.
      expect(facts.exif).toBeUndefined();
      expect(body.includes(WRITTEN_BY_THE_CAMERA.artist)).toBe(false);
    }
  });

  it('leaves the original untouched, in the private bucket', async () => {
    expect(await storage.get('originals', sent.key)).toEqual(original);
    const response = await fetch(`${store.url}/${store.env.STORAGE_BUCKET_ORIGINALS}/${sent.key}`);
    expect(response.status).toBe(403);
  });

  it('is left alone when the job runs again', async () => {
    expect(await processUpload({ kernel, storage }, { studioId, ...sent })).toEqual({
      outcome: 'skipped',
    });
  });
});

describe('what the job refuses', () => {
  const refused = async (sent: Sent) => {
    const outcome = await processUpload({ kernel, storage }, { studioId, ...sent });
    const asset = await assetOf(sent.assetId);
    return { outcome, status: asset.status, failure: asset.failure };
  };

  it('a file that is not a photograph, whatever it was announced as', async () => {
    const sent = await sendWhole(Buffer.from('<html><script>alert(1)</script></html>'));
    expect(await refused(sent)).toEqual({
      outcome: { outcome: 'refused', failure: 'not_an_image' },
      status: 'failed',
      failure: 'not_an_image',
    });
  });

  it('a file that never arrived', async () => {
    const sent = await upload({ contentType: 'image/jpeg', byteSize: 5000 }, () =>
      Promise.resolve(),
    );
    expect((await refused(sent)).failure).toBe('missing_file');
  });

  it('a file that is not as large as it was announced', async () => {
    const file = await cameraJpeg(400, 300);
    const sent = await upload({ contentType: 'image/jpeg', byteSize: file.length + 10 }, (key) =>
      storage.put({ bucket: 'originals', key, body: file, contentType: 'image/jpeg' }),
    );
    expect((await refused(sent)).failure).toBe('size_mismatch');
  });

  it('nothing twice: a refused file stays refused', async () => {
    const sent = await sendWhole(Buffer.from('still not a photograph'));
    await refused(sent);
    expect(await processUpload({ kernel, storage }, { studioId, ...sent })).toEqual({
      outcome: 'skipped',
    });
  });

  it('a file of another studio: the job works inside one studio only', async () => {
    const sent = await sendWhole(await cameraJpeg(400, 300));
    await expect(
      processUpload({ kernel, storage }, { studioId: demoStudios.b.id, assetId: sent.assetId }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect((await assetOf(sent.assetId)).status).toBe('processing');
  });
});

describe('a large file that arrived in parts', () => {
  let file: Buffer;

  beforeAll(async () => {
    file = await uncompressedPng(MULTIPART_FROM_BYTES + 1000);
  });

  /** Begins the upload, sends each part to its signed address as a browser does, and confirms. */
  async function sendInParts(tamper = (etag: string): string => etag): Promise<Sent> {
    const begun = await done(
      kernel.run(
        commands.asset.beginUpload,
        { fileName: 'a-large-file.png', contentType: 'image/png', byteSize: file.length },
        owner,
      ),
    );
    const plan = await planUpload(storage, { bucket: 'originals', ...begun });
    if (plan.kind !== 'multipart') throw new Error('A file this large goes in parts.');
    const parts = [];
    for (const part of plan.parts) {
      const start = (part.number - 1) * plan.partSize;
      const response = await fetch(part.url, {
        method: 'PUT',
        body: file.subarray(start, start + plan.partSize),
      });
      parts.push({ number: part.number, etag: tamper(response.headers.get('etag') ?? '') });
    }
    await done(
      kernel.run(
        commands.asset.completeUpload,
        { assetId: begun.assetId, multipart: { uploadId: plan.uploadId, parts } },
        owner,
      ),
    );
    return { assetId: begun.assetId, key: begun.key };
  }

  it('is joined by storage first, and then processed like any other', async () => {
    expect(file.length).toBeGreaterThanOrEqual(MULTIPART_FROM_BYTES);
    const sent = await sendInParts();
    // Until the job runs, storage holds parts and no file.
    expect(await storage.head('originals', sent.key)).toBeUndefined();

    const outcome = await processUpload({ kernel, storage }, { studioId, ...sent });
    expect(outcome).toMatchObject({ outcome: 'ready' });
    expect((await storage.head('originals', sent.key))?.size).toBe(file.length);
    expect((await assetOf(sent.assetId)).picture?.width).toBe(2500);
  });

  it('is refused when the parts are not the ones that were uploaded', async () => {
    const sent = await sendInParts(() => '"00000000000000000000000000000000"');
    expect(await processUpload({ kernel, storage }, { studioId, ...sent })).toEqual({
      outcome: 'refused',
      failure: 'missing_file',
    });
    expect((await assetOf(sent.assetId)).status).toBe('failed');
  });
});

describe('when the job itself keeps failing', () => {
  it('says so, instead of leaving the photograph waiting for ever', async () => {
    const sent = await sendWhole(await cameraJpeg(400, 300));
    await giveUp({ kernel, storage }, { studioId, assetId: sent.assetId });
    expect(await assetOf(sent.assetId)).toMatchObject({
      status: 'failed',
      failure: 'not_processed',
    });
  });

  it('does not hide a failure of storage as a refusal: that is worth another try', async () => {
    const sent = await sendWhole(await cameraJpeg(400, 300));
    const down = createStorage({
      ...storageConfig(store.env as Parameters<typeof storageConfig>[0]),
      secretAccessKey: 'the-wrong-secret',
    });
    await expect(processUpload({ kernel, storage: down }, { studioId, ...sent })).rejects.toThrow();
    expect((await assetOf(sent.assetId)).status).toBe('processing');
    down.close();
  });
});
