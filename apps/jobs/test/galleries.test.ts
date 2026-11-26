/**
 * The portal's and galleries' jobs (ADRs 0053, 0054): a link's token is made
 * here and only its hash reaches the command; a ZIP is built from storage in
 * parts, every photograph in it as it was stored, and a photograph that cannot
 * be read fails it; the sweep reminds and erases what it is told to. The
 * commands are stood in for; what they decide is tested in core.
 */
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { PART_BYTES } from '@studio/core/media';
import { hashPortalToken, portalTokenFor } from '@studio/core/portal';
import type { Env } from '@studio/config/env';
import type { EmailMessage, EmailTransport } from '@studio/email';
import type { Storage } from '@studio/storage';
import { describe, expect, it } from 'vitest';
import { notifySelection, sendPortalLink } from '../src/functions/galleries/gallery-mail.ts';
import { sweepStudio } from '../src/functions/galleries/gallery-sweep.ts';
import { buildZip } from '../src/functions/galleries/zip-build.ts';

const SECRET = 'only-for-these-tests-0123456789abcdef';
const STUDIO = '01890000-0000-7000-8000-00000000000a';
const LINK = '01890000-0000-7000-8000-00000000000b';
const ZIP = '01890000-0000-7000-8000-00000000000c';

/** A kernel that answers each command from a table, and remembers what it was given. */
function kernelOf(answers: Map<unknown, (input: unknown) => unknown>) {
  const calls: { command: unknown; input: unknown }[] = [];
  const kernel = {
    run(command: unknown, input: unknown) {
      calls.push({ command, input });
      const answer = answers.get(command);
      if (answer === undefined) throw new Error('A command this job does not call.');
      return Promise.resolve({ status: 'done', output: answer(input) });
    },
  } as unknown as Kernel;
  return { kernel, calls };
}

function mailbox() {
  const sent: EmailMessage[] = [];
  const transport = {
    kind: 'mailpit',
    send(message: EmailMessage) {
      sent.push(message);
      return Promise.resolve({ id: 'm' });
    },
  } as unknown as EmailTransport;
  return { transport, sent };
}

const env = { AUTH_SECRET: SECRET, APP_URL: 'http://localhost:3000' } as Env;
const sender = { name: 'StudioManagerOS', address: 'no-reply@example.org' };

const linkMail = (overrides: Record<string, unknown> = {}) => ({
  deliverable: true,
  kind: 'gallery',
  to: 'anna@example.org',
  locale: 'en',
  studioName: 'Harbour Light Studio (demo)',
  studioHost: 'harbour-light.localhost',
  expiresAt: '2026-11-30T10:00:00.000Z',
  gallery: { title: 'Anna and Ben, wedding', lastDay: '2027-02-20' },
  paper: null,
  ...overrides,
});

describe('a portal link', () => {
  it('is made here, kept as a hash, and emailed with the address of its button page', async () => {
    const { kernel, calls } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [commands.portal.linkMail, () => linkMail()],
        [commands.portal.keepLink, () => ({ kept: true })],
      ]),
    );
    const { transport, sent } = mailbox();
    expect(
      await sendPortalLink({ kernel, env, transport, sender }, { studioId: STUDIO, linkId: LINK }),
    ).toBe('sent');
    const token = portalTokenFor(SECRET, LINK);
    expect(calls[1]?.input).toEqual({ linkId: LINK, tokenHash: hashPortalToken(token) });
    expect(JSON.stringify(calls)).not.toContain(token);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('anna@example.org');
    expect(sent[0]?.text).toContain(`http://harbour-light.localhost:3000/_portal/in/${token}`);
    expect(sent[0]?.subject).toBe(
      'Your photographs from Harbour Light Studio (demo): Anna and Ben, wedding',
    );
    expect(sent[0]?.idempotencyKey).toBe(`portal-link:${LINK}`);
  });

  it('is not sent once it is used or out of time, nor without a site to land on', async () => {
    for (const [loaded, outcome] of [
      [linkMail({ deliverable: false }), 'skipped'],
      [linkMail({ studioHost: null }), 'nowhere_to_send'],
    ] as const) {
      const { kernel } = kernelOf(new Map([[commands.portal.linkMail, () => loaded]]));
      const { transport, sent } = mailbox();
      expect(
        await sendPortalLink(
          { kernel, env, transport, sender },
          { studioId: STUDIO, linkId: LINK },
        ),
      ).toBe(outcome);
      expect(sent).toEqual([]);
    }
  });
});

describe('a selection', () => {
  it('is told to each owner once per sending', async () => {
    const { kernel } = kernelOf(
      new Map([
        [
          commands.gallery.selectionNotice,
          () => ({
            deliverable: true,
            to: ['owner@harbour-light.example', 'second@harbour-light.example'],
            studioSlug: 'harbour-light',
            studioName: 'Harbour Light Studio (demo)',
            locale: 'en',
            galleryTitle: 'Anna and Ben, wedding',
            viewerEmail: 'anna@example.org',
            count: 12,
            submittedAt: '2026-11-23T10:00:00.000Z',
          }),
        ],
      ]),
    );
    const { transport, sent } = mailbox();
    const ids = { studioId: STUDIO, galleryId: ZIP, viewerId: LINK };
    await notifySelection({ kernel, env, transport, sender }, ids, 'submission-1');
    expect(sent.map((mail) => [mail.to, mail.idempotencyKey])).toEqual([
      [
        'owner@harbour-light.example',
        `gallery:${ZIP}:selection:submission-1:owner@harbour-light.example`,
      ],
      [
        'second@harbour-light.example',
        `gallery:${ZIP}:selection:submission-1:second@harbour-light.example`,
      ],
    ]);
    expect(sent[0]?.text).toContain(`http://localhost:3000/studio/harbour-light/galleries/${ZIP}`);
  });
});

