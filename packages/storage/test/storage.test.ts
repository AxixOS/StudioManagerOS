/**
 * The application's storage adapter against the local store, over HTTP: the
 * same library and the same requests it sends to the hosted store.
 */
import { rm } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStorage, storageConfig } from '../src/index.ts';
import { ADMIN_ORIGIN, bytes, startTestStore, type TestStore } from './support.ts';

let store: TestStore;

beforeAll(async () => {
  store = await startTestStore();
});

afterAll(async () => {
  await store.stop();
});

describe('objects', () => {
  it('stores an object and reads it back with its type', async () => {
    const body = bytes(2048);
    await store.storage.put({
      bucket: 'originals',
      key: 'studios/a/original',
      body,
      contentType: 'image/jpeg',
    });

    const facts = await store.storage.head('originals', 'studios/a/original');
    expect(facts).toMatchObject({ size: 2048, contentType: 'image/jpeg' });
    expect(await store.storage.get('originals', 'studios/a/original')).toEqual(body);
  });

  it('answers with nothing for an object that does not exist', async () => {
    expect(await store.storage.head('originals', 'studios/a/missing')).toBeUndefined();
    expect(await store.storage.get('originals', 'studios/a/missing')).toBeUndefined();
  });

  it('deletes an object, and deleting it again is not an error', async () => {
    await store.storage.put({
      bucket: 'originals',
      key: 'studios/a/gone',
      body: bytes(16),
      contentType: 'image/png',
    });
    await store.storage.delete('originals', 'studios/a/gone');
    await store.storage.delete('originals', 'studios/a/gone');
    expect(await store.storage.head('originals', 'studios/a/gone')).toBeUndefined();
  });

  it('refuses a key the application would never make', async () => {
    const put = (key: string): Promise<void> =>
      store.storage.put({ bucket: 'originals', key, body: bytes(8), contentType: 'image/png' });
    await expect(put('studios/../escape')).rejects.toThrow();
    await expect(put('.hidden')).rejects.toThrow();
  });
});

