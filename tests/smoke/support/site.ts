/**
 * Helpers for tests of studios' public sites.
 *
 * A public site is reached by its own host name. On this machine and in CI
 * that is `<slug>.localhost`: the browser resolves every `*.localhost` name to
 * this computer by itself, so no DNS is involved.
 *
 * A test that changes a site does it to a studio of its own. `seedSite` gives
 * that studio two pages through the command layer, as its owner, the way the
 * admin does: the test then publishes and unpublishes through the screen.
 */
import { localBuckets, localDatabaseUrl, localDev, localStorageUrl } from '@studio/config/env';
import { commands, registry } from '@studio/core';
import { createKernel, createRelay, type UserActor } from '@studio/core/kernel';
import { sampleBlocks } from '@studio/core/testing';
import { connectDatabase, queries, type Database } from '@studio/db';
import { runSql } from '@studio/db/local';
import { createStorage } from '@studio/storage';
import type { Page } from '@playwright/test';
import { SMOKE } from './ports.ts';

/** The address of a page on a studio's host, in the test environment. */
export const siteUrl = (host: string, path = '/'): string =>
  `http://${host}:${SMOKE.test.webPort}${path}`;

/** The host a studio made by a test gets: its slug under the sites domain. */
export const hostOf = (slug: string): string => `${slug}.localhost`;

/** `#A5442B` → `rgb(165, 68, 43)`, the way a browser reports a colour. */
export function rgb(hex: string): string {
  const channel = (start: number): number => Number.parseInt(hex.slice(start, start + 2), 16);
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

/** The value of one of the look's custom properties on the page, e.g. `--site-brand`. */
export const cssVariable = (page: Page, name: string): Promise<string> =>
  page.evaluate(
    (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
    name,
  );

/** The block types on the page, in the order they are drawn. */
export const blocksOn = (page: Page): Promise<(string | null)[]> =>
  page
    .locator('[data-block]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-block')));

export const testDatabase = {
  app: localDatabaseUrl(localDev.appUser, { port: SMOKE.test.postgresPort }),
  superuser: localDatabaseUrl(localDev.superuser, { port: SMOKE.test.postgresPort }),
};

/** Where the test environment's object store keeps a studio's uploads, and where the public reads sizes. */
export const testStore = {
  originalsUrl: `${localStorageUrl(SMOKE.test.storagePort)}/${localBuckets('test').originals}`,
  mediaUrl: `${localStorageUrl(SMOKE.test.storagePort)}/${localBuckets('test').derivatives}`,
};

/** Where the untouched files of a studio lie in storage. Asked of the database, as nothing public says it. */
export async function originalKeysOf(studioId: string): Promise<string[]> {
  const rows = await runSql<{ original_key: string }>(
    testDatabase.superuser,
    `select original_key from assets where studio_id = $1 order by id`,
    [studioId],
  );
  return rows.map((row) => row.original_key);
}

/**
 * Whether an untouched file is still in the private bucket. Asked with the
 * test environment's own key: the bucket answers nobody else, and tells a
 * stranger the same thing whether the file is there or not.
 */
export async function originalIsStored(key: string): Promise<boolean> {
  const storage = createStorage({
    endpoint: localStorageUrl(SMOKE.test.storagePort),
    region: localDev.storage.region,
    accessKeyId: localDev.storage.accessKeyId,
    secretAccessKey: localDev.storage.secretAccessKey,
    buckets: localBuckets('test'),
    mediaUrl: testStore.mediaUrl,
  });
  try {
    return (await storage.head('originals', key)) !== undefined;
  } finally {
    storage.close();
  }
}

export interface SeededSite {
  studioId: string;
  host: string;
  /** Live from the start. */
  home: { title: string; path: string };
  /** A draft: the test publishes it through the admin. */
  prices: { title: string; path: string };
  /** Live from the start, with a gallery of three drawn pictures. Only with `gallery: true`. */
  work: { title: string; path: string; heading: string };
  /**
   * Live from the start, with a booking block, a type and opening hours every day. Only with
   * `booking: true`; with `vouchers: true` too, the voucher shop stands under the booking block.
   */
  book: { title: string; path: string; type: string; thanks: string };
  /** Live from the start, with a contact form that asks for a company. Only with `contact: true`. */
  contact: { title: string; path: string; heading: string; thanks: string };
}

/**
 * Gives the studio `slug` a homepage that is live and a price page that is a
 * draft. Everything goes through the command layer as the studio's owner;
 * publishing the homepage is proposed and approved, as a person would.
 */
