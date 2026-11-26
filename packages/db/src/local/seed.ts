import { randomUUID } from 'node:crypto';
import type { Database, StudioTx } from '../client.ts';
import { audit, booking, identity, members, redirects, site, studios } from '../queries/index.ts';
import type { MemberRole } from '../schema/index.ts';
import { demoSites, type DemoPage, type DemoSite } from './demo-site/index.ts';
import { demoBooking } from './demo-site/booking.ts';
import { isOutOfDate, SEED, SEED_PHOTOGRAPHS } from './demo-site/refresh.ts';
import { withPhotographs, type PlacedPhotograph } from './demo-site/photographs.ts';

/**
 * Two invented studios and their people, for tests, the smoke suite and local
 * development. They exist so every test can ask: can studio A see anything of
 * studio B? Nothing here describes a real business or a real person, and the
 * addresses use the reserved `.example` domain, so no mail can ever reach anyone.
 */
export const demoPeople = {
  ownerA: {
    id: '0193a000-0000-7000-8000-0000000000a1',
    name: 'Nora Nord (demo)',
    email: 'owner@atelier-nord.example',
  },
  staffA: {
    id: '0193a000-0000-7000-8000-0000000000a2',
    name: 'Sam Sommer (demo)',
    email: 'staff@atelier-nord.example',
  },
  ownerB: {
    id: '0193b000-0000-7000-8000-0000000000b1',
    name: 'Harper Light (demo)',
    email: 'owner@harbour-light.example',
  },
} as const;

type DemoPerson = (typeof demoPeople)[keyof typeof demoPeople];

export const demoStudios = {
  a: {
    id: '0193a000-0000-7000-8000-00000000000a',
    slug: 'atelier-nord',
    name: 'Atelier Nord (demo)',
    defaultLocale: 'de',
    timeZone: 'Europe/Berlin',
    currency: 'EUR',
    host: 'atelier-nord.localhost',
    team: [
      { person: demoPeople.ownerA, role: 'owner' },
      { person: demoPeople.staffA, role: 'staff' },
    ],
  },
  b: {
    id: '0193b000-0000-7000-8000-00000000000b',
    slug: 'harbour-light',
    name: 'Harbour Light Studio (demo)',
    defaultLocale: 'en',
    timeZone: 'Europe/London',
    currency: 'GBP',
    host: 'harbour-light.localhost',
    team: [{ person: demoPeople.ownerB, role: 'owner' }],
  },
} as const satisfies Record<
  string,
  { team: readonly { person: DemoPerson; role: MemberRole }[] } & Record<string, unknown>
>;

/** The edition of the block vocabulary the demo pages are written in (`PAGE_SCHEMA_VERSION` in the command layer). */
const DEMO_SCHEMA_VERSION = 1;

/**
 * Brings the pages of a studio that was seeded earlier up to date with the
 * demo content, where the seed is still a page's only author (`isOutOfDate`).
 * Each page that changed gets a new version, live at once if the page is live.
 *
 * A demo page the studio does not have yet (the demo grew a page since) is
 * added, live, unless its address is taken: by a page, or by a redirect a
 * person made. A translation is added only as part of the first seed. Returns
 * how many pages changed or were added.
 */
export async function refreshDemoPages(
  tx: StudioTx,
  studioId: string,
  pages: readonly DemoPage[],
  now: Date,
): Promise<number> {
  let refreshed = 0;
  for (const page of pages) {
    const row = await site.findPageByPath(tx, page.path);
    if (row === undefined) {
      const taken = (await redirects.findRedirectFrom(tx, page.path)) !== undefined;
      if (taken || page.translationOf !== undefined) continue;
      await addDemoPage(tx, studioId, page, randomUUID(), now);
      refreshed += 1;
      continue;
    }
    if (row.publishedVersionId === null) continue;
    const latest = await site.latestPageVersion(tx, row.id);
    if (latest === undefined) continue;
    const versions = [latest];
    for (let number = latest.version - 1; number >= 1; number -= 1) {
      const version = await site.findPageVersion(tx, row.id, number);
      if (version !== undefined) versions.push(version);
    }
    if (!isOutOfDate(versions, page)) continue;
    const version = await site.insertPageVersion(tx, {
      studioId,
      pageId: row.id,
      version: latest.version + 1,
      schemaVersion: DEMO_SCHEMA_VERSION,
      title: page.title,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
      blocks: page.blocks,
      createdByType: 'system',
      createdById: SEED,
    });
    await site.setPublishedVersion(tx, row.id, version.id, now);
    refreshed += 1;
  }
  return refreshed;
}

/** Puts one demo page online in its first version, in the group `groupId`. */
async function addDemoPage(
  tx: StudioTx,
  studioId: string,
  page: DemoPage,
  groupId: string,
  now: Date,
): Promise<void> {
  const row = await site.insertPage(tx, {
    studioId,
    groupId,
    locale: page.locale,
    kind: page.kind ?? 'page',
    path: page.path,
    navOrder: page.navOrder,
  });
  const version = await site.insertPageVersion(tx, {
    studioId,
    pageId: row.id,
    version: 1,
    schemaVersion: DEMO_SCHEMA_VERSION,
    title: page.title,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    blocks: page.blocks,
    createdByType: 'system',
    createdById: SEED,
  });
  await site.setPublishedVersion(tx, row.id, version.id, now);
}

