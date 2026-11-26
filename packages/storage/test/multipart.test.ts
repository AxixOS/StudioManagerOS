/**
 * A large file goes to the store in parts, each to its own signed address, and
 * the store joins them. Tested through the same plan a browser is handed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planUpload, type UploadPlan } from '../src/index.ts';
import { MIN_PART_BYTES } from '../src/local/index.ts';
import { bytes, startTestStore, type TestStore } from './support.ts';

let store: TestStore;

beforeAll(async () => {
  store = await startTestStore();
});

afterAll(async () => {
  await store.stop();
});

type Multipart = Extract<UploadPlan, { kind: 'multipart' }>;

async function plan(key: string, byteSize: number, partSize: number): Promise<Multipart> {
  const made = await planUpload(store.storage, {
    bucket: 'originals',
    key,
    contentType: 'image/jpeg',
    byteSize,
    partSize,
  });
  if (made.kind !== 'multipart') throw new Error('Expected a multipart plan.');
  return made;
}

/** Sends each part to its address, as the browser does, and collects the tags. */
async function sendParts(
  made: Multipart,
  file: Buffer,
): Promise<{ number: number; etag: string }[]> {
  return Promise.all(
    made.parts.map(async (part) => {
      const start = (part.number - 1) * made.partSize;
      const response = await fetch(part.url, {
        method: 'PUT',
        body: file.subarray(start, start + made.partSize),
      });
      expect(response.status).toBe(200);
      return { number: part.number, etag: response.headers.get('etag') ?? '' };
    }),
  );
}

describe('a file that goes in one piece', () => {
  it('gets one address', async () => {
    const made = await planUpload(store.storage, {
      bucket: 'originals',
      key: 'studios/a/small',
      contentType: 'image/png',
      byteSize: 100,
      partSize: null,
    });
    expect(made.kind).toBe('single');
  });
});

describe('a file that goes in parts', () => {
  it('is joined in order into one object', async () => {
    const file = bytes(MIN_PART_BYTES + 1234, 5);
    const made = await plan('studios/a/large', file.length, MIN_PART_BYTES);
    expect(made.parts.map((part) => part.number)).toEqual([1, 2]);

    const parts = await sendParts(made, file);
    await store.storage.completeMultipartUpload({
      bucket: 'originals',
      key: 'studios/a/large',
      uploadId: made.uploadId,
      parts,
    });

    const facts = await store.storage.head('originals', 'studios/a/large');
    expect(facts).toMatchObject({ size: file.length, contentType: 'image/jpeg' });
    // The tag of a multipart object ends in the number of its parts.
    expect(facts?.etag).toMatch(/^"[a-f0-9]{32}-2"$/);
    expect(await store.storage.get('originals', 'studios/a/large')).toEqual(file);
  });

  it('does not exist until it is completed', async () => {
    const file = bytes(MIN_PART_BYTES + 10, 6);
    const made = await plan('studios/a/pending', file.length, MIN_PART_BYTES);
    await sendParts(made, file);
    expect(await store.storage.head('originals', 'studios/a/pending')).toBeUndefined();
  });

  it('refuses a part that is not the one that was uploaded', async () => {
    const file = bytes(MIN_PART_BYTES + 10, 8);
    const made = await plan('studios/a/swapped', file.length, MIN_PART_BYTES);
    const parts = await sendParts(made, file);
    await expect(
      store.storage.completeMultipartUpload({
        bucket: 'originals',
        key: 'studios/a/swapped',
        uploadId: made.uploadId,
        parts: [{ number: 1, etag: '"00000000000000000000000000000000"' }, ...parts.slice(1)],
      }),
    ).rejects.toThrow(/not the one that was uploaded/);
  });

  it('refuses parts smaller than the store allows, as the hosted store does', async () => {
    const file = bytes(3000, 9);
    const made = await plan('studios/a/tiny-parts', file.length, 1000);
    const parts = await sendParts(made, file);
    await expect(
      store.storage.completeMultipartUpload({
        bucket: 'originals',
        key: 'studios/a/tiny-parts',
        uploadId: made.uploadId,
        parts,
      }),
    ).rejects.toThrow(/smaller than 5 MiB/);
  });

  it('refuses to complete an upload that was given up, or one that belongs to another key', async () => {
    const file = bytes(MIN_PART_BYTES + 10, 10);
    const made = await plan('studios/a/abandoned', file.length, MIN_PART_BYTES);
    const parts = await sendParts(made, file);

    await expect(
      store.storage.completeMultipartUpload({
        bucket: 'originals',
        key: 'studios/b/somebody-else',
        uploadId: made.uploadId,
        parts,
      }),
    ).rejects.toThrow();

    await store.storage.abortMultipartUpload({
      bucket: 'originals',
      key: 'studios/a/abandoned',
      uploadId: made.uploadId,
    });
    await expect(
      store.storage.completeMultipartUpload({
        bucket: 'originals',
        key: 'studios/a/abandoned',
        uploadId: made.uploadId,
        parts,
      }),
    ).rejects.toThrow();
    expect(await store.storage.head('originals', 'studios/a/abandoned')).toBeUndefined();
  });
});