export async function seedSite(
  ownerEmail: string,
  slug: string,
  options: { gallery?: boolean; contact?: boolean; booking?: boolean; vouchers?: boolean } = {},
): Promise<SeededSite> {
  const db = connectDatabase({ url: testDatabase.app, environment: 'test', maxConnections: 2 });
  try {
    const { owner, kernel, membership } = await asOwner(db, ownerEmail, slug);

    const home = { title: 'Home', path: '/' };
    const prices = { title: 'Prices', path: '/prices' };
    const work = { title: 'Work', path: '/work', heading: sampleBlocks.portfolio.heading ?? '' };
    const contact = {
      title: 'Contact',
      path: '/contact',
      heading: sampleBlocks.form.heading,
      thanks: sampleBlocks.form.thanks,
    };
    const created = await kernel.run(
      commands.page.create,
      {
        locale: 'en',
        path: home.path,
        navOrder: null,
        document: {
          title: home.title,
          seoTitle: null,
          seoDescription: null,
          blocks: [
            { ...sampleBlocks.hero, actions: [{ label: 'See prices', href: prices.path }] },
            sampleBlocks.faq,
            { ...sampleBlocks.cta, secondaryAction: { label: 'See prices', href: prices.path } },
          ],
        },
      },
      owner,
    );
    if (created.status !== 'done') throw new Error('The homepage was not created.');
    const proposed = await kernel.run(
      commands.page.publish,
      { pageId: created.output.id, version: 1 },
      owner,
    );
    if (proposed.status !== 'proposed') throw new Error('Publishing must be proposed.');
    await kernel.approve(proposed.proposal.id, owner);

    await kernel.run(
      commands.page.create,
      {
        locale: 'en',
        path: prices.path,
        navOrder: 1,
        document: {
          title: prices.title,
          seoTitle: null,
          seoDescription: null,
          blocks: [sampleBlocks['price-list']],
        },
      },
      owner,
    );
    if (options.gallery === true) {
      const gallery = await kernel.run(
        commands.page.create,
        {
          locale: 'en',
          path: work.path,
          navOrder: 2,
          document: {
            title: work.title,
            seoTitle: null,
            seoDescription: null,
            blocks: [sampleBlocks.portfolio],
          },
        },
        owner,
      );
      if (gallery.status !== 'done') throw new Error('The gallery page was not created.');
      const live = await kernel.run(
        commands.page.publish,
        { pageId: gallery.output.id, version: 1 },
        owner,
      );
      if (live.status !== 'proposed') throw new Error('Publishing must be proposed.');
      await kernel.approve(live.proposal.id, owner);
    }
    if (options.contact === true) {
      const page = await kernel.run(
        commands.page.create,
        {
          locale: 'en',
          path: contact.path,
          navOrder: 3,
          document: {
            title: contact.title,
            seoTitle: null,
            seoDescription: null,
            blocks: [sampleBlocks.form],
          },
        },
        owner,
      );
      if (page.status !== 'done') throw new Error('The contact page was not created.');
      const live = await kernel.run(
        commands.page.publish,
        { pageId: page.output.id, version: 1 },
        owner,
      );
      if (live.status !== 'proposed') throw new Error('Publishing must be proposed.');
      await kernel.approve(live.proposal.id, owner);
    }
    const book = {
      title: 'Book',
      path: '/book',
      type: 'Portrait session',
      thanks: sampleBlocks.booking.thanks,
    };
    if (options.booking === true) {
      await kernel.run(
        commands.bookingType.add,
        {
          name: book.type,
          description: 'An hour in the studio.',
          durationMinutes: 60,
          bufferBeforeMinutes: 0,
          bufferAfterMinutes: 0,
          noticeMinutes: 60,
          horizonDays: 30,
          dailyCap: null,
          stepMinutes: 60,
          location: 'In the studio',
          price: { amountMinor: 18_000, currency: 'EUR' },
          cancelUntilHours: 48,
          bookable: true,
        },
        owner,
      );
      // Open every day, so the tests hold whatever day they run on.
      await kernel.run(
        commands.booking.setHours,
        {
          hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            startMinute: 480,
            endMinute: 1200,
          })),
        },
        owner,
      );
      const page = await kernel.run(
        commands.page.create,
        {
          locale: 'en',
          path: book.path,
          navOrder: 4,
          document: {
            title: book.title,
            seoTitle: null,
            seoDescription: null,
            blocks:
              options.vouchers === true
                ? [sampleBlocks.booking, sampleBlocks['voucher-shop']]
                : [sampleBlocks.booking],
          },
        },
        owner,
      );
      if (page.status !== 'done') throw new Error('The booking page was not created.');
      const live = await kernel.run(
        commands.page.publish,
        { pageId: page.output.id, version: 1 },
        owner,
      );
      if (live.status !== 'proposed') throw new Error('Publishing must be proposed.');
      await kernel.approve(live.proposal.id, owner);
    }
    return { studioId: membership.studioId, host: hostOf(slug), home, prices, work, contact, book };
  } finally {
    await db.close();
  }
}

/** The studio's owner as the command layer knows them, and a kernel to act through. */
export async function asOwner(db: Database, ownerEmail: string, slug: string) {
  const person = await db.withPlatform((tx) => queries.identity.findPersonByEmail(tx, ownerEmail));
  if (person === undefined) throw new Error(`Nobody has signed up as ${ownerEmail}.`);
  const membership = (await db.membershipsOf(person.id)).find((entry) => entry.slug === slug);
  if (membership === undefined) throw new Error(`${ownerEmail} is not a member of ${slug}.`);

  const owner: UserActor = {
    kind: 'user',
    door: 'ui',
    userId: person.id,
    email: ownerEmail,
    studioId: membership.studioId,
    role: membership.role,
  };
  // These commands emit no events, so nothing needs to reach the job system.
  const relay = createRelay({ db, sink: { send: () => Promise.resolve() } });
  return { owner, membership, kernel: createKernel({ db, registry, relay }) };
}

/** Gives a studio a second host of its own, already proven, the way a custom domain will be. */
export async function addSecondHost(studioId: string, host: string): Promise<void> {
  await runSql(
    testDatabase.superuser,
    `insert into domains (studio_id, host, kind, verified_at) values ($1, $2, 'custom', now())`,
    [studioId, host],
  );
}
