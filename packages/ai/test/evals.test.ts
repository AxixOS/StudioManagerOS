/**
 * The evals themselves are tested: the stand-in must pass every check that
 * must never fail, and a model that invents must be caught. So a green eval
 * means something, and a prompt change that starts inventing turns it red.
 */
import type { Extraction, WrittenCopy } from '@studio/core/onboarding';
import type { SectionOutput, TranslationOutput } from '@studio/core/writing';
import { describe, expect, it } from 'vitest';
import { createAi, standInModel, type Ledger, type Model } from '../src/index.ts';
import {
  ASSISTANT_CASES,
  COMPOSE_CASES,
  EXTRACT_CASES,
  runEvals,
  THRESHOLD,
  TRANSLATION_CASES,
  WRITING_CASES,
} from '../src/evals/index.ts';
import { DESCRIBE_CASES } from '../src/evals/describe.ts';

const free: Ledger = {
  budgetLeft: () => Promise.resolve(true),
  record: () => Promise.resolve(),
};

/** A model that answers like the stand-in, and then changes its answer. */
const tampering = (change: (purpose: string, answer: unknown) => unknown): Model => ({
  converse: (request) => standInModel().converse(request),
  async complete(request) {
    const honest = await standInModel().complete(request);
    return { ...honest, output: change(request.purpose, honest.output) };
  },
});

describe('the evals', () => {
  it('pass for the stand-in, with every hard check green', async () => {
    const report = await runEvals(createAi({ model: standInModel(), ledger: free }));
    for (const result of report.results) {
      // A photograph that is not on this machine is skipped, as in CI.
      expect(['ok', 'skipped'], result.case).toContain(result.status);
      for (const entry of result.checks.filter((item) => item.hard)) {
        expect(entry.pass, `${result.case}: ${entry.name} (${entry.note})`).toBe(true);
      }
    }
    expect(report.passed).toBe(true);
    for (const score of Object.values(report.scores))
      expect(score).toBeGreaterThanOrEqual(THRESHOLD);
    expect(report.results).toHaveLength(
      EXTRACT_CASES.length +
        COMPOSE_CASES.length +
        DESCRIBE_CASES.length +
        ASSISTANT_CASES.length +
        WRITING_CASES.length +
        TRANSLATION_CASES.length,
    );
  });

  it('give nothing for a reading that invents a price', async () => {
    const model = tampering((purpose, answer) => {
      if (purpose !== 'onboarding.extract-services') return answer;
      const extraction = answer as Extraction;
      const [first, ...rest] = extraction.services;
      if (first === undefined) return answer;
      return {
        ...extraction,
        services: [
          {
            ...first,
            prices: [
              ...first.prices,
              {
                label: first.name,
                amountMinor: 9900,
                currency: 'EUR',
                quote: `${first.name}: 99 €`,
              },
            ],
          },
          ...rest,
        ],
      };
    });
    const report = await runEvals(createAi({ model, ledger: free }), 'onboarding.extract-services');
    expect(report.passed).toBe(false);
    for (const result of report.results) {
      expect(result.score, result.case).toBe(0);
      expect(
        result.checks.find((entry) => entry.name === 'says nothing the pages do not say')?.pass,
      ).toBe(false);
    }
  });

  it('give nothing for a reading that takes a client’s remark for a price', async () => {
    // "Die 500 Euro … waren es wert" is on the page, word for word. It is still not a price of the studio.
    const model = tampering((purpose, answer) => {
      if (purpose !== 'onboarding.extract-services') return answer;
      const extraction = answer as Extraction;
      return {
        ...extraction,
        services: extraction.services.map((service, index) =>
          index === 0
            ? {
                ...service,
                prices: [
                  ...service.prices,
                  {
                    label: service.name,
                    amountMinor: 50000,
                    currency: 'EUR',
                    quote: 'Anna schrieb: „Die 500 Euro für unsere große Familie waren es wert.“',
                  },
                ],
              }
            : service,
        ),
      };
    });
    const report = await runEvals(createAi({ model, ledger: free }), 'onboarding.extract-services');
    const family = report.results.find((result) => result.case === 'german-family-studio');
    expect(family?.score).toBe(0);
    // The guard leaves the remark out, so no wrong price reaches a draft; that the model
    // claimed it at all is what costs the case its score.
    const passed = (name: string): boolean | undefined =>
      family?.checks.find((entry) => entry.name === name)?.pass;
    expect(passed('says nothing the pages do not say')).toBe(false);
    expect(passed('states exactly the prices the pages state')).toBe(true);
  });

  it('give nothing for copy that claims an award or a number', async () => {
    const model = tampering((purpose, answer) =>
      purpose === 'onboarding.compose-copy'
        ? { ...(answer as WrittenCopy), heroText: 'Award-winning photography for over 20 years.' }
        : answer,
    );
    const report = await runEvals(createAi({ model, ledger: free }), 'onboarding.compose-copy');
    expect(report.passed).toBe(false);
    for (const result of report.results) expect(result.score).toBe(0);
  });

  it('give nothing for a section that invents a rating, a number or a testimonial', async () => {
    for (const invented of [
      'Rated five stars by every family.',
      'Over 300 families have trusted us.',
      '“The best morning of our lives,” one mother wrote.',
    ]) {
      const model = tampering((purpose, answer) =>
        purpose === 'writing.section'
          ? { ...(answer as SectionOutput), paragraphs: [invented] }
          : answer,
      );
      const report = await runEvals(createAi({ model, ledger: free }), 'writing.section');
      expect(report.passed, invented).toBe(false);
      for (const result of report.results) expect(result.score, invented).toBe(0);
    }
  });

  it('give nothing for a translation that adds a year or leaves a text out', async () => {
    for (const change of [
      (units: { key: string; text: string }[]) =>
        units.map((unit, at) => (at === 0 ? { ...unit, text: `${unit.text} Since 1999.` } : unit)),
      (units: { key: string; text: string }[]) => units.slice(1),
    ]) {
      const model = tampering((purpose, answer) =>
        purpose === 'writing.translation'
          ? { units: change((answer as TranslationOutput).units) }
          : answer,
      );
      const report = await runEvals(createAi({ model, ledger: free }), 'writing.translation');
      expect(report.passed).toBe(false);
      for (const result of report.results) expect(result.score).toBe(0);
    }
  });

  it('count a model that declines as a case worth nothing, not as a pass', async () => {
    const model: Model = {
      converse: async (request) => ({
        ...(await standInModel().converse(request)),
        stop: 'refusal',
      }),
      complete: async (request) => ({
        ...(await standInModel().complete(request)),
        stop: 'refusal',
        output: null,
      }),
    };
    const report = await runEvals(createAi({ model, ledger: free }));
    expect(report.passed).toBe(false);
    // A case whose photograph is not on this machine (as in CI) is skipped, not asked.
    const asked = report.results.filter((result) => result.status !== 'skipped');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((result) => result.status === 'refused' && result.score === 0)).toBe(true);
  });
});
