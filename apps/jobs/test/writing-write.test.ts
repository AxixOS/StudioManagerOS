/**
 * An AI draft in the jobs app (ADR 0061): the command says what to write, the
 * stand-in model writes it through `packages/ai`, metered against the
 * allowance, and the command settles the version with the answer. A version
 * that is settled already, or a spent allowance, calls no model.
 */
import { createAi, standInModel, type Ledger } from '@studio/ai';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import { describe, expect, it } from 'vitest';
import { giveUpVersion, writeVersion } from '../src/functions/writing/write.ts';

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const VERSION = '01890000-0000-7000-8000-00000000000b';

const input = {
  facts: {
    language: 'en',
    studioName: 'Harbour Light Studio',
    place: 'Bristol',
    about: ['I photograph families by the sea, in natural light.'],
    services: [{ name: 'Family session', summary: 'An hour on the beach.' }],
  },
  brief: 'A section about the light by the sea',
  pageTitle: 'Families',
};

function harness(prepared: unknown, budgetLeft = true) {
  const recorded: unknown[] = [];
  const metered: string[] = [];
  const kernel = {
    run(command: unknown, given: unknown) {
      if (command === commands.writing.prepare) {
        return Promise.resolve({ status: 'done', output: prepared });
      }
      if (command === commands.writing.record) {
        recorded.push(given);
        return Promise.resolve({
          status: 'done',
          output: { status: 'ready', failure: null, problems: [] },
        });
      }
      throw new Error('A command this job does not call.');
    },
  } as unknown as Kernel;
  const ledger: Ledger = {
    budgetLeft: () => Promise.resolve(budgetLeft),
    record: (_studio, usage) => {
      metered.push(usage.purpose);
      return Promise.resolve();
    },
  };
  const ai = createAi({ model: standInModel(), ledger });
  return { c: { kernel, ai }, recorded, metered };
}

describe('writing a draft', () => {
  it('calls the purpose the command named and gives its answer back to be checked', async () => {
    const { c, recorded, metered } = harness({ go: true, purpose: 'writing.section', input });
    expect(await writeVersion(c, STUDIO, VERSION)).toEqual({ outcome: 'ready' });
    expect(metered).toEqual(['writing.section']);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ versionId: VERSION, outcome: 'ok', model: 'stand-in' });
    const { output } = recorded[0] as { output: { heading: string; paragraphs: string[] } };
    expect(output.heading).toBe('The light by the sea');
    expect(output.paragraphs.join(' ')).toContain('I photograph families by the sea');
  });

  it('calls no model for a version that is settled already', async () => {
    const { c, recorded, metered } = harness({ go: false, reason: 'settled' });
    expect(await writeVersion(c, STUDIO, VERSION)).toEqual({
      outcome: 'stopped',
      reason: 'settled',
    });
    expect(metered).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it('settles a version that cannot be written with why, without a call', async () => {
    const { c, recorded, metered } = harness({ go: false, reason: 'source_gone' });
    await writeVersion(c, STUDIO, VERSION);
    expect(metered).toEqual([]);
    expect(recorded).toEqual([{ versionId: VERSION, outcome: 'source_gone' }]);
  });

  it('settles the version as over the allowance when the pot is spent, without a call', async () => {
    const { c, recorded, metered } = harness(
      { go: true, purpose: 'writing.section', input },
      false,
    );
    await writeVersion(c, STUDIO, VERSION);
    expect(metered).toEqual([]);
    expect(recorded).toEqual([{ versionId: VERSION, outcome: 'over_budget' }]);
  });

  it('settles the version as failed when every try failed', async () => {
    const { c, recorded } = harness({ go: false, reason: 'settled' });
    await giveUpVersion(c, STUDIO, VERSION);
    expect(recorded).toEqual([{ versionId: VERSION, outcome: 'error' }]);
  });
});
