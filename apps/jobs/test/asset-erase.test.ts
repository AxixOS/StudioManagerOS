/**
 * Erasing a photograph for good, from end to end, against Postgres and the
 * local object store (ADR 0035): the original and every size leave storage,
 * and only then is the photograph forgotten. A photograph that is staying is
 * never touched, and every step can be repeated.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commands, registry } from '@studio/core';
import { createKernel, createRelay, type Kernel } from '@studio/core/kernel';
import { KEEP_REMOVED_DAYS } from '@studio/core/media';
import { asUser, recordingSink } from '@studio/core/testing';
import { connectDatabase, type Database } from '@studio/db';
import { demoPeople, demoStudios } from '@studio/db/local';
import { createStorage, storageConfig, type Storage } from '@studio/storage';
import { startLocalStore, type LocalStore } from '@studio/storage/local';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { eraseFiles, expireEverywhere } from '../src/functions/media/asset-erase.ts';
import { processUpload } from '../src/functions/media/image-process.ts';
import { cameraJpeg } from './photos.ts';

const studioId = demoStudios.b.id;
const owner = asUser({
  userId: demoPeople.ownerB.id,
  email: demoPeople.ownerB.email,
  studioId,
  role: 'owner',
});
const DAY = 24 * 60 * 60 * 1000;

let db: Database;
let kernel: Kernel;
let store: LocalStore;
let storage: Storage;
let dataDir: string;
let photograph: Buffer;

/** A kernel on the same database whose clock the test sets. */
const kernelAt = (now: Date): Kernel =>
  createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }), now: () => now });

beforeAll(async () => {
  db = connectDatabase({ url: inject('postgres').appUrl, environment: 'test' });
  kernel = createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }) });
  dataDir = await mkdtemp(join(tmpdir(), 'studio-jobs-erase-'));
  store = await startLocalStore({ environment: 'test', port: 0, dataDir, allowedOrigins: [] });
  storage = createStorage(storageConfig(store.env as Parameters<typeof storageConfig>[0]));
  photograph = await cameraJpeg(1200, 800);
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

interface Stored {
  assetId: string;
  original: string;
  sizes: string[];
}

/** A photograph that was uploaded and processed: its original and its sizes are in storage. */
async function inTheLibrary(): Promise<Stored> {
  const begun = await done(
    kernel.run(
      commands.asset.beginUpload,
      { fileName: 'a-photograph.jpg', contentType: 'image/jpeg', byteSize: photograph.length },
      owner,
    ),
  );
  await storage.put({
    bucket: 'originals',
    key: begun.key,
    body: photograph,
    contentType: 'image/jpeg',
  });
  await done(
    kernel.run(commands.asset.completeUpload, { assetId: begun.assetId, multipart: null }, owner),
  );
  await processUpload({ kernel, storage }, { studioId, assetId: begun.assetId });
  const { asset } = await done(kernel.run(commands.asset.get, { assetId: begun.assetId }, owner));
  const sizes = (asset.picture?.variants ?? []).map((variant) => variant.path);
  expect(sizes.length).toBeGreaterThan(0);
  return { assetId: begun.assetId, original: begun.key, sizes };
}

const remove = (assetId: string, at: Date = new Date()) =>
  done(kernelAt(at).run(commands.asset.remove, { assetId }, owner));

/** A person erases a removed photograph now: asks, then approves. */
async function eraseNow(assetId: string): Promise<void> {
  const asked = await kernel.run(commands.asset.erase, { assetId }, owner);
  if (asked.status !== 'proposed') throw new Error('Erasing must be a proposal.');
  await kernel.approve(asked.proposal.id, owner);
}

const present = async (file: Stored): Promise<{ original: boolean; sizes: number }> => ({
  original: (await storage.head('originals', file.original)) !== undefined,
  sizes: (await Promise.all(file.sizes.map((path) => storage.head('derivatives', path)))).filter(
    (found) => found !== undefined,
  ).length,
});

const known = async (assetId: string): Promise<boolean> => {
  try {
    await done(kernel.run(commands.asset.get, { assetId }, owner));
    return true;
  } catch {
    return false;
  }
};

