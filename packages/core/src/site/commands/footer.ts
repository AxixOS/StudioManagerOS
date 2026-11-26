/**
 * The footer of a studio's site (ADR 0062): read for the admin, and changed by
 * an approved proposal, because it is on every public page at once.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { footerSchema, footersOf, footerTextSchema } from '../domain/footer.ts';
import { DEFAULT_LOOK } from '../domain/look.ts';
import { plainText } from '../domain/rich-text.ts';

export const siteFooter = defineCommand({
  name: 'site.footer',
  summary: 'Read what the foot of every page of the site says, per language.',
  input: z.strictObject({}),
  output: z.strictObject({ footer: footerSchema }),
  permission: 'site:read',
  effect: 'read',
  async handler(ctx) {
    return { footer: footersOf((await queries.site.findSiteSettings(ctx.tx))?.footer) };
  },
});

export const siteSetFooter = defineCommand({
  name: 'site.set-footer',
  summary: 'Change what the foot of every page says in one language, or take it away.',
  input: z.strictObject({
    locale: localeSchema,
    /** `null` takes the language's footer away: the foot then shows the name and the legal links. */
    footer: footerTextSchema.nullable(),
  }),
  output: z.strictObject({ footer: footerSchema }),
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const words =
      input.footer === null ? 0 : plainText(input.footer).split(/\s+/).filter(Boolean).length;
    return {
      facts: [
        { key: 'site', value: (await queries.site.findPrimaryHost(ctx.tx)) ?? '' },
        { key: 'locale', value: input.locale },
        { key: 'words', value: String(words) },
      ],
    };
  },
  async handler(ctx, input) {
    const current = footersOf((await queries.site.findSiteSettings(ctx.tx))?.footer);
    const others = Object.fromEntries(
      Object.entries(current).filter(([locale]) => locale !== input.locale),
    );
    const footer = input.footer === null ? others : { ...others, [input.locale]: input.footer };
    const saved = await queries.site.saveSiteFooter(ctx.tx, {
      studioId: ctx.studioId,
      footer,
      defaultLook: DEFAULT_LOOK,
      now: ctx.now,
    });
    ctx.entity('site', saved.id);
    return { footer: footersOf(saved.footer) };
  },
});
