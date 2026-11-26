/**
 * Descriptions a model drafts for photographs that onboarding brought over
 * without one (plan decision 8c). The jobs app asks which photographs of a run
 * still need one, has a model draft it, and keeps each draft beside its
 * photograph as a suggestion. The studio uses it, changes it or writes its own
 * (`asset.describe`); a suggestion never stands in for a description.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { checkDescription } from '../../onboarding/domain/describe.ts';
import { variantSchema, variantPath } from '../domain/assets.ts';

/** The size a model is shown: wide enough to see what is there, small enough to cost little. */
const SHOWN_WIDTH = 960;

export const assetUndescribed = defineCommand({
  name: 'asset.undescribed',
  summary:
    'List the photographs of an onboarding run that have neither a description nor a suggestion yet, with the size a model is shown.',
  input: z.strictObject({ assetIds: z.array(z.uuid()).max(50) }),
  output: z.strictObject({
    photographs: z.array(
      z.strictObject({
        assetId: z.uuid(),
        /** Where that size lies in the public bucket. */
        key: z.string(),
        mediaType: z.literal('image/webp'),
      }),
    ),
  }),
  permission: 'onboarding:work',
  effect: 'read',
  async handler(ctx, input) {
    const photographs = [];
    for (const assetId of input.assetIds) {
      const asset = await queries.media.findAsset(ctx.tx, assetId);
      if (
        asset === undefined ||
        asset.deletedAt !== null ||
        asset.status !== 'ready' ||
        asset.alt !== null ||
        asset.altSuggestion !== null ||
        asset.pipelineVersion === null
      ) {
        continue;
      }
      const webp = z
        .array(variantSchema)
        .catch([])
        .parse(asset.variants)
        .filter((variant) => variant.format === 'webp')
        .sort((a, b) => a.width - b.width);
      // The size closest to the one a model is shown, from below; else the smallest there is.
      const shown = webp.findLast((variant) => variant.width <= SHOWN_WIDTH) ?? webp[0];
      if (shown === undefined) continue;
      photographs.push({
        assetId: asset.id,
        key: variantPath(asset.publicId, asset.pipelineVersion, shown.width, 'webp'),
        mediaType: 'image/webp' as const,
      });
    }
    return { photographs };
  },
});

export const assetSuggestDescription = defineCommand({
  name: 'asset.suggest-description',
  summary:
    'Keep a description a model drafted beside a photograph that has none, for the studio to check.',
  input: z.strictObject({ assetId: z.uuid(), description: z.string().max(400) }),
  output: z.strictObject({ assetId: z.uuid(), suggested: z.boolean() }),
  permission: 'onboarding:work',
  effect: 'write',
  async handler(ctx, input) {
    // Held against the same guard again: nothing reaches the studio that it would refuse.
    const checked = checkDescription(input.description);
    if (!checked.ok) {
      throw new CommandError('invalid_input', 'description', [
        { path: 'description', code: checked.problem },
      ]);
    }
    const asset = await queries.media.suggestAlt(
      ctx.tx,
      input.assetId,
      checked.description,
      ctx.now,
    );
    // Described meanwhile, or taken out of the library: there is nothing to suggest for.
    if (asset === undefined) return { assetId: input.assetId, suggested: false };
    ctx.entity('asset', asset.id);
    return { assetId: asset.id, suggested: true };
  },
});
