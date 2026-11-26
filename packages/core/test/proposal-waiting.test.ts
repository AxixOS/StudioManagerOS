/**
 * What waits for a person (ADR 0057): a pending proposal is listed with its
 * facts and whether this person may decide it, and leaves the list once it is
 * decided.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

beforeAll(async () => {
  site = await createSiteHarness('proposal-waiting');
});

afterAll(async () => {
  await site.close();
});

interface Waiting {
  id: string;
  command: string;
  door: string;
  facts: { key: string; value: string }[];
  mayDecide: boolean;
}

const waiting = async (who: 'owner' | 'staff') =>
  (await run(site.kernel.run(commands.proposal.waiting, {}, site[who]))) as Waiting[];

describe('the proposals waiting for a person', () => {
  it('are listed with their facts, and say who may decide them', async () => {
    const proposed = await site.kernel.run(
      commands.site.setAssistants,
      { answers: false },
      site.owner,
    );
    if (proposed.status !== 'proposed') throw new Error('site.set-assistants must be proposed.');

    const forOwner = (await waiting('owner')).find((each) => each.id === proposed.proposal.id);
    expect(forOwner).toMatchObject({
      command: 'site.set-assistants',
      facts: [{ key: 'answers', value: 'off' }],
      mayDecide: true,
    });
    // A team member sees it waiting, but publishing is the owner's call.
    const forStaff = (await waiting('staff')).find((each) => each.id === proposed.proposal.id);
    expect(forStaff?.mayDecide).toBe(false);

    await site.kernel.approve(proposed.proposal.id, site.owner);
    expect((await waiting('owner')).some((each) => each.id === proposed.proposal.id)).toBe(false);
  });
});