describe('a photograph a person erased', () => {
  it('leaves storage completely, and is forgotten', async () => {
    const file = await inTheLibrary();
    await remove(file.assetId);
    await eraseNow(file.assetId);
    expect(await present(file)).toEqual({ original: true, sizes: file.sizes.length });

    expect(await eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId })).toEqual({
      outcome: 'erased',
      files: 1 + file.sizes.length,
    });
    expect(await present(file)).toEqual({ original: false, sizes: 0 });
    expect(await known(file.assetId)).toBe(false);
    // The public address of a size answers "not found" from now on.
    const response = await fetch(storage.mediaUrl(file.sizes[0] ?? ''));
    expect(response.status).toBe(404);
  });

  it('can be delivered twice: the second time there is nothing left to do', async () => {
    const file = await inTheLibrary();
    await remove(file.assetId);
    await eraseNow(file.assetId);
    await eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId });
    expect(await eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId })).toEqual({
      outcome: 'skipped',
    });
  });

  it('is finished by a second run if the first one stopped halfway', async () => {
    const file = await inTheLibrary();
    await remove(file.assetId);
    await eraseNow(file.assetId);
    // The first run got as far as the original, then storage went away.
    await storage.delete('originals', file.original);
    expect(await known(file.assetId)).toBe(true);

    expect(
      await eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId }),
    ).toMatchObject({ outcome: 'erased' });
    expect(await present(file)).toEqual({ original: false, sizes: 0 });
    expect(await known(file.assetId)).toBe(false);
  });
});

describe('a photograph that is staying', () => {
  it('is not touched: not in the library, and not while it can still be put back', async () => {
    const file = await inTheLibrary();
    const erase = () => eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId });
    expect(await erase()).toEqual({ outcome: 'skipped' });

    await remove(file.assetId);
    expect(await erase()).toEqual({ outcome: 'skipped' });
    expect(await present(file)).toEqual({ original: true, sizes: file.sizes.length });

    await done(kernel.run(commands.asset.restore, { assetId: file.assetId }, owner));
    expect(await known(file.assetId)).toBe(true);
  });

  it('is not touched by another studio’s job', async () => {
    const file = await inTheLibrary();
    await remove(file.assetId);
    await eraseNow(file.assetId);
    const elsewhere = { studioId: demoStudios.a.id, assetId: file.assetId };
    expect(await eraseFiles({ kernel, storage }, elsewhere)).toEqual({ outcome: 'skipped' });
    expect(await present(file)).toEqual({ original: true, sizes: file.sizes.length });
    await eraseFiles({ kernel, storage }, { studioId, assetId: file.assetId });
  });
});

describe('the daily question', () => {
  it('starts the erasing of a photograph removed a week ago, and of no other', async () => {
    const old = await inTheLibrary();
    const recent = await inTheLibrary();
    const longAgo = new Date(Date.now() - (KEEP_REMOVED_DAYS + 1) * DAY);
    await remove(old.assetId, longAgo);
    await remove(recent.assetId);

    const asked = await expireEverywhere({ kernel, db });
    expect(asked.studios).toBeGreaterThanOrEqual(1);
    expect(asked.marked).toBeGreaterThanOrEqual(1);

    // The command has marked it and put an event in the outbox; the job then erases it.
    expect(await eraseFiles({ kernel, storage }, { studioId, assetId: old.assetId })).toMatchObject(
      {
        outcome: 'erased',
      },
    );
    expect(await present(old)).toEqual({ original: false, sizes: 0 });
    // The one removed today can still be put back, with all its files.
    expect(await eraseFiles({ kernel, storage }, { studioId, assetId: recent.assetId })).toEqual({
      outcome: 'skipped',
    });
    expect(await present(recent)).toEqual({ original: true, sizes: recent.sizes.length });
    await done(kernel.run(commands.asset.restore, { assetId: recent.assetId }, owner));

    // Asked again at once, there is nothing new to start.
    expect((await expireEverywhere({ kernel, db })).marked).toBe(0);
  });
});