/** A store in memory, with the calls a ZIP makes. */
function storeOf(files: Record<string, Buffer>) {
  const parts: Buffer[] = [];
  const done: { key: string; body: Buffer }[] = [];
  const aborted: string[] = [];
  const deleted: string[] = [];
  const storage = {
    get: (_bucket: string, key: string) => Promise.resolve(files[key]),
    createMultipartUpload: () => Promise.resolve('upload-1'),
    uploadPart: ({ partNumber, body }: { partNumber: number; body: Buffer }) => {
      parts[partNumber - 1] = body;
      return Promise.resolve(`"etag-${String(partNumber)}"`);
    },
    completeMultipartUpload: ({ key }: { key: string }) => {
      done.push({ key, body: Buffer.concat(parts) });
      return Promise.resolve();
    },
    abortMultipartUpload: ({ key }: { key: string }) => {
      aborted.push(key);
      return Promise.resolve();
    },
    delete: (_bucket: string, key: string) => {
      deleted.push(key);
      return Promise.resolve();
    },
  } as unknown as Storage;
  return { storage, parts, done, aborted, deleted };
}

const zipJob = (entries: { key: string; name: string }[]) => ({
  pending: true,
  changed: false,
  objectKey: 'gallery-zips/abc.zip',
  entries,
});

describe('a ZIP of a gallery', () => {
  // Larger than one part together, so the ZIP goes in two.
  const first = Buffer.alloc(PART_BYTES - 1000, 1);
  const second = Buffer.alloc(3000, 2);

  it('holds every photograph as it was stored, and goes to storage in parts', async () => {
    const recorded: unknown[] = [];
    const { kernel } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [
          commands.gallery.zipJob,
          () =>
            zipJob([
              { key: 'a', name: 'first.jpg' },
              { key: 'b', name: 'second.jpg' },
            ]),
        ],
        [commands.gallery.zipDone, (input) => (recorded.push(input), { recorded: true })],
      ]),
    );
    const store = storeOf({ a: first, b: second });
    const result = await buildZip(
      { kernel, storage: store.storage },
      { studioId: STUDIO, zipId: ZIP },
    );
    expect(result.outcome).toBe('built');
    expect(store.parts.length).toBe(2);
    const zip = store.done[0]?.body ?? Buffer.alloc(0);
    expect(zip.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    // The end of the central directory, which names how many files the ZIP holds.
    const end = zip.lastIndexOf(Buffer.from('PK\u0005\u0006', 'latin1'));
    expect(end).toBeGreaterThan(0);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    expect(zip.includes(Buffer.from('first.jpg'))).toBe(true);
    expect(zip.includes(second)).toBe(true);
    expect(recorded).toEqual([{ zipId: ZIP, byteSize: zip.length, failure: null }]);
  });

  it('fails, says so, and leaves no half ZIP when a photograph cannot be read', async () => {
    const recorded: unknown[] = [];
    const { kernel } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [
          commands.gallery.zipJob,
          () =>
            zipJob([
              { key: 'a', name: 'first.jpg' },
              { key: 'gone', name: 'gone.jpg' },
            ]),
        ],
        [commands.gallery.zipDone, (input) => (recorded.push(input), { recorded: true })],
      ]),
    );
    const store = storeOf({ a: second });
    const result = await buildZip(
      { kernel, storage: store.storage },
      { studioId: STUDIO, zipId: ZIP },
    );
    expect(result.outcome).toBe('missing_file');
    expect(store.done).toEqual([]);
    expect(store.aborted).toEqual(['gallery-zips/abc.zip']);
    expect(recorded).toEqual([{ zipId: ZIP, byteSize: null, failure: 'missing_file' }]);
  });
});

describe('the daily sweep of one studio', () => {
  it('reminds the galleries it is told to and erases the ZIPs it is told to', async () => {
    const { kernel, calls } = kernelOf(
      new Map<unknown, (input: unknown) => unknown>([
        [
          commands.gallery.due,
          () => ({ remind: [LINK], zips: [{ zipId: ZIP, objectKey: 'gallery-zips/old.zip' }] }),
        ],
        [commands.gallery.remind, () => ({ reminded: 2 })],
        [commands.gallery.zipErased, () => ({ erased: true })],
      ]),
    );
    const store = storeOf({});
    expect(await sweepStudio({ kernel, storage: store.storage, db: {} as never }, STUDIO)).toEqual({
      reminded: 2,
      erased: 1,
    });
    expect(store.deleted).toEqual(['gallery-zips/old.zip']);
    expect(calls.map((call) => call.input)).toEqual([{}, { galleryId: LINK }, { zipId: ZIP }]);
  });
});
