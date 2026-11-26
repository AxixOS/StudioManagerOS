/**
 * Step 4 of an onboarding run, between the photographs and the draft (plan
 * decision 8c): for each photograph that came without a description, a model
 * drafts one, and the draft is kept beside the photograph as a suggestion.
 *
 * The step decides nothing. A command says which photographs need a draft and
 * where the size a model is shown lies; another keeps each draft, after the
 * same guard the product holds every description to. A photograph whose draft
 * does not pass simply has none: the studio describes it, as before.
 */
import { commands } from '@studio/core';
import type { SystemActor } from '@studio/core/kernel';
import type { Container } from '../../container.ts';

type Deps = Pick<Container, 'kernel' | 'storage' | 'ai'>;

export interface Described {
  asked: number;
  drafted: number;
  overBudget: boolean;
}

export async function describePhotographs(
  c: Deps,
  jobs: SystemActor & { studioId: string },
  options: { assetIds: readonly string[]; locale: 'de' | 'en' },
): Promise<Described> {
  const listed = await c.kernel.run(
    commands.asset.undescribed,
    { assetIds: [...options.assetIds] },
    jobs,
  );
  if (listed.status !== 'done') throw new Error('Listing must not need approval.');
  const { photographs } = listed.output;
  let drafted = 0;
  for (const photograph of photographs) {
    const bytes = await c.storage.get('derivatives', photograph.key);
    if (bytes === undefined) continue;
    const answer = await c.ai.run('onboarding.describe-photograph', {
      studioId: jobs.studioId,
      payer: 'platform',
      input: {
        locale: options.locale,
        picture: { mediaType: photograph.mediaType, base64: bytes.toString('base64') },
      },
    });
    if (answer.status === 'over_budget') {
      return { asked: photographs.length, drafted, overBudget: true };
    }
    if (answer.status !== 'ok' || answer.output.description === null) continue;
    try {
      const kept = await c.kernel.run(
        commands.asset.suggestDescription,
        { assetId: photograph.assetId, description: answer.output.description },
        jobs,
      );
      if (kept.status === 'done' && kept.output.suggested) drafted += 1;
    } catch {
      // The guard refused this draft. The photograph waits for the studio, as it did before.
    }
  }
  return { asked: photographs.length, drafted, overBudget: false };
}
