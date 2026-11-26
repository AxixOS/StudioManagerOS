/**
 * An onboarding run through the commands, against Postgres (ADR 0036):
 *   - starting one is limited, and nothing lifts the limits
 *   - only the job takes its steps, and it cannot hand in a fact directly
 *   - a model's answer is held against the pages the reader kept
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLATFORM_BUDGET_MICRO_USD } from '../src/ai/domain/budget.ts';
import { commands } from '../src/commands.ts';
import { ATTEMPTS, type Extraction } from '../src/onboarding/domain/index.ts';
import { asSystem } from '../src/testing/index.ts';
import { codeOf, sql } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import {
  after,
  freshStudio,
  honest,
  pages,
  runWithPages,
  start,
  statusOf,
  T0,
} from './onboarding-helpers.ts';
import type { SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: SiteHarness;
const fresh = freshStudio;

beforeAll(async () => {
  site = await fresh();
  other = await fresh();
});

afterAll(async () => {
  await site.close();
  await other.close();
});

describe('starting a run', () => {
  it('tidies the address, records the attempt and leaves an event for the job', async () => {
    const studio = await fresh();
    const started = await start(studio, T0, '  WWW.Lichtwerk.example/start#top ');
    expect(started).toMatchObject({
      sourceUrl: 'https://www.lichtwerk.example/start',
      status: 'queued',
      refusal: null,
      summary: null,
      feed: [],
    });
    const events = await sql<{ payload: Record<string, string> }>(
      `select payload from outbox where event_name = 'onboarding/run.requested' and payload->>'runId' = $1`,
      [started.id],
    );
    expect(events.map((event) => event.payload)).toEqual([
      { studioId: studio.studioId, runId: started.id },
    ]);
    await studio.close();
  });

  it('refuses what cannot be a website’s address', async () => {
    for (const url of ['', 'zwei wörter', 'ftp://lichtwerk.example', 'javascript:alert(1)']) {
      expect(
        await codeOf(site.kernel.run(commands.onboarding.start, { url }, site.owner)),
        url,
      ).toBe('invalid_input');
    }
  });

  it('is one at a time, rests between attempts, and has an end no input can lift', async () => {
    const studio = await fresh();
    const first = await start(studio, T0);
    const attempt = (at: Date, input: Record<string, unknown> = { url: 'lichtwerk.example' }) =>
      codeOf(
        studio.kernelAt(at).run(commands.onboarding.start, input as { url: string }, studio.owner),
      );

    expect(await attempt(after(200))).toBe('conflict:run_under_way');
    await run(
      studio.kernel.run(
        commands.onboarding.refuse,
        { runId: first.id, reason: 'robots' },
        jobs(studio),
      ),
    );
    expect(await attempt(after(ATTEMPTS.restSeconds - 1))).toBe('conflict:too_soon');
    expect(await attempt(after(200), { url: 'lichtwerk.example', force: true })).toBe(
      'invalid_input',
    );

    // Four more, each refused at once so the next may start. Refused attempts count too.
    for (let number = 2; number <= ATTEMPTS.max; number += 1) {
      const next = await start(studio, after(number * 200));
      await run(
        studio.kernel.run(
          commands.onboarding.refuse,
          { runId: next.id, reason: 'unreachable' },
          jobs(studio),
        ),
      );
    }
    expect(await attempt(after(5000))).toBe('conflict:attempts_used_up');
    const { attempts } = await statusOf(studio);
    expect(attempts).toMatchObject({ used: ATTEMPTS.max, max: ATTEMPTS.max });
    await studio.close();
  });

  it('ends a run whose job never came back, instead of locking the studio out', async () => {
    const studio = await fresh();
    const lost = await start(studio, T0);
    const again = await start(studio, after(ATTEMPTS.staleMinutes * 60 + 1));
    expect(again.id).not.toBe(lost.id);
    const [row] = await sql<{ status: string }>(
      `select status from onboarding_runs where id = $1`,
      [lost.id],
    );
    expect(row?.status).toBe('failed');
    await studio.close();
  });

  it('stops when the platform’s budget for the studio is used up', async () => {
    const studio = await fresh();
    await run(
      studio.kernel.run(
        commands.ai.recordUsage,
        {
          purpose: 'onboarding.extract-services',
          payer: 'platform',
          model: 'claude-opus-5-5',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costMicroUsd: PLATFORM_BUDGET_MICRO_USD,
          latencyMs: 1,
          outcome: 'ok',
        },
        jobs(studio),
      ),
    );
    expect(
      await codeOf(
        studio.kernel.run(commands.onboarding.start, { url: 'x.example' }, studio.owner),
      ),
    ).toBe('conflict:over_budget');
    expect((await statusOf(studio)).attempts.budgetLeft).toBe(false);
    await studio.close();
  });

  it('is for the people who work on the site', async () => {
    const studio = await fresh();
    const input = { url: 'lichtwerk.example' };
    expect(
      await codeOf(studio.kernel.run(commands.onboarding.start, input, studio.assistant)),
    ).toBe('forbidden');
    expect(await codeOf(studio.kernel.run(commands.onboarding.start, input, studio.visitor))).toBe(
      'forbidden',
    );
    expect((await studio.kernel.run(commands.onboarding.start, input, studio.staff)).status).toBe(
      'done',
    );
    await studio.close();
  });
});

describe('the steps of a run', () => {
  it('belong to the job: a person cannot take one, and another studio’s job finds nothing', async () => {
    const started = await runWithPages(site);
    const input = { runId: started.id };
    expect(await codeOf(site.kernel.run(commands.onboarding.job, input, site.owner))).toBe(
      'forbidden',
    );
    expect(await codeOf(site.kernel.run(commands.onboarding.pages, input, site.owner))).toBe(
      'forbidden',
    );
    expect(await codeOf(other.kernel.run(commands.onboarding.job, input, jobs(other)))).toBe(
      'not_found:run',
    );
    expect(await codeOf(other.kernel.run(commands.onboarding.pages, input, jobs(other)))).toBe(
      'not_found:run',
    );
    expect(
      await codeOf(
        site.kernel.run(commands.onboarding.refuse, { ...input, reason: 'robots' }, site.owner),
      ),
    ).toBe('forbidden');
    expect(
      await codeOf(
        site.kernel.run(
          commands.onboarding.keepFacts,
          { ...input, extraction: honest },
          site.owner,
        ),
      ),
    ).toBe('forbidden');
    // A source that is not the jobs app holds nothing.
    expect(
      await codeOf(
        site.kernel.run(commands.onboarding.job, input, asSystem('stripe', site.studioId)),
      ),
    ).toBe('forbidden');
    await run(site.kernel.run(commands.onboarding.fail, input, jobs(site)));
  });

  it('count what was read, and say whether it is enough to build from', async () => {
    const studio = await fresh();
    const started = await start(studio, T0);
    const kept = await run(
      studio.kernel.run(
        commands.onboarding.keepPages,
        {
          runId: started.id,
          pages: [{ url: 'https://x.example/', title: 'X', text: 'Bald mehr.' }],
          skipped: 0,
        },
        jobs(studio),
      ),
    );
    expect(kept).toMatchObject({ characters: 10, enough: false });
    const enough = await run(
      studio.kernel.run(
        commands.onboarding.keepPages,
        { runId: started.id, pages, skipped: 2 },
        jobs(studio),
      ),
    );
    expect(enough.enough).toBe(true);
    const { run: seen } = await statusOf(studio);
    expect(seen?.feed.map((entry) => entry.line)).toEqual([
      { code: 'read', facts: { pages: 1, skipped: 0, scripted: 0, reviews: 0 } },
      { code: 'read', facts: { pages: 3, skipped: 2, scripted: 0, reviews: 0 } },
    ]);
    await studio.close();
  });

  it('keep of a model’s answer only what the kept pages say, and tell the studio what was left out', async () => {
    const studio = await fresh();
    const started = await runWithPages(studio);
    const lying: Extraction = {
      ...honest,
      studioName: 'Atelier Sonnenschein',
      services: [
        ...honest.services,
        {
          name: 'Hochzeitsreportage',
          summary: [],
          prices: [
            {
              label: 'Hochzeitsreportage',
              amountMinor: 189000,
              currency: 'EUR',
              quote: 'ab 1.890 €',
            },
          ],
        },
        {
          name: 'Business-Porträt',
          summary: [],
          prices: [
            {
              label: 'Business-Porträt',
              amountMinor: 19000,
              currency: 'EUR',
              quote: 'Business-Porträt 190 €',
            },
          ],
        },
      ],
    };
    const kept = await run(
      studio.kernel.run(
        commands.onboarding.keepFacts,
        { runId: started.id, extraction: lying },
        jobs(studio),
      ),
    );
    expect(kept.enough).toBe(true);
    expect(kept.facts.studioName).toBeNull();
    expect(kept.facts.services.map((service) => [service.name, service.prices.length])).toEqual([
      ['Familienshooting', 1],
      ['Business-Porträt', 0],
    ]);
    expect(kept.leftOut).toEqual({ services: 1, prices: 2, details: 1 });

    const { run: seen } = await statusOf(studio);
    expect(seen?.status).toBe('collecting');
    expect(seen?.feed.slice(1).map((entry) => entry.line)).toEqual([
      { code: 'left_out', facts: { services: 1, prices: 2, details: 1 } },
      {
        code: 'services',
        facts: { names: ['Familienshooting', 'Business-Porträt'], more: 0, priced: 1 },
      },
    ]);
    // The only price anywhere in what was stored is the one the site states.
    const [stored] = await sql<{ facts: unknown }>(
      `select facts from onboarding_runs where id = $1`,
      [started.id],
    );
    expect(JSON.stringify(stored?.facts).match(/"amountMinor":\d+/g)).toEqual([
      '"amountMinor":29000',
    ]);
    await studio.close();
  });

  it('refuse the run when nothing a model said is on the pages', async () => {
    const studio = await fresh();
    const started = await runWithPages(studio);
    const nothing: Extraction = {
      ...honest,
      about: ['Das beste Studio der Stadt.'],
      services: [{ name: 'Drohnenflug', summary: [], prices: [] }],
    };
    const kept = await run(
      studio.kernel.run(
        commands.onboarding.keepFacts,
        { runId: started.id, extraction: nothing },
        jobs(studio),
      ),
    );
    expect(kept.enough).toBe(false);
    const { run: seen } = await statusOf(studio);
    expect(seen).toMatchObject({ status: 'refused', refusal: 'too_little' });
    expect(seen?.feed.at(-1)?.line).toEqual({ code: 'refused', facts: { reason: 'too_little' } });
    // An ended run takes no more steps.
    expect(
      await codeOf(
        studio.kernel.run(
          commands.onboarding.keepFacts,
          { runId: started.id, extraction: honest },
          jobs(studio),
        ),
      ),
    ).toBe('conflict:run_ended');
    await studio.close();
  });

  it('cannot end a run with a note, and end it once', async () => {
    const studio = await fresh();
    const started = await start(studio, T0);
    const note = (line: Record<string, unknown>) =>
      codeOf(
        studio.kernel.run(
          commands.onboarding.note,
          { runId: started.id, line } as never,
          jobs(studio),
        ),
      );
    expect(await note({ code: 'refused', facts: { reason: 'robots' } })).toBe(
      'invalid_input:not_a_note',
    );
    expect(await note({ code: 'read', facts: { pages: 'many', skipped: 0 } })).toBe(
      'invalid_input',
    );
    expect(await note({ code: 'made_up', facts: {} })).toBe('invalid_input');

    await run(
      studio.kernel.run(
        commands.onboarding.note,
        {
          runId: started.id,
          line: { code: 'reading', facts: { host: 'lichtwerk.example' } },
          stage: 'reading',
        },
        jobs(studio),
      ),
    );
    expect((await statusOf(studio)).run?.status).toBe('reading');
    await run(studio.kernel.run(commands.onboarding.fail, { runId: started.id }, jobs(studio)));
    await run(studio.kernel.run(commands.onboarding.fail, { runId: started.id }, jobs(studio)));
    const { run: seen } = await statusOf(studio);
    expect(seen?.status).toBe('failed');
    expect(seen?.feed.filter((entry) => entry.line.code === 'failed')).toHaveLength(1);
    await studio.close();
  });
});