/** Puts a demo studio's site online: its look and every page, each live in its first version. */
async function seedSite(tx: StudioTx, studioId: string, demo: DemoSite, now: Date): Promise<void> {
  if ((await site.listPages(tx)).length > 0) return;
  await site.saveSiteLook(tx, { studioId, ...demo.look, now });

  const groups = new Map<string, string>();
  for (const page of demo.pages) {
    // A translation joins the group of the page it translates.
    const groupId =
      page.translationOf === undefined ? randomUUID() : groups.get(page.translationOf);
    if (groupId === undefined) {
      throw new Error(
        `Demo page "${page.key}" translates "${page.translationOf}", which comes later.`,
      );
    }
    groups.set(page.key, groupId);
    await addDemoPage(tx, studioId, page, groupId, now);
  }
}

/**
 * Seeds through the same doors the application uses (`app_user`, `withPlatform`
 * for accounts, `withStudio` for everything a studio owns), so the seed itself
 * proves that those doors are enough. Safe to call again: whatever already
 * exists is left alone. (Wording that changed since is a separate step,
 * `refreshDemoStudios`, so that it can run in order with the photographs.)
 */
export async function seedDemoStudios(db: Database): Promise<void> {
  await db.withPlatform(async (tx) => {
    for (const person of Object.values(demoPeople)) {
      const existing = await identity.findPersonByEmail(tx, person.email);
      if (existing === undefined) await identity.insertVerifiedPerson(tx, person);
    }
  });

  for (const [key, studio] of Object.entries(demoStudios) as [
    keyof typeof demoStudios,
    (typeof demoStudios)[keyof typeof demoStudios],
  ][]) {
    await db.withStudio(studio.id, async (tx) => {
      const now = new Date();
      if ((await studios.currentStudio(tx, studio.id)) === undefined) {
        await studios.insertStudio(tx, {
          id: studio.id,
          slug: studio.slug,
          name: studio.name,
          defaultLocale: studio.defaultLocale,
          timeZone: studio.timeZone,
          currency: studio.currency,
        });
        await studios.insertPrimarySubdomain(tx, { studioId: studio.id, host: studio.host, now });
        await audit.insertAuditEntry(tx, {
          studioId: studio.id,
          actorType: 'system',
          actorId: 'seed',
          door: 'system',
          action: 'studio.seed',
          entityType: 'studio',
          entityId: studio.id,
          outcome: 'ok',
        });
      }
      for (const { person, role } of studio.team) {
        if ((await members.findMemberByUser(tx, person.id)) === undefined) {
          await members.insertMember(tx, { studioId: studio.id, userId: person.id, role });
        }
      }
      await seedSite(tx, studio.id, demoSites[key], now);
      // What can be booked, once: a studio that has booking types keeps its own.
      if ((await booking.listBookingTypes(tx)).length === 0) {
        for (const type of demoBooking[key].types) {
          await booking.insertBookingType(tx, {
            ...type,
            bookable: true,
            studioId: studio.id,
            now,
          });
        }
        await booking.replaceOpeningHours(tx, studio.id, demoBooking[key].hours);
      }
    });
  }
}

/** Brings both demo studios' pages up to date with the demo content. Returns how many changed. */
export async function refreshDemoStudios(db: Database): Promise<number> {
  let refreshed = 0;
  for (const [key, studio] of Object.entries(demoStudios) as [
    keyof typeof demoStudios,
    (typeof demoStudios)[keyof typeof demoStudios],
  ][]) {
    refreshed += await db.withStudio(studio.id, (tx) =>
      refreshDemoPages(tx, studio.id, demoSites[key].pages, new Date()),
    );
  }
  return refreshed;
}

/**
 * Puts photographs in place of the drawn pictures on a demo studio's live
 * pages, as a new version of each page that changes. A page somebody has an
 * unpublished draft of is left alone. Returns how many pages changed.
 *
 * Like the rest of the seed this writes without the command layer, so the
 * caller must hand in only photographs that are ready and described.
 */
export async function showDemoPhotographs(
  db: Database,
  studioId: string,
  placed: ReadonlyMap<string, PlacedPhotograph>,
): Promise<number> {
  return db.withStudio(studioId, async (tx) => {
    let changed = 0;
    for (const { page } of await site.listPages(tx)) {
      if (page.publishedVersionId === null) continue;
      const live = await site.findPageVersionById(tx, page.publishedVersionId);
      const latest = await site.latestPageVersion(tx, page.id);
      if (live === undefined || latest === undefined || latest.id !== live.id) continue;
      const blocks = withPhotographs(live.blocks, page.locale, placed) as unknown[];
      if (JSON.stringify(blocks) === JSON.stringify(live.blocks)) continue;
      const version = await site.insertPageVersion(tx, {
        studioId,
        pageId: page.id,
        version: live.version + 1,
        schemaVersion: live.schemaVersion,
        title: live.title,
        seoTitle: live.seoTitle,
        seoDescription: live.seoDescription,
        blocks,
        createdByType: 'system',
        createdById: SEED_PHOTOGRAPHS,
      });
      await site.setPublishedVersion(tx, page.id, version.id, new Date());
      changed += 1;
    }
    return changed;
  });
}
