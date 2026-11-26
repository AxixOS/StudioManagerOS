/**
 * AI drafts through the commands and against Postgres (ADR 0061): a draft is
 * asked for by a site editor and written by the jobs app alone; the model is
 * shown the studio's live words and services and nothing else; an answer that
 * invents is kept as failed with its codes; applying records only the
 * version's own blocks; the allowance is one pot with the assistant.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel } from '../src/kernel/index.ts';
import type { Block } from '../src/site/domain/index.ts';
import { applyWriting } from '../src/writing/domain/apply.ts';
import type { ComposeInput, TranslationInput } from '../src/writing/domain/schemas.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createPage, createSiteHarness, publish, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let pageId: string;
let germanId: string;
const NOW = new Date('2026-11-25T10:00:00Z');

const paragraph = (text: string): Block => ({
  type: 'rich-text',
  id: 'rich-text',
  body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
});

beforeAll(async () => {
  site = await createSiteHarness('writing');
  kernel = site.kernelAt(NOW);
  const about = await createPage(site, {
    path: '/about',
    title: 'About',
    locale: 'en',
    document: { blocks: [paragraph('I photograph families by the sea, in natural light.')] },
  });
  await publish(site, about);
  pageId = await createPage(site, {
    path: '/families',
    title: 'Families',
    locale: 'en',
    document: { blocks: [paragraph('Not live yet: this sentence is the page being written.')] },
  });
  germanId = await createPage(site, {
    path: '/familien',
    title: 'Familien',
    locale: 'de',
    document: {
      blocks: [
        {
          type: 'hero',
          id: 'hero',
          heading: 'Familien am Meer',
          text: 'Seit 2014 fotografiere ich.',
          actions: [],
        },
        {
          type: 'reviews',
          id: 'reviews',
          heading: 'Stimmen',
          items: [{ quote: 'Wunderbar!', author: 'Anna Client', source: 'direct' }],
        },
      ],
    },
  });
  await run(
    kernel.run(
      commands.service.add,
      {
        name: 'Family session',
        description: 'An hour on the beach.',
        price: { kind: 'fixed', amountMinor: 29000, currency: 'EUR' },
      },
      site.owner,
    ),
  );
}, 120_000);

afterAll(async () => {
  await site.close();
});

const asked = (output: { versions: { id: string }[] }): string => output.versions[0]?.id ?? '';

describe('asking for a draft', () => {
  it('is a site editor’s, needs a brief, and a translation needs another language', async () => {
    expect(
      await codeOf(kernel.run(commands.writing.request, { pageId, kind: 'section' }, site.owner)),
    ).toBe('invalid_input:brief_missing');
    expect(
      await codeOf(
        kernel.run(
          commands.writing.request,
          { pageId, kind: 'translation', sourcePageId: pageId },
          site.owner,
        ),
      ),
    ).toBe('conflict:same_language');
    const draft = await run(
      kernel.run(
        commands.writing.request,
        { pageId, kind: 'section', brief: 'What to wear by the sea', after: 1 },
        site.staff,
      ),
    );
    expect(draft.versions).toMatchObject([{ number: 1, status: 'writing' }]);
    // The page did not change.
    const page = await run(kernel.run(commands.page.draft, { pageId }, site.owner));
    expect(page.revision).toBe(0);
  });
});

describe('writing it', () => {
  it('is the jobs app’s, and shows the model the live words and services only', async () => {
    const draft = await run(
      kernel.run(
        commands.writing.request,
        { pageId, kind: 'section', brief: 'A section about the light' },
        site.owner,
      ),
    );
    const versionId = asked(draft);
    expect(await codeOf(kernel.run(commands.writing.prepare, { versionId }, site.owner))).toBe(
      'forbidden',
    );
    const prepared = await run(kernel.run(commands.writing.prepare, { versionId }, jobs(site)));
    if (!prepared.go) throw new Error('Prepared to stop.');
    expect(prepared.purpose).toBe('writing.section');
    const input = prepared.input as ComposeInput;
    expect(input.facts.about).toEqual(['I photograph families by the sea, in natural light.']);
    expect(input.facts.services).toEqual([
      { name: 'Family session', summary: 'An hour on the beach.' },
    ]);
    // Neither the page being written nor a price is shown.
    expect(JSON.stringify(input)).not.toContain('Not live yet');
    expect(JSON.stringify(input)).not.toMatch(/290|29000/);
    expect(input.brief).toBe('A section about the light');
    expect(input.pageTitle).toBe('Families');
  });

  it('keeps an answer that invents as failed, with the guard’s codes, once', async () => {
    const draft = await run(
      kernel.run(
        commands.writing.request,
        { pageId, kind: 'section', brief: 'Why families come back' },
        site.owner,
      ),
    );
    const versionId = asked(draft);
    await run(kernel.run(commands.writing.prepare, { versionId }, jobs(site)));
    const output = {
      heading: 'Why families come back',
      paragraphs: ['Over 500 families, rated the best.'],
    };
    const settled = await run(
      kernel.run(
        commands.writing.record,
        { versionId, outcome: 'ok', output, model: 'stand-in' },
        jobs(site),
      ),
    );
    expect(settled).toEqual({
      status: 'failed',
      failure: 'guard',
      problems: ['claim:best', 'claim:rated', 'number:500'],
    });
    const again = await run(
      kernel.run(commands.writing.record, { versionId, outcome: 'refused' }, jobs(site)),
    );
    expect(again.status).toBe('failed');
    expect(again.failure).toBe('guard');
  });

  it('writes another version on request, keeps both, and records only its own blocks as applied', async () => {
    const first = await run(
      kernel.run(
        commands.writing.request,
        { pageId, kind: 'section', brief: 'Light by the sea' },
        site.owner,
      ),
    );
    await run(
      kernel.run(
        commands.writing.record,
        { versionId: asked(first), outcome: 'max_tokens' },
        jobs(site),
      ),
    );
    const second = await run(kernel.run(commands.writing.again, { draftId: first.id }, site.owner));
    expect(second.versions.map((version) => version.number)).toEqual([2, 1]);
    const versionId = asked(second);
    await run(kernel.run(commands.writing.prepare, { versionId }, jobs(site)));
    const output = {
      heading: 'Light by the sea',
      paragraphs: ['I photograph families by the sea.'],
    };
    await run(
      kernel.run(
        commands.writing.record,
        { versionId, outcome: 'ok', output, model: 'stand-in' },
        jobs(site),
      ),
    );

    const listed = await run(kernel.run(commands.writing.drafts, { pageId }, site.owner));
    const draft = listed.drafts.find((entry) => entry.id === first.id);
    const ready = draft?.versions[0];
    expect(ready?.status).toBe('ready');
    expect(draft?.versions[1]?.failure).toBe('max_tokens');
    if (ready?.written == null) throw new Error('No draft was written.');

    const page = await run(kernel.run(commands.page.draft, { pageId }, site.owner));
    const applied = applyWriting(page.document, ready.written);
    if (!applied.ok) throw new Error('Not applied.');
    const forged = {
      blocks: [{ id: 'x', block: { type: 'rich-text', body: { type: 'doc', content: [] } } }],
      fields: {},
    };
    expect(
      await codeOf(
        kernel.run(
          commands.writing.markApplied,
          { draftId: first.id, version: 2, applied: forged },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:not_this_version');
    expect(
      await codeOf(
        kernel.run(
          commands.writing.markApplied,
          { draftId: first.id, version: 1, applied: applied.applied },
          site.owner,
        ),
      ),
    ).toBe('conflict:version_not_ready');
    const marked = await run(
      kernel.run(
        commands.writing.markApplied,
        { draftId: first.id, version: 2, applied: applied.applied },
        site.owner,
      ),
    );
    expect(marked.appliedVersion).toBe(2);
    const undone = await run(
      kernel.run(commands.writing.markUndone, { draftId: first.id }, site.owner),
    );
    expect(undone.undone).toBe(true);
  });
});

describe('a translation', () => {
  it('sends the source page’s own words, never a review, and is checked against them', async () => {
    const draft = await run(
      kernel.run(
        commands.writing.request,
        { pageId, kind: 'translation', sourcePageId: germanId },
        site.owner,
      ),
    );
    const versionId = asked(draft);
    const prepared = await run(kernel.run(commands.writing.prepare, { versionId }, jobs(site)));
    if (!prepared.go) throw new Error('Prepared to stop.');
    const input = prepared.input as TranslationInput;
    expect(input).toMatchObject({ from: 'de', to: 'en' });
    expect(input.units.map((unit) => unit.text)).toEqual([
      'Familien',
      'Familien am Meer',
      'Seit 2014 fotografiere ich.',
    ]);
    expect(JSON.stringify(input)).not.toContain('Anna Client');
    const english: Record<string, string> = {
      Familien: 'Families',
      'Familien am Meer': 'Families by the sea',
      'Seit 2014 fotografiere ich.': 'I have photographed since 2014.',
    };
    const output = {
      units: input.units.map((unit) => ({ key: unit.key, text: english[unit.text] ?? '' })),
    };
    const settled = await run(
      kernel.run(
        commands.writing.record,
        { versionId, outcome: 'ok', output, model: 'stand-in' },
        jobs(site),
      ),
    );
    expect(settled.status).toBe('ready');
  });
});

describe('the allowance', () => {
  it('is one pot: what the assistant spent stops writing too, and the metering view says so', async () => {
    await run(
      kernel.run(
        commands.ai.recordUsage,
        {
          purpose: 'assistant.chat',
          payer: 'platform',
          model: 'claude-opus-5-5',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costMicroUsd: 10_000_000,
          latencyMs: 1,
          outcome: 'ok',
        },
        jobs(site),
      ),
    );
    expect(
      await codeOf(
        kernel.run(
          commands.writing.request,
          { pageId, kind: 'section', brief: 'One more' },
          site.owner,
        ),
      ),
    ).toBe('conflict:allowance_used');
    const usage = await run(kernel.run(commands.ai.usage, {}, site.staff));
    expect(usage.allowance.left).toBe(false);
    expect(usage.lines).toContainEqual(
      expect.objectContaining({ purpose: 'assistant.chat', allowance: true, calls: 1 }),
    );
  });
});
