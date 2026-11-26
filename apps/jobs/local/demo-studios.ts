// Keeps the two demo studios current on this machine. `pnpm dev` runs it once
// the job system is up, and `pnpm demo:update` runs it by hand.
//
//   1. Wording. A database seeded earlier still says what the demo content
//      said then. Pages the seed alone has written are brought up to date.
//   2. Photographs (plan decision 28). If `.local/sample-photos/` exists, its
//      files go the way a studio's own uploads go: through the upload commands
//      into storage, where the running image job makes their sizes. Then they
//      take the place of the drawn pictures on the demo pages.
//
// The order matters, which is why one script does both: new wording arrives
// with drawings, and the photographs are put in place after it.
//
// Safe to run again: a photograph already in a library is left alone. Without
// the folder the demo sites keep their drawings, as they do in CI.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commands, type AssetDto } from '@studio/core';
import type { UserActor } from '@studio/core/kernel';
import { queries } from '@studio/db';
import {
  demoPhotographs,
  demoStudios,
  refreshDemoStudios,
  showDemoPhotographs,
  type DemoPhotograph,
  type PlacedPhotograph,
} from '@studio/db/local';
import { createContainer, type Container } from '../src/container.ts';

const folder = fileURLToPath(new URL('../../../.local/sample-photos/', import.meta.url));
const SEED_WAIT_MS = 2 * 60_000;
const SIZES_WAIT_MS = 10 * 60_000;

type StudioKey = keyof typeof demoStudios;
const keys = Object.keys(demoStudios) as StudioKey[];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The demo studio's owner, as the admin would know that person. */
function ownerOf(key: StudioKey): UserActor {
  const studio = demoStudios[key];
  const { person } = studio.team[0];
  return {
    kind: 'user',
    door: 'ui',
    userId: person.id,
    email: person.email,
    role: 'owner',
    studioId: studio.id,
  };
}

async function done<Output>(work: Promise<{ status: string; output?: Output }>): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('A command asked for approval. None is expected.');
  return result.output as Output;
}

/**
 * The database's own start script seeds each studio in one transaction, so a
 * studio that can be seen has all its pages.
 */
async function untilSeeded(c: Container): Promise<void> {
  const deadline = Date.now() + SEED_WAIT_MS;
  for (;;) {
    const seen = await Promise.all(
      keys.map((key) =>
        c.db.withStudio(demoStudios[key].id, (tx) =>
          queries.studios.currentStudio(tx, demoStudios[key].id),
        ),
      ),
    );
    if (seen.every((studio) => studio !== undefined)) return;
    if (Date.now() > deadline) throw new Error('The demo studios are not in the database.');
    await sleep(500);
  }
}

/** Every photograph in the studio's library, by file name. */
async function library(c: Container, owner: UserActor): Promise<Map<string, AssetDto>> {
  const byName = new Map<string, AssetDto>();
  let before: string | undefined;
  do {
    const page = await done(
      c.kernel.run(commands.asset.list, before === undefined ? {} : { before }, owner),
    );
    for (const asset of page.assets) {
      // Newest first, and a refused file can be uploaded again: keep the newest that worked.
      if (asset.status !== 'failed' && !byName.has(asset.fileName)) {
        byName.set(asset.fileName, asset);
      }
    }
    before = page.next ?? undefined;
  } while (before !== undefined);
  return byName;
}

async function upload(c: Container, owner: UserActor, file: string, body: Buffer): Promise<void> {
  const contentType = 'image/jpeg';
  const begun = await done(
    c.kernel.run(
      commands.asset.beginUpload,
      { fileName: file, contentType, byteSize: body.length },
      owner,
    ),
  );
  if (begun.partSize !== null) {
    throw new Error(`${file} is too large to send in one piece. Choose a smaller file.`);
  }
  await c.storage.put({ bucket: 'originals', key: begun.key, body, contentType });
  await done(
    c.kernel.run(commands.asset.completeUpload, { assetId: begun.assetId, multipart: null }, owner),
  );
}

async function showPhotographs(c: Container, key: StudioKey): Promise<string | undefined> {
  const studio = demoStudios[key];
  const owner = ownerOf(key);
  const wanted: readonly DemoPhotograph[] = demoPhotographs[key];
  const present = wanted.filter((photograph) =>
    existsSync(join(folder, studio.slug, photograph.file)),
  );
  if (present.length === 0) return undefined;

  let known = await library(c, owner);
  let sent = 0;
  for (const photograph of present) {
    if (known.has(photograph.file)) continue;
    const body = readFileSync(join(folder, studio.slug, photograph.file));
    await upload(c, owner, photograph.file, body);
    sent += 1;
  }

  // The image job of the running stack makes the sizes. Wait for it, as the admin's screen does.
  const deadline = Date.now() + SIZES_WAIT_MS;
  const unfinished = (): string[] =>
    present
      .filter((photograph) => known.get(photograph.file)?.status !== 'ready')
      .map((photograph) => photograph.file);
  known = await library(c, owner);
  while (unfinished().length > 0) {
    if (Date.now() > deadline) {
      throw new Error(
        `${studio.name}: still waiting for ${unfinished().join(', ')}. Is \`pnpm dev\` running?`,
      );
    }
    await sleep(1500);
    known = await library(c, owner);
  }

  const placed = new Map<string, PlacedPhotograph>();
  for (const photograph of present) {
    const asset = known.get(photograph.file);
    if (asset === undefined) continue;
    if (asset.alt === null) {
      const alt =
        studio.defaultLocale === 'de'
          ? (photograph.alt.de ?? photograph.alt.en)
          : photograph.alt.en;
      await done(c.kernel.run(commands.asset.describe, { assetId: asset.id, alt }, owner));
    }
    if (photograph.standsFor !== undefined) {
      placed.set(photograph.standsFor, { ref: asset.ref, alt: photograph.alt });
    }
  }
  const pages = await showDemoPhotographs(c.db, studio.id, placed);
  if (sent === 0 && pages === 0) return undefined;
  return `${studio.name}: ${sent} photographs uploaded, ${pages} pages now show photographs`;
}

const container = createContainer();
try {
  await untilSeeded(container);
  const reworded = await refreshDemoStudios(container.db);
  if (reworded > 0) console.log(`${reworded} demo pages brought up to date with the demo content`);

  let changed = reworded > 0;
  if (existsSync(folder)) {
    for (const key of keys) {
      const line = await showPhotographs(container, key);
      if (line !== undefined) {
        console.log(line);
        changed = true;
      }
    }
  }
  if (!changed) console.log('The demo studios are up to date.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  // Anything the kernel could not hand over at once goes now, before this process ends.
  await container.relay.sweep({ minAgeSeconds: 0 });
  container.storage.close();
  await container.db.close();
}
