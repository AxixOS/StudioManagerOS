/**
 * An onboarding run, step by step: read the studio's website, understand it,
 * collect its photographs and its rating, and write the draft (ADR 0036).
 *
 * The job does what needs the network, a model or a file. It decides nothing
 * about what may be believed or shown: every step ends in a command, and the
 * commands hold the rules (what a model said is checked against the pages,
 * what copy claims is checked against the facts, a draft is only a draft).
 *
 * Each step is small enough to be tried again by itself. What a step leaves
 * behind is in the database, so the next one starts from there and a run that
 * was interrupted does not have to begin again from the top.
 */
import { commands, parseEvent } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import { copyInputFrom, type Refusal, type SiteFacts } from '@studio/core/onboarding';
import { nearestPalette } from '@studio/core/site';
import type { Container } from '../../container.ts';
import { describePhotographs, type Described } from './describe.ts';
import type { PictureCandidate } from './html.ts';
import { importPictures } from './pictures.ts';
import { findRating } from './places.ts';
import { readSite } from './reader.ts';

type Deps = Pick<Container, 'kernel' | 'storage' | 'fetcher' | 'ai' | 'places' | 'robotsName'> & {
  /**
   * Makes the sizes of a photograph that was just brought over. Left out, the
   * image job does it when its event arrives, and the run waits for that.
   */
  processNow?: (file: { studioId: string; assetId: string }) => Promise<unknown>;
  /** How long the run waits for the image job, in milliseconds. */
  pictureWaitMs?: number;
};

export interface Run {
  studioId: string;
  runId: string;
}

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

