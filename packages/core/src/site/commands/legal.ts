/**
 * What a studio's site says about who runs it, and the studio's own analytics
 * ID (plan decision 9). Both change what every visitor sees, so a change is a
 * publication: a person approves it.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { LEGAL_WORDING } from '../domain/legal-texts.ts';
import {
  analyticsIdSchema,
  legalProfileProblems,
  legalProfileSchema,
  type LegalProfile,
} from '../domain/legal.ts';
import { DEFAULT_LOOK } from '../domain/look.ts';

/** The profile as stored, or `null` if there is none that can be read. */
export function storedLegalProfile(settings: { legal: unknown } | undefined): LegalProfile | null {
  const parsed = legalProfileSchema.safeParse(settings?.legal);
  return parsed.success ? parsed.data : null;
}

const legalOutput = z.strictObject({
  profile: legalProfileSchema.nullable(),
  analyticsId: z.string().nullable(),
  /** Which edition of the platform's wording the pages use, and whether anybody has checked it. */
  wording: z.strictObject({ edition: z.int(), status: z.enum(['draft', 'reviewed']) }),
});

export const siteLegal = defineCommand({
  name: 'site.legal',
  summary: 'Read what the site says about who runs it, and the analytics ID it uses.',
  input: z.strictObject({}),
  output: legalOutput,
  permission: 'site:read',
  effect: 'read',
  async handler(ctx) {
    const settings = await queries.site.findSiteSettings(ctx.tx);
    return {
      profile: storedLegalProfile(settings),
      analyticsId: settings?.analyticsId ?? null,
      wording: { ...LEGAL_WORDING },
    };
  },
});

export const siteSetLegal = defineCommand({
  name: 'site.set-legal',
  summary: 'Change what the site says about who runs it, and its analytics ID.',
  input: z.strictObject({ profile: legalProfileSchema, analyticsId: analyticsIdSchema.nullable() }),
  output: legalOutput,
  permission: 'site:publish',
  effect: 'publish',
  async preview(ctx, input) {
    const problems = legalProfileProblems(input.profile);
    if (problems.length > 0) {
      throw new CommandError(
        'invalid_input',
        'legal',
        problems.map((code) => ({ path: 'profile.registerCourt', code })),
      );
    }
    const settings = await queries.site.findSiteSettings(ctx.tx);
    return {
      facts: [
        { key: 'site', value: (await queries.site.findPrimaryHost(ctx.tx)) ?? '' },
        { key: 'business', value: input.profile.businessName },
        { key: 'analyticsId', value: input.analyticsId ?? '' },
        { key: 'currentAnalyticsId', value: settings?.analyticsId ?? '' },
      ],
    };
  },
  async handler(ctx, input) {
    if (legalProfileProblems(input.profile).length > 0) {
      throw new CommandError('invalid_input', 'legal');
    }
    const saved = await queries.site.saveSiteLegal(ctx.tx, {
      studioId: ctx.studioId,
      legal: input.profile,
      analyticsId: input.analyticsId,
      defaultLook: DEFAULT_LOOK,
      now: ctx.now,
    });
    ctx.entity('site', saved.id);
    return {
      profile: storedLegalProfile(saved),
      analyticsId: saved.analyticsId,
      wording: { ...LEGAL_WORDING },
    };
  },
});
