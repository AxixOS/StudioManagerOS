import { queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { lookOrDefault, lookSchema } from '../domain/look.ts';

export const siteGet = defineCommand({
  name: 'site.get',
  summary: "Read the public site's host and its look.",
  input: z.strictObject({}),
  output: z.strictObject({
    /** The host the site is served on, or `null` if the studio has none. */
    host: z.string().nullable(),
    look: lookSchema,
  }),
  permission: 'site:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    return {
      host: (await queries.site.findPrimaryHost(ctx.tx)) ?? null,
      look: lookOrDefault(await queries.site.findSiteSettings(ctx.tx)),
    };
  },
});

/**
 * Changes how the live site looks, at once and for every visitor. That is a
 * publication, so it never runs on its own: a person approves the new look.
 */
export const siteSetLook = defineCommand({
  name: 'site.set-look',
  summary: 'Change the layout and the colours of the public site.',
  input: lookSchema,
  output: z.strictObject({ look: lookSchema }),
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const current = lookOrDefault(await queries.site.findSiteSettings(ctx.tx));
    return {
      facts: [
        { key: 'site', value: (await queries.site.findPrimaryHost(ctx.tx)) ?? '' },
        { key: 'layout', value: input.layout },
        { key: 'palette', value: input.palette },
        { key: 'currentLayout', value: current.layout },
        { key: 'currentPalette', value: current.palette },
      ],
    };
  },
  async handler(ctx, input) {
    const saved = await queries.site.saveSiteLook(ctx.tx, {
      studioId: ctx.studioId,
      layout: input.layout,
      palette: input.palette,
      now: ctx.now,
    });
    ctx.entity('site', saved.id);
    return { look: lookOrDefault(saved) };
  },
});
