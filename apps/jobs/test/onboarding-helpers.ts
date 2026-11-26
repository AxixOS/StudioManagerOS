/**
 * What the onboarding tests of the jobs app share: Postgres, the local object
 * store, the fixture websites, and a new studio for every run.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAi, standInModel, type Model } from '@studio/ai';
import { commands, registry } from '@studio/core';
import {
  createKernel,
  createRelay,
  type Kernel,
  type SystemActor,
  type UserActor,
} from '@studio/core/kernel';
import { asUser, recordingSink } from '@studio/core/testing';
import { connectDatabase, type Database } from '@studio/db';
import { demoPeople } from '@studio/db/local';
import { createStorage, storageConfig, type Storage } from '@studio/storage';
import { startLocalStore, type LocalStore } from '@studio/storage/local';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { processUpload } from '../src/functions/media/image-process.ts';
import type { Run } from '../src/functions/onboarding/run.ts';
import { createFetcher, type Fetcher } from '../src/outbound/fetcher.ts';

export interface Bench {
  db: Database;
  kernel: Kernel;
  storage: Storage;
  fetcher: Fetcher;
  fixtures: FixtureSites;
  /** Everything a step of a run needs, with the stand-in model unless another is given. */
  deps(model?: Model): {
    kernel: Kernel;
    storage: Storage;
    fetcher: Fetcher;
    ai: ReturnType<typeof createAi>;
    places: { baseUrl: string; apiKey: string };
    robotsName: string;
    processNow: (file: { studioId: string; assetId: string }) => Promise<unknown>;
  };
  close(): Promise<void>;
}

export const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

export async function done<Output>(
  work: Promise<{ status: string; output?: Output }>,
): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('The command did not run.');
  return result.output as Output;
}

export async function openBench(postgresUrl: string): Promise<Bench> {
  const db = connectDatabase({ url: postgresUrl, environment: 'test' });
  const kernel = createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }) });
  const dataDir = await mkdtemp(join(tmpdir(), 'studio-jobs-onboarding-'));
  const store: LocalStore = await startLocalStore({
    environment: 'test',
    port: 0,
    dataDir,
    allowedOrigins: [],
  });
  const storage = createStorage(storageConfig(store.env as Parameters<typeof storageConfig>[0]));
  const fixtures = await startFixtureSites();
  const fetcher = createFetcher({
    userAgent: 'studio-reader-test/1.0',
    localHosts: fixtures.env.OUTBOUND_LOCAL_HOSTS.split(','),
  });

  return {
    db,
    kernel,
    storage,
    fetcher,
    fixtures,
    deps: (model = standInModel()) => ({
      kernel,
      storage,
      fetcher,
      // Metered the way the jobs app meters: through the command layer, inside the studio.
      ai: createAi({
        model,
        ledger: {
          budgetLeft: async (studioId, purpose) =>
            (await done(kernel.run(commands.ai.budget, { purpose }, asJobs(studioId)))).left,
          record: async (studioId, usage) => {
            await kernel.run(commands.ai.recordUsage, usage, asJobs(studioId));
          },
        },
      }),
      places: { baseUrl: fixtures.env.PLACES_URL, apiKey: 'stand-in', standIn: true },
      robotsName: 'studio-reader-test',
      // The image job, run at once instead of when its event arrives.
      processNow: (file) => processUpload({ kernel, storage }, file),
    }),
    async close() {
      await fetcher.close();
      await fixtures.stop();
      storage.close();
      await store.stop();
      await db.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

export interface Studio {
  studioId: string;
  owner: UserActor;
  visitor: { kind: 'visitor'; door: 'site'; studioId: string };
}

let counter = 0;

/** A studio that has nothing yet: no pages, no services, no attempts. */
export async function newStudio(bench: Bench): Promise<Studio> {
  counter += 1;
  const person = { userId: demoPeople.ownerA.id, email: demoPeople.ownerA.email };
  const { studioId } = await done(
    bench.kernel.run(
      commands.studio.create,
      {
        slug: `reader-${String(counter)}-${String(Date.now()).slice(-7)}`,
        name: 'Studio Lichtwerk (test)',
        defaultLocale: 'de',
        timeZone: 'Europe/Vienna',
        currency: 'EUR',
      },
      asUser({ ...person, studioId: null, role: null }),
    ),
  );
  return {
    studioId,
    owner: asUser({ ...person, studioId, role: 'owner' }),
    visitor: { kind: 'visitor', door: 'site', studioId },
  };
}

/** The studio gives an address, as it would on the screen. */
export async function startRun(bench: Bench, studio: Studio, url: string): Promise<Run> {
  const started = await done(bench.kernel.run(commands.onboarding.start, { url }, studio.owner));
  return { studioId: studio.studioId, runId: started.id };
}

export const statusOf = async (bench: Bench, studio: Studio) => {
  const { run } = await done(bench.kernel.run(commands.onboarding.status, {}, studio.owner));
  if (run === null) throw new Error('The studio has no run.');
  return run;
};

/** Every price anywhere in the studio's pages, as written into their blocks. */
export async function pricesOnPages(bench: Bench, studio: Studio): Promise<number[]> {
  const { pages } = await done(bench.kernel.run(commands.page.list, {}, studio.owner));
  const amounts: number[] = [];
  for (const page of pages) {
    const version = await done(
      bench.kernel.run(commands.page.get, { pageId: page.id }, studio.owner),
    );
    for (const [, amount] of JSON.stringify(version.document).matchAll(/"amountMinor":(\d+)/g)) {
      amounts.push(Number(amount));
    }
  }
  return amounts.sort((a, b) => a - b);
}
