/**
 * A studio of its own for the site tests, so they never meet the demo
 * studios' pages, and the few steps every test repeats.
 */
import type { Database } from '@studio/db';
import { demoPeople } from '@studio/db/local';
import { commands, registry } from '../src/commands.ts';
import {
  createKernel,
  createRelay,
  type Kernel,
  type SiteVisitorActor,
  type UserActor,
} from '../src/kernel/index.ts';
import type { PageDocument } from '../src/site/domain/index.ts';
import { asUser, asVisitor, recordingSink, sampleBlocks } from '../src/testing/index.ts';
import { openDatabase } from './helpers.ts';

export interface SiteHarness {
  db: Database;
  kernel: Kernel;
  /** A kernel on the same database whose clock the test sets. */
  kernelAt(now: Date): Kernel;
  studioId: string;
  host: string;
  owner: UserActor;
  staff: UserActor;
  assistant: UserActor;
  visitor: SiteVisitorActor;
  close(): Promise<void>;
}

/** Creates the studio `<slug>` with a demo person as its owner. */
export async function createSiteHarness(
  slug: string,
  options: { currency?: string; timeZone?: string } = {},
): Promise<SiteHarness> {
  const db = openDatabase();
  const relay = createRelay({ db, sink: recordingSink() });
  const kernel = createKernel({ db, registry, relay });
  const person = { userId: demoPeople.ownerB.id, email: demoPeople.ownerB.email };

  const created = await kernel.run(
    commands.studio.create,
    {
      slug,
      name: `Studio ${slug} (test)`,
      defaultLocale: 'de',
      timeZone: options.timeZone ?? 'Europe/Vienna',
      currency: options.currency ?? 'EUR',
    },
    asUser({ ...person, studioId: null, role: null }),
  );
  if (created.status !== 'done') throw new Error('The test studio was not created.');
  const { studioId } = created.output;
  const member = (role: UserActor['role']): UserActor => asUser({ ...person, studioId, role });

  return {
    db,
    kernel,
    kernelAt: (now) => createKernel({ db, registry, relay, now: () => now }),
    studioId,
    host: `${slug}.localhost`,
    owner: member('owner'),
    staff: member('staff'),
    assistant: member('assistant'),
    visitor: asVisitor(studioId),
    close: () => db.close(),
  };
}

export const document = (title: string, overrides: Partial<PageDocument> = {}): PageDocument => ({
  title,
  seoTitle: null,
  seoDescription: null,
  blocks: [{ ...sampleBlocks.faq, heading: `Questions about ${title}` }],
  ...overrides,
});

interface NewPage {
  path: string;
  title: string;
  locale?: 'de' | 'en';
  navOrder?: number | null;
  translationOf?: string;
  document?: Partial<PageDocument>;
}

/** Adds a page as a draft and returns its id. */
export async function createPage(site: SiteHarness, page: NewPage): Promise<string> {
  const result = await site.kernel.run(
    commands.page.create,
    {
      locale: page.locale ?? 'de',
      path: page.path,
      navOrder: page.navOrder ?? null,
      ...(page.translationOf === undefined ? {} : { translationOf: page.translationOf }),
      document: document(page.title, page.document),
    },
    site.owner,
  );
  if (result.status !== 'done') throw new Error('page.create did not run.');
  return result.output.id;
}

/** Publishes a version the way a person does: propose, then approve. */
export async function publish(site: SiteHarness, pageId: string, version = 1): Promise<void> {
  const proposed = await site.kernel.run(commands.page.publish, { pageId, version }, site.owner);
  if (proposed.status !== 'proposed') throw new Error('page.publish must be proposed.');
  await site.kernel.approve(proposed.proposal.id, site.owner);
}

/** What a visitor is answered at `path`: the site's frame, and the page or `null`. */
export async function visit(site: SiteHarness, path: string, kernel: Kernel = site.kernel) {
  const result = await kernel.run(commands.site.viewPage, { path }, site.visitor);
  if (result.status !== 'done') throw new Error('site.view-page did not run.');
  return result.output;
}

/** The live page at `path`. For tests that expect one to be there. */
export async function view(site: SiteHarness, path: string, kernel: Kernel = site.kernel) {
  const { site: frame, page } = await visit(site, path, kernel);
  if (page === null) throw new Error(`Nothing is live at ${path}.`);
  return { site: frame, page };
}

export const isLive = async (site: SiteHarness, path: string): Promise<boolean> =>
  (await visit(site, path)).page !== null;