async function done<Output>(work: Promise<{ status: string; output?: Output }>): Promise<Output> {
  const result = await work;
  if (result.status !== 'done') throw new Error('A step of a run must not need approval.');
  return result.output as Output;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** `false`: the run has ended (it was refused, or ended before), and nothing more is to be done. */
export type Read = false | { pictures: PictureCandidate[]; colours: string[] };

/** Step 1: go to the address and keep what is there, or end the run with the exact reason. */
export async function readStep(c: Deps, { studioId, runId }: Run): Promise<Read> {
  const jobs = asJobs(studioId);
  const run = await done(c.kernel.run(commands.onboarding.job, { runId }, jobs));
  if (!run.underWay) return false;
  const refuse = async (reason: Refusal): Promise<false> => {
    await done(c.kernel.run(commands.onboarding.refuse, { runId, reason }, jobs));
    return false;
  };

  await done(
    c.kernel.run(
      commands.onboarding.note,
      {
        runId,
        line: { code: 'reading', facts: { host: new URL(run.sourceUrl).host.slice(0, 253) } },
        stage: 'reading',
      },
      jobs,
    ),
  );
  const site = await readSite(c.fetcher, run.sourceUrl, { robotsName: c.robotsName });
  if (site.outcome === 'refused') return refuse(site.reason);

  const kept = await done(
    c.kernel.run(
      commands.onboarding.keepPages,
      {
        runId,
        pages: site.pages,
        skipped: site.skipped,
        scripted: site.scripted,
        reviews: site.reviews,
      },
      jobs,
    ),
  );
  if (!kept.enough) return refuse('too_little');
  return { pictures: site.pictures, colours: site.colours };
}

/** Step 2: ask a model what the pages say, and keep what the pages really say. */
export async function understandStep(
  c: Deps,
  { studioId, runId }: Run,
): Promise<false | SiteFacts> {
  const jobs = asJobs(studioId);
  const { pages } = await done(c.kernel.run(commands.onboarding.pages, { runId }, jobs));
  // No line for the feed yet: the next one is written when the facts are confirmed.
  await done(c.kernel.run(commands.onboarding.note, { runId, stage: 'understanding' }, jobs));

  const answer = await c.ai.run('onboarding.extract-services', {
    studioId,
    payer: 'platform',
    input: { pages },
  });
  if (answer.status === 'over_budget') {
    await done(c.kernel.run(commands.onboarding.refuse, { runId, reason: 'over_budget' }, jobs));
    return false;
  }
  if (answer.status !== 'ok') {
    // The model declined, was cut off, or twice did not keep to the shape. That is ours to fix.
    await done(c.kernel.run(commands.onboarding.fail, { runId }, jobs));
    return false;
  }
  const kept = await done(
    c.kernel.run(commands.onboarding.keepFacts, { runId, extraction: answer.output }, jobs),
  );
  return kept.enough ? kept.facts : false;
}

export interface Collected {
  assetIds: string[];
  rating: { value: number; count: number } | null;
}

/** Step 3: bring the photographs over and ask Google for the rating. Neither can stop a run. */
export async function collectStep(
  c: Deps,
  { studioId, runId }: Run,
  input: { pictures: readonly PictureCandidate[]; facts: SiteFacts; website: string },
): Promise<Collected> {
  const jobs = asJobs(studioId);
  const imported = await importPictures(c, jobs, input.pictures);
  await done(
    c.kernel.run(
      commands.onboarding.note,
      {
        runId,
        line: {
          code: 'pictures',
          facts: {
            found: imported.found,
            kept: imported.assetIds.length,
            described: imported.described,
          },
        },
      },
      jobs,
    ),
  );

  const rating = await findRating(c.fetcher, c.places, {
    name: input.facts.studioName,
    place: input.facts.place,
    website: input.website,
  });
  await done(
    c.kernel.run(
      commands.onboarding.note,
      {
        runId,
        line: rating.found
          ? { code: 'rating', facts: { value: rating.value.toFixed(1), count: rating.count } }
          : { code: 'no_rating', facts: { reason: rating.reason } },
        stage: 'composing',
      },
      jobs,
    ),
  );
  return {
    assetIds: imported.assetIds,
    rating: rating.found ? { value: rating.value, count: rating.count } : null,
  };
}

/** Between steps 3 and 4: the photographs need their sizes before a page can show them. */
export async function picturesReady(
  c: Deps,
  { studioId }: Run,
  assetIds: readonly string[],
): Promise<void> {
  const jobs = asJobs(studioId);
  if (c.processNow !== undefined) {
    for (const assetId of assetIds) await c.processNow({ studioId, assetId });
    return;
  }
  const deadline = Date.now() + (c.pictureWaitMs ?? 90_000);
  for (;;) {
    let waiting = 0;
    for (const assetId of assetIds) {
      const file = await done(c.kernel.run(commands.asset.processingJob, { assetId }, jobs));
      if (file.pending) waiting += 1;
    }
    // What is not ready in time is left out of the draft and stays in the library.
    if (waiting === 0 || Date.now() > deadline) return;
    await sleep(1500);
  }
}

/** Step 4: have the copy written, and hand everything to the command that composes the draft. */
export async function composeStep(
  c: Deps,
  { studioId, runId }: Run,
  input: { facts: SiteFacts; colours: readonly string[] } & Collected,
): Promise<{ pages: number; copyWritten: boolean }> {
  const jobs = asJobs(studioId);
  const run = await done(c.kernel.run(commands.onboarding.job, { runId }, jobs));
  const written = await c.ai.run('onboarding.compose-copy', {
    studioId,
    payer: 'platform',
    input: copyInputFrom(input.facts, run.studioName),
  });
  const composed = await done(
    c.kernel.run(
      commands.onboarding.compose,
      {
        runId,
        copy: written.status === 'ok' ? written.output : null,
        noCopyBecause:
          written.status === 'ok'
            ? null
            : written.status === 'over_budget'
              ? 'over_budget'
              : 'refused',
        rating: input.rating,
        pictureIds: input.assetIds,
        palette: nearestPalette(input.colours) ?? null,
      },
      jobs,
    ),
  );
  return { pages: composed.pages.length, copyWritten: composed.copyWritten };
}

/**
 * Between steps 3 and 5: a model drafts descriptions for the photographs that
 * came without one (plan decision 8c), and the run's feed says how many.
 */
export async function describeStep(
  c: Deps,
  { studioId, runId }: Run,
  input: { assetIds: readonly string[]; locale: 'de' | 'en' },
): Promise<Described> {
  const jobs = asJobs(studioId);
  const described = await describePhotographs(c, { ...jobs, studioId }, input);
  if (described.asked > 0) {
    await done(
      c.kernel.run(
        commands.onboarding.note,
        { runId, line: { code: 'descriptions', facts: described } },
        jobs,
      ),
    );
  }
  return described;
}

/** The whole run, one step after the other. The job function below runs the same steps, each on its own. */
export async function runOnboarding(c: Deps, run: Run): Promise<'ended' | 'ready'> {
  const read = await readStep(c, run);
  if (read === false) return 'ended';
  const facts = await understandStep(c, run);
  if (facts === false) return 'ended';
  const { sourceUrl } = await done(
    c.kernel.run(commands.onboarding.job, { runId: run.runId }, asJobs(run.studioId)),
  );
  const collected = await collectStep(c, run, {
    pictures: read.pictures,
    facts,
    website: sourceUrl,
  });
  await picturesReady(c, run, collected.assetIds);
  await describeStep(c, run, { assetIds: collected.assetIds, locale: facts.language });
  await composeStep(c, run, { facts, colours: read.colours, ...collected });
  return 'ready';
}

/** Every retry failed. The studio is told that something of ours broke, and the run ends. */
export async function giveUpOnRun(
  c: Pick<Container, 'kernel'>,
  { studioId, runId }: Run,
): Promise<void> {
  await c.kernel.run(commands.onboarding.fail, { runId }, asJobs(studioId));
}

/** A studio asked for its website to be read. */
export const onboardingRun = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'onboarding.run',
      name: 'Read a studio’s website and draft its new one',
      triggers: [{ event: 'onboarding/run.requested' }],
      // A step that fails is tried again by itself. Twice, because a model call is not free.
      retries: 2,
      idempotency: 'event.data.runId',
      // One run per studio at a time, and a handful in all: each one reads somebody's website.
      concurrency: [{ key: 'event.data.studioId', limit: 1 }, { limit: 4 }],
      onFailure: ({ event }) =>
        giveUpOnRun(c, parseEvent('onboarding/run.requested', event.data.event.data)),
    },
    async ({ event, step }) => {
      const run = parseEvent('onboarding/run.requested', event.data);
      const read = await step.run('read the site', () => readStep(c, run));
      if (read === false) return { outcome: 'ended' as const };
      const facts = await step.run('understand it', () => understandStep(c, run));
      if (facts === false) return { outcome: 'ended' as const };
      const collected = await step.run('collect photographs and rating', async () => {
        const { sourceUrl } = await done(
          c.kernel.run(commands.onboarding.job, { runId: run.runId }, asJobs(run.studioId)),
        );
        return collectStep(c, run, { pictures: read.pictures, facts, website: sourceUrl });
      });
      await step.run('wait for the photographs', () => picturesReady(c, run, collected.assetIds));
      await step.run('draft descriptions', () =>
        describeStep(c, run, { assetIds: collected.assetIds, locale: facts.language }),
      );
      const composed = await step.run('write the draft', () =>
        composeStep(c, run, { facts, colours: read.colours, ...collected }),
      );
      return { outcome: 'ready' as const, ...composed };
    },
  );