describe('who may read', () => {
  it('serves a derivative to anybody, with its type and its caching', async () => {
    const body = bytes(512, 7);
    await store.storage.put({
      bucket: 'derivatives',
      key: 'abc123/1/480.webp',
      body,
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });

    const response = await fetch(store.storage.mediaUrl('abc123/1/480.webp'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(body);
  });

  it('answers "not found" for a file erased after its record was read, and goes on serving', async () => {
    // The eraser runs beside the reads: a file can go between the store reading what it knows
    // about it and opening it. That once ended the whole store, and every test after it failed.
    const body = bytes(256, 3);
    for (const key of ['gone/1/480.avif', 'stays/1/480.avif']) {
      await store.storage.put({ bucket: 'derivatives', key, body, contentType: 'image/avif' });
    }
    await rm(store.filePath('derivatives', 'gone/1/480.avif'));

    expect((await fetch(store.storage.mediaUrl('gone/1/480.avif'))).status).toBe(404);
    const still = await fetch(store.storage.mediaUrl('stays/1/480.avif'));
    expect(still.status).toBe(200);
    expect(Buffer.from(await still.arrayBuffer())).toEqual(body);
  });

  it('keeps an original from anybody who is not the application', async () => {
    await store.storage.put({
      bucket: 'originals',
      key: 'studios/a/private',
      body: bytes(64),
      contentType: 'image/jpeg',
    });
    const response = await fetch(store.objectUrl('originals', 'studios/a/private'));
    expect(response.status).toBe(403);
    expect(await response.text()).toContain('<Code>AccessDenied</Code>');
  });

  it('refuses an application that signs with another secret', async () => {
    const env = { ...store.local.env, STORAGE_SECRET_ACCESS_KEY: 'another-secret-entirely' };
    const stranger = createStorage(storageConfig(env as Parameters<typeof storageConfig>[0]));
    await expect(stranger.head('originals', 'studios/a/private')).rejects.toThrow();
    await expect(
      stranger.put({ bucket: 'derivatives', key: 'x/1.webp', body: bytes(8), contentType: 'a/b' }),
    ).rejects.toThrow(/signature/i);
    stranger.close();
  });

  it('refuses anybody but the application to write, even to the public bucket', async () => {
    const response = await fetch(store.objectUrl('derivatives', 'abc123/1/defaced.webp'), {
      method: 'PUT',
      body: bytes(8),
    });
    expect(response.status).toBe(403);
  });
});

describe('an upload address for a browser', () => {
  const upload = { bucket: 'originals', contentType: 'image/jpeg', expiresInSeconds: 60 } as const;

  it('signs the file type and its exact size into the address', async () => {
    const signed = await store.storage.presignPut({
      ...upload,
      key: 'studios/a/up-1',
      byteSize: 9,
    });
    const params = new URL(signed.url).searchParams;
    expect(params.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(params.get('X-Amz-Expires')).toBe('60');
    // The address itself holds no secret: only the public key id and a signature.
    expect(signed.url).not.toContain(store.local.env.STORAGE_SECRET_ACCESS_KEY);
    expect(signed.headers).toEqual({ 'Content-Type': 'image/jpeg' });
  });

  it('takes exactly the file it was made for', async () => {
    const body = bytes(4096, 3);
    const signed = await store.storage.presignPut({
      ...upload,
      key: 'studios/a/up-2',
      byteSize: body.length,
    });
    const response = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body });
    expect(response.status).toBe(200);
    expect(await store.storage.get('originals', 'studios/a/up-2')).toEqual(body);
    expect((await store.storage.head('originals', 'studios/a/up-2'))?.contentType).toBe(
      'image/jpeg',
    );
  });

  it('refuses a file of another type or another size', async () => {
    const body = bytes(1000);
    const signed = await store.storage.presignPut({
      ...upload,
      key: 'studios/a/up-3',
      byteSize: body.length,
    });

    const otherType = await fetch(signed.url, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/html' },
      body,
    });
    expect(otherType.status).toBe(403);
    expect(await otherType.text()).toContain('<Code>SignatureDoesNotMatch</Code>');

    const larger = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: bytes(1001),
    });
    expect(larger.status).toBe(403);
    expect(await store.storage.head('originals', 'studios/a/up-3')).toBeUndefined();
  });

  it('refuses an address for another object, and an address that was altered', async () => {
    const body = bytes(32);
    const signed = await store.storage.presignPut({
      ...upload,
      key: 'studios/a/up-4',
      byteSize: body.length,
    });
    const send = (url: string): Promise<Response> =>
      fetch(url, { method: 'PUT', headers: signed.headers, body });

    expect((await send(signed.url.replace('up-4', 'up-5'))).status).toBe(403);
    expect((await send(signed.url.replace('X-Amz-Expires=60', 'X-Amz-Expires=6000'))).status).toBe(
      403,
    );
    // Reading with an address made for writing is refused too.
    expect((await fetch(signed.url)).status).toBe(403);
  });

  it('stops working when its time is up', async () => {
    const body = bytes(32);
    const signed = await store.storage.presignPut({
      ...upload,
      key: 'studios/a/up-6',
      byteSize: body.length,
      expiresInSeconds: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 2200));
    const response = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain('Request has expired');
  });
});

