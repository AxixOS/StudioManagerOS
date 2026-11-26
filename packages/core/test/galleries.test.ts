/**
 * The portal and galleries through the commands and against Postgres (ADRs
 * 0053, 0054): a link is asked for only by an address the studio knows and
 * opens once; a session names its viewer; a gallery is sent by a proposal to
 * its client; each viewer sees only their own picks; a selection is sent once;
 * a ZIP is asked for once; another studio's viewer finds nothing.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, PortalActor } from '../src/kernel/index.ts';
import { hashPortalToken, portalTokenFor } from '../src/portal/domain/index.ts';
import { asClient } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, photo, processed, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;
let kernel: Kernel;
let clientId: string;
let galleryId: string;
let ref: string;
const SECRET = 'only-for-this-test-0123456789abcdef';
const NOW = new Date('2026-11-23T10:00:00Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

/** What the jobs app does with a recorded link: make its token, keep the hash. */
async function deliver(linkId: string, at: Kernel = kernel): Promise<string> {
  const token = portalTokenFor(SECRET, linkId);
  await run(
    at.run(commands.portal.keepLink, { linkId, tokenHash: hashPortalToken(token) }, jobs(site)),
  );
  return token;
}

/** The newest link recorded for the address, as the outbox has it. */
async function newestLink(): Promise<string> {
  const [link] = await site.db.withStudio(site.studioId, (tx) => queries.portal.newestLinks(tx, 1));
  if (link === undefined) throw new Error('No link was recorded.');
  return link.id;
}

async function signIn(token: string, at: Kernel = kernel): Promise<PortalActor> {
  const signed = await run(at.run(commands.portal.signIn, { token }, site.visitor));
  if (signed.status !== 'signed-in') throw new Error(`Not signed in: ${signed.status}`);
  const found = await run(
    at.run(commands.portal.session, { token: signed.sessionToken }, site.visitor),
  );
  if (found === null) throw new Error('The session was not found.');
  return asClient(site.studioId, found.viewerId, found.clientId);
}

const addClient = (email: string, firstName: string) =>
  run(
    kernel.run(
      commands.client.add,
      {
        firstName,
        lastName: 'Example',
        email,
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        companyId: null,
        leadSourceId: null,
        notes: null,
      },
      site.owner,
    ),
  ) as Promise<{ id: string }>;

beforeAll(async () => {
  site = await createSiteHarness('galleries-one');
  other = await createSiteHarness('galleries-two');
  kernel = site.kernelAt(NOW);
  clientId = (await addClient('anna.portal@example.org', 'Anna')).id;
  ({ galleryId } = await run(
    kernel.run(commands.gallery.create, { clientId, title: 'Anna’s wedding' }, site.owner),
  ));
  for (const fileName of ['first.jpg', 'second.jpg']) {
    const { assetId } = await run(
      kernel.run(commands.gallery.beginUpload, { ...photo, fileName, galleryId }, site.owner),
    );
    await run(kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner));
    await run(kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, jobs(site)));
  }
  const view = await run(kernel.run(commands.gallery.view, { galleryId }, site.owner));
  ref = view.ref;
});

afterAll(async () => {
  await site.close();
  await other.close();
});

