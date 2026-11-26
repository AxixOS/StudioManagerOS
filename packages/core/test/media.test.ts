/**
 * Uploaded photographs, through the commands and against Postgres:
 *   - an upload is recorded before a byte is sent, and its place comes from ids
 *   - only the image pipeline can say a file is ready
 *   - the library lists what arrived, and a photograph can leave and come back
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { MULTIPART_FROM_BYTES, PART_BYTES } from '../src/media/domain/index.ts';
import { asSystem } from '../src/testing/index.ts';
import { codeOf, sql } from './helpers.ts';
import { begin, jobs, MIB, photo, processed, readyPhoto, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('media-one');
  other = await createSiteHarness('media-two');
});

afterAll(async () => {
  await site.close();
  await other.close();
});

describe('uploading a photograph', () => {
  it('is recorded before a byte is sent, with a place in storage made from ids', async () => {
    const begun = await begin(site);
    expect(begun).toMatchObject({ contentType: 'image/jpeg', byteSize: 3 * MIB, partSize: null });
    expect(begun.key).toBe(`studios/${site.studioId}/assets/${begun.assetId}/original`);
    expect(begun.key).not.toContain('north-window');

    const [row] = await sql<{ status: string; public_id: string; created_by_id: string }>(
      `select status, public_id, created_by_id from assets where id = $1`,
      [begun.assetId],
    );
    expect(row).toMatchObject({ status: 'uploading', created_by_id: site.owner.userId });
    expect(row?.public_id).toMatch(/^[a-f0-9]{32}$/);
  });

  it('sends a large file in parts', async () => {
    const begun = await begin(site, { ...photo, byteSize: MULTIPART_FROM_BYTES + 5 });
    expect(begun.partSize).toBe(PART_BYTES);
  });

  it('refuses what is not a photograph, and a file that is too large', async () => {
    const attempt = (file: Record<string, unknown>) =>
      codeOf(site.kernel.run(commands.asset.beginUpload, file as typeof photo, site.owner));
    expect(await attempt({ ...photo, contentType: 'image/svg+xml' })).toBe('invalid_input');
    expect(await attempt({ ...photo, contentType: 'application/pdf' })).toBe('invalid_input');
    expect(await attempt({ ...photo, byteSize: 101 * MIB })).toBe('invalid_input');
    expect(await attempt({ ...photo, key: 'studios/elsewhere' })).toBe('invalid_input');
  });

  it('is for the people who work on the site: not the assistant role, not a visitor', async () => {
    expect(await codeOf(site.kernel.run(commands.asset.beginUpload, photo, site.assistant))).toBe(
      'forbidden',
    );
    expect(await codeOf(site.kernel.run(commands.asset.beginUpload, photo, site.visitor))).toBe(
      'forbidden',
    );
    expect(
      (await run(site.kernel.run(commands.asset.beginUpload, photo, site.staff))).assetId,
    ).toBeTruthy();
  });

  it('tells the pipeline once the file is in storage, and only once', async () => {
    const { assetId } = await begin(site);
    const confirm = () =>
      site.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner);

    expect((await run(confirm())).status).toBe('processing');
    expect(await codeOf(confirm())).toBe('conflict:not_uploading');

    const events = await sql<{ payload: Record<string, string> }>(
      `select payload from outbox where event_name = 'asset/uploaded' and payload->>'assetId' = $1`,
      [assetId],
    );
    expect(events.map((event) => event.payload)).toEqual([{ studioId: site.studioId, assetId }]);
  });

  it('needs every part of a file that went in parts', async () => {
    const { assetId } = await begin(site, { ...photo, byteSize: MULTIPART_FROM_BYTES + 5 });
    const part = (number: number) => ({ number, etag: `"tag-${number}"` });
    const confirm = (multipart: unknown) =>
      codeOf(
        site.kernel.run(
          commands.asset.completeUpload,
          { assetId, multipart } as { assetId: string; multipart: null },
          site.owner,
        ),
      );

    expect(await confirm(null)).toBe('conflict:wrong_upload');
    expect(await confirm({ uploadId: 'u-1', parts: [part(1), part(3)] })).toBe(
      'conflict:parts_incomplete',
    );
    expect(await confirm({ uploadId: 'u-1', parts: [part(1), part(2), part(3)] })).toBe('resolved');

    // The pipeline is handed the parts, so it can ask storage to join them.
    const job = await run(site.kernel.run(commands.asset.processingJob, { assetId }, jobs(site)));
    expect(job.multipart).toEqual({ uploadId: 'u-1', parts: [part(1), part(2), part(3)] });
  });

  it('refuses parts for a file that goes in one piece', async () => {
    const { assetId } = await begin(site);
    expect(
      await codeOf(
        site.kernel.run(
          commands.asset.completeUpload,
          { assetId, multipart: { uploadId: 'u', parts: [{ number: 1, etag: '"t"' }] } },
          site.owner,
        ),
      ),
    ).toBe('conflict:wrong_upload');
  });

  it('cannot be confirmed by another studio', async () => {
    const { assetId } = await begin(site);
    expect(
      await codeOf(
        other.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, other.owner),
      ),
    ).toBe('not_found:asset');
  });
});

describe('the image pipeline', () => {
  it('is the only one that can load a file for processing or say what became of it', async () => {
    const { assetId } = await begin(site);
    await run(
      site.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner),
    );

    for (const person of [site.owner, site.staff, site.assistant]) {
      expect(await codeOf(site.kernel.run(commands.asset.processingJob, { assetId }, person))).toBe(
        'forbidden',
      );
      expect(
        await codeOf(
          site.kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, person),
        ),
      ).toBe('forbidden');
      expect(
        await codeOf(
          site.kernel.run(
            commands.asset.recordFailure,
            { assetId, failure: 'not_an_image' },
            person,
          ),
        ),
      ).toBe('forbidden');
    }
    // Another source of background work may not either.
    expect(
      await codeOf(
        site.kernel.run(
          commands.asset.processingJob,
          { assetId },
          asSystem('stripe', site.studioId),
        ),
      ),
    ).toBe('forbidden');
  });

  it('is told where the file lies and that it is waiting', async () => {
    const begun = await begin(site);
    const load = () =>
      run(site.kernel.run(commands.asset.processingJob, { assetId: begun.assetId }, jobs(site)));

    // Not confirmed yet: there is nothing to process.
    expect((await load()).pending).toBe(false);
    await run(
      site.kernel.run(
        commands.asset.completeUpload,
        { assetId: begun.assetId, multipart: null },
        site.owner,
      ),
    );
    expect(await load()).toMatchObject({
      pending: true,
      originalKey: begun.key,
      contentType: 'image/jpeg',
      byteSize: 3 * MIB,
      multipart: null,
    });
  });

  it('makes a photograph ready, and then there is nothing left to do', async () => {
    const asset = await readyPhoto(site);
    expect(asset.status).toBe('ready');
    expect(asset.picture).toEqual({
      width: 3000,
      height: 2000,
      blur: processed.blur,
      variants: [
        { format: 'avif', width: 960, path: `${asset.ref}/1/960.avif` },
        { format: 'webp', width: 960, path: `${asset.ref}/1/960.webp` },
        { format: 'webp', width: 2400, path: `${asset.ref}/1/2400.webp` },
      ],
    });
    const job = await run(
      site.kernel.run(commands.asset.processingJob, { assetId: asset.id }, jobs(site)),
    );
    expect(job.pending).toBe(false);
  });

  it('can refuse a file, with a reason from a fixed list', async () => {
    const { assetId } = await begin(site);
    await run(
      site.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner),
    );
    const refuse = (failure: string) =>
      site.kernel.run(
        commands.asset.recordFailure,
        { assetId, failure } as { assetId: string; failure: 'not_an_image' },
        jobs(site),
      );

    expect(await codeOf(refuse('the file looked odd'))).toBe('invalid_input');
    await run(refuse('not_an_image'));
    const { asset } = await run(site.kernel.run(commands.asset.get, { assetId }, site.owner));
    expect(asset).toMatchObject({ status: 'failed', failure: 'not_an_image', picture: null });
    // A file that was refused cannot be made ready afterwards.
    expect(
      await codeOf(
        site.kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, jobs(site)),
      ),
    ).toBe('not_found:asset');
  });

  it('cannot record a result without sizes', async () => {
    const { assetId } = await begin(site);
    await run(
      site.kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner),
    );
    expect(
      await codeOf(
        site.kernel.run(
          commands.asset.recordProcessed,
          { assetId, ...processed, variants: [] },
          jobs(site),
        ),
      ),
    ).toBe('invalid_input');
  });
});

describe('the library', () => {
  it('lists what arrived, newest first, and not what is still on its way', async () => {
    const studio = await createSiteHarness('media-library');
    const first = await readyPhoto(studio);
    const second = await readyPhoto(studio);
    const onItsWay = await begin(studio);

    const listed = await run(studio.kernel.run(commands.asset.list, {}, studio.assistant));
    expect(listed.assets.map((asset) => asset.id)).toEqual([second.id, first.id]);
    expect(listed.assets.map((asset) => asset.id)).not.toContain(onItsWay.assetId);
    expect(listed.next).toBeNull();
    expect(listed.removed).toEqual([]);
    await studio.close();
  });

  it('keeps the words that say what a photograph shows', async () => {
    const asset = await readyPhoto(site, null);
    expect(asset.alt).toBeNull();
    const describe = (alt: string | null, as = site.staff) =>
      site.kernel.run(commands.asset.describe, { assetId: asset.id, alt }, as);

    expect((await run(describe('  Light through a north window  '))).alt).toBe(
      'Light through a north window',
    );
    expect(await codeOf(describe('x'.repeat(201)))).toBe('invalid_input');
    expect(await codeOf(describe('   '))).toBe('invalid_input');
    expect(await codeOf(describe('Mine now', site.assistant))).toBe('forbidden');
    expect(
      await codeOf(
        other.kernel.run(commands.asset.describe, { assetId: asset.id, alt: 'Mine' }, other.owner),
      ),
    ).toBe('not_found:asset');
  });

  it('lets a photograph be taken out and put back', async () => {
    const asset = await readyPhoto(site);
    const removed = await run(
      site.kernel.run(commands.asset.remove, { assetId: asset.id }, site.staff),
    );
    expect(removed.removedAt).not.toBeNull();

    let listed = await run(site.kernel.run(commands.asset.list, {}, site.owner));
    expect(listed.assets.map((entry) => entry.id)).not.toContain(asset.id);
    expect(listed.removed.map((entry) => entry.id)).toContain(asset.id);
    expect(
      await codeOf(site.kernel.run(commands.asset.remove, { assetId: asset.id }, site.staff)),
    ).toBe('not_found:asset');

    await run(site.kernel.run(commands.asset.restore, { assetId: asset.id }, site.staff));
    listed = await run(site.kernel.run(commands.asset.list, {}, site.owner));
    expect(listed.assets.map((entry) => entry.id)).toContain(asset.id);
    expect(
      await codeOf(site.kernel.run(commands.asset.restore, { assetId: asset.id }, site.staff)),
    ).toBe('not_found:asset');
  });
});