describe('uploading from a browser on another origin', () => {
  it('lets the admin ask first, and tells it the upload is allowed', async () => {
    const response = await fetch(store.objectUrl('originals', 'studios/a/up-7'), {
      method: 'OPTIONS',
      headers: {
        Origin: ADMIN_ORIGIN,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ADMIN_ORIGIN);
    expect(response.headers.get('access-control-allow-methods')).toContain('PUT');
    expect(response.headers.get('access-control-allow-headers')).toBe('content-type');
  });

  it('refuses a page from anywhere else', async () => {
    const response = await fetch(store.objectUrl('originals', 'studios/a/up-7'), {
      method: 'OPTIONS',
      headers: { Origin: 'https://elsewhere.example', 'Access-Control-Request-Method': 'PUT' },
    });
    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('lets the admin read the tag of what it uploaded, which a multipart upload needs', async () => {
    const body = bytes(64);
    const signed = await store.storage.presignPut({
      bucket: 'originals',
      key: 'studios/a/up-8',
      contentType: 'image/png',
      byteSize: body.length,
      expiresInSeconds: 60,
    });
    const response = await fetch(signed.url, {
      method: 'PUT',
      headers: { ...signed.headers, Origin: ADMIN_ORIGIN },
      body,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ADMIN_ORIGIN);
    expect(response.headers.get('access-control-expose-headers')).toBe('ETag');
    expect(response.headers.get('etag')).toMatch(/^"[a-f0-9]{32}"$/);
  });
});

describe('a download address for a private file', () => {
  it('reads exactly that file, for a while, and nothing else', async () => {
    const body = bytes(2048, 7);
    await store.storage.put({
      bucket: 'originals',
      key: 'documents/a/invoice.pdf',
      body,
      contentType: 'application/pdf',
    });
    const url = await store.storage.presignGet({
      bucket: 'originals',
      key: 'documents/a/invoice.pdf',
      expiresInSeconds: 60,
      downloadAs: 'Rechnung 2026/0001.pdf',
    });
    // The name it is saved under is signed in, with nothing a header could be broken with.
    expect(new URL(url).searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="Rechnung_2026_0001.pdf"',
    );
    const read = await fetch(url);
    expect(read.status).toBe(200);
    expect(Buffer.from(await read.arrayBuffer())).toEqual(body);
    expect(read.headers.get('content-disposition')).toBe(
      'attachment; filename="Rechnung_2026_0001.pdf"',
    );

    // Without the signature, or for another file under the same signature: refused.
    expect((await fetch(store.objectUrl('originals', 'documents/a/invoice.pdf'))).status).toBe(403);
    const other = url.replace('invoice.pdf', 'other.pdf');
    expect((await fetch(other)).status).toBe(403);
  });
});

describe('a private picture shown in a client’s browser (ADR 0054)', () => {
  it('has one address for the hour, which shows the picture and nothing else', async () => {
    const key = `galleries/${'a'.repeat(32)}/1/480.webp`;
    await store.storage.put({
      bucket: 'originals',
      key,
      body: bytes(64),
      contentType: 'image/webp',
    });
    const now = new Date();
    const url = await store.storage.presignShow({ bucket: 'originals', key, now });
    expect(
      await store.storage.presignShow({
        bucket: 'originals',
        key,
        now: new Date(now.getTime() + 1000),
      }),
    ).toBe(
      Math.floor((now.getTime() + 1000) / 3_600_000) === Math.floor(now.getTime() / 3_600_000)
        ? url
        : expect.any(String),
    );
    const shown = await fetch(url);
    expect(shown.status).toBe(200);
    expect(shown.headers.get('content-type')).toBe('image/webp');
    const other = url.replace('480.webp', '1600.webp');
    expect((await fetch(other)).status).toBe(403);
  });
});

describe('a file a job writes in parts (ADR 0054)', () => {
  it('is joined from the parts it sent', async () => {
    const key = `gallery-zips/${'b'.repeat(32)}.zip`;
    const uploadId = await store.storage.createMultipartUpload({
      bucket: 'originals',
      key,
      contentType: 'application/zip',
    });
    const first = bytes(5 * 1024 * 1024);
    const second = bytes(1000);
    const parts = [];
    for (const [index, body] of [first, second].entries()) {
      parts.push({
        number: index + 1,
        etag: await store.storage.uploadPart({
          bucket: 'originals',
          key,
          uploadId,
          partNumber: index + 1,
          body,
        }),
      });
    }
    await store.storage.completeMultipartUpload({ bucket: 'originals', key, uploadId, parts });
    expect(await store.storage.get('originals', key)).toEqual(Buffer.concat([first, second]));
  });
});