describe('asking for a link (ADR 0053)', () => {
  it('gives the same answer for every address, and records a link only for one the studio knows', async () => {
    const ask = (email: string, at: Kernel = kernel) =>
      run(at.run(commands.portal.requestLink, { email, locale: 'en' }, site.visitor));
    expect(await ask('nobody@example.org')).toEqual({ asked: true });
    await expect(newestLink()).rejects.toThrow('No link');
    expect(await ask('ANNA.portal+x@example.org')).toEqual({ asked: true });
    const first = await newestLink();
    // Five in a quarter of an hour, then quietly nothing more.
    for (let n = 0; n < 6; n++) await ask('anna.portal@example.org');
    const links = await site.db.withStudio(site.studioId, (tx) =>
      queries.portal.newestLinks(tx, 100),
    );
    expect(links).toHaveLength(5);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('opens once, never by being looked at, and not after a quarter of an hour', async () => {
    const token = await deliver(await newestLink());
    const look = () => run(kernel.run(commands.portal.openLink, { token }, site.visitor));
    expect(await look()).toEqual({ state: 'open' });
    expect(await look()).toEqual({ state: 'open' });
    const me = await signIn(token);
    expect(me.clientId).toBe(clientId);
    expect(await look()).toEqual({ state: 'used' });
    expect(await run(kernel.run(commands.portal.signIn, { token }, site.visitor))).toEqual({
      status: 'used',
    });
    expect(
      await run(kernel.run(commands.portal.signIn, { token: 'x'.repeat(43) }, site.visitor)),
    ).toEqual({ status: 'none' });

    // A quarter of an hour later the address may ask again; that link runs out unused.
    await run(
      site
        .kernelAt(later(20))
        .run(
          commands.portal.requestLink,
          { email: 'anna.portal@example.org', locale: 'en' },
          site.visitor,
        ),
    );
    const late = await deliver(await newestLink());
    expect(
      await run(
        site.kernelAt(later(36)).run(commands.portal.signIn, { token: late }, site.visitor),
      ),
    ).toEqual({ status: 'expired' });
  });

  it('is no use at another studio, and a session ends when its viewer signs out', async () => {
    await run(
      site
        .kernelAt(later(60))
        .run(
          commands.portal.requestLink,
          { email: 'anna.portal@example.org', locale: 'en' },
          site.visitor,
        ),
    );
    const token = await deliver(await newestLink());
    expect(await run(kernel.run(commands.portal.signIn, { token }, other.visitor))).toEqual({
      status: 'none',
    });
    const signed = await run(kernel.run(commands.portal.signIn, { token }, site.visitor));
    if (signed.status !== 'signed-in') throw new Error('Not signed in.');
    const session = { token: signed.sessionToken };
    expect(await run(kernel.run(commands.portal.session, session, other.visitor))).toBeNull();
    expect(await run(kernel.run(commands.portal.signOut, session, site.visitor))).toEqual({
      ended: true,
    });
    expect(await run(kernel.run(commands.portal.session, session, site.visitor))).toBeNull();
  });
});

describe('a gallery (ADR 0054)', () => {
  let anna: PortalActor;

  it('is not seen before it is sent, and sending it is a proposal that emails its client', async () => {
    const stranger = asClient(site.studioId, clientId, clientId);
    expect(await codeOf(kernel.run(commands.gallery.portalView, { ref }, stranger))).toBe(
      'not_found:gallery',
    );
    expect(
      await codeOf(kernel.run(commands.gallery.send, { galleryId, locale: 'en' }, site.staff)),
    ).toBe('forbidden');
    const sent = await approve<{ sent: number; openUntil: string }>(
      kernel.run(commands.gallery.send, { galleryId, locale: 'en' }, site.owner),
    );
    expect(sent.sent).toBe(1);
    // Ninety days from the send, unless the studio chose a day.
    expect(sent.openUntil).toBe(new Date(NOW.getTime() + 90 * 86_400_000).toISOString());
    anna = await signIn(await deliver(await newestLink()));
    const home = await run(kernel.run(commands.portal.home, {}, anna));
    expect(home.galleries.map((g) => [g.title, g.open, g.photoCount])).toEqual([
      ['Anna’s wedding', true, 2],
    ]);
    expect(home.isClient).toBe(true);
  });

  it('keeps each viewer’s picks their own, and a guest the client adds signs in with their own address', async () => {
    const view = await run(kernel.run(commands.gallery.portalView, { ref }, anna));
    const [first, second] = view.photos.map((p) => p.photo);
    if (first === undefined || second === undefined) throw new Error('Two photographs expected.');
    await run(kernel.run(commands.gallery.pick, { ref, photo: first, favourite: true }, anna));
    await run(kernel.run(commands.gallery.pick, { ref, photo: second, stars: 4 }, anna));

    await run(
      kernel.run(commands.gallery.inviteGuest, { ref, email: 'ben.guest@example.org' }, anna),
    );
    await run(
      kernel.run(
        commands.portal.requestLink,
        { email: 'ben.guest@example.org', locale: 'en' },
        site.visitor,
      ),
    );
    const ben = await signIn(await deliver(await newestLink()));
    expect(ben.clientId).toBeNull();
    const seen = await run(kernel.run(commands.gallery.portalView, { ref }, ben));
    expect(seen.photos.map((p) => [p.favourite, p.stars])).toEqual([
      [false, null],
      [false, null],
    ]);
    // Only the client adds guests.
    expect(
      await codeOf(
        kernel.run(commands.gallery.inviteGuest, { ref, email: 'eve@example.org' }, ben),
      ),
    ).toBe('forbidden:only_the_client');
    const mine = await run(kernel.run(commands.gallery.portalView, { ref }, anna));
    expect(mine.photos.map((p) => [p.favourite, p.stars])).toEqual([
      [true, null],
      [false, 4],
    ]);
    expect(mine.guests).toEqual(['ben.guest@example.org']);
  });

  it('takes a selection once, fixes it, and the studio can reopen it', async () => {
    const { count } = await run(kernel.run(commands.gallery.submitSelection, { ref }, anna));
    expect(count).toBe(1);
    expect(await codeOf(kernel.run(commands.gallery.submitSelection, { ref }, anna))).toBe(
      'conflict:selection_sent',
    );
    const [photo1] = (await run(kernel.run(commands.gallery.portalView, { ref }, anna))).photos;
    expect(
      await codeOf(
        kernel.run(
          commands.gallery.pick,
          { ref, photo: photo1?.photo ?? '', favourite: false },
          anna,
        ),
      ),
    ).toBe('conflict:selection_sent');
    const admin = await run(kernel.run(commands.gallery.view, { galleryId }, site.owner));
    const seat = admin.viewers.find((viewer) => viewer.isClient);
    expect(seat?.submittedCount).toBe(1);
    expect(seat?.favourites).toEqual([photo1?.photo]);
    await run(
      kernel.run(
        commands.gallery.reopenSelection,
        { galleryId, viewerId: seat?.id ?? '' },
        site.owner,
      ),
    );
    expect(
      (await run(kernel.run(commands.gallery.portalView, { ref }, anna))).submitted,
    ).toBeNull();
  });

  it('downloads what the studio chose, makes one ZIP of it, and offers nothing once it closes', async () => {
    const [first] = (await run(kernel.run(commands.gallery.portalView, { ref }, anna))).photos;
    const one = await run(
      kernel.run(commands.gallery.download, { ref, photo: first?.photo ?? '' }, anna),
    );
    expect(one.name).toBe('first.jpg');
    expect(one.key).toMatch(/\/original$/);
    expect(await run(kernel.run(commands.gallery.requestZip, { ref }, anna))).toEqual({
      state: 'building',
    });
    expect(await run(kernel.run(commands.gallery.requestZip, { ref }, anna))).toEqual({
      state: 'building',
    });
    const state = await run(kernel.run(commands.gallery.zipState, { ref }, anna));
    expect([state.state, state.photoCount, state.key]).toEqual(['building', 2, null]);

    await run(
      kernel.run(
        commands.gallery.update,
        {
          galleryId,
          title: 'Anna’s wedding',
          watermark: true,
          downloads: 'none',
          selecting: true,
          selectionMax: null,
          openUntil: '2026-11-30',
        },
        site.owner,
      ),
    );
    expect(
      await codeOf(kernel.run(commands.gallery.download, { ref, photo: first?.photo ?? '' }, anna)),
    ).toBe('forbidden:no_downloads');
    const closed = site.kernelAt(new Date('2026-12-01T00:00:00Z'));
    const after = await run(closed.run(commands.gallery.portalView, { ref }, anna));
    expect([after.open, after.photos.length, after.lastDay]).toEqual([false, 0, '2026-11-30']);
  });

  it('is found by nobody of another studio', async () => {
    const outsider = asClient(other.studioId, anna.viewerId, anna.clientId);
    expect(await codeOf(kernel.run(commands.gallery.portalView, { ref }, outsider))).toBe(
      'not_found:gallery',
    );
  });
});

describe('a gallery photograph that is erased', () => {
  it('names its private sizes and proofs for the job, and leaves the gallery', async () => {
    const { assetId } = await run(
      kernel.run(
        commands.gallery.beginUpload,
        { ...photo, fileName: 'third.jpg', galleryId },
        site.owner,
      ),
    );
    await run(kernel.run(commands.asset.completeUpload, { assetId, multipart: null }, site.owner));
    await run(kernel.run(commands.asset.recordProcessed, { assetId, ...processed }, jobs(site)));
    const { photos } = await run(kernel.run(commands.gallery.view, { galleryId }, site.owner));
    const name = photos.find((each) => each.assetId === assetId)?.publicId ?? '';
    await run(kernel.run(commands.asset.remove, { assetId }, site.owner));
    await approve(kernel.run(commands.asset.erase, { assetId }, site.owner));
    const job = await run(kernel.run(commands.asset.erasingJob, { assetId }, jobs(site)));
    expect(job.files?.derivatives).toEqual([]);
    expect(job.files?.privateSizes).toEqual([
      `galleries/${name}/1/480.webp`,
      `galleries/${name}/1/1600.webp`,
      `galleries/${name}/1/2400.webp`,
      `galleries/${name}/1/proof-480.webp`,
      `galleries/${name}/1/proof-1600.webp`,
      `galleries/${name}/1/web.jpg`,
    ]);
    await run(kernel.run(commands.asset.recordErased, { assetId }, jobs(site)));
    const after = await run(kernel.run(commands.gallery.view, { galleryId }, site.owner));
    expect(after.photos.map((each) => each.assetId)).not.toContain(assetId);
    expect(after.removedPhotos).toBe(0);
  });
});
