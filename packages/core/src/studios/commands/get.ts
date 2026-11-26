import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

export const studioDto = z.strictObject({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  defaultLocale: z.string(),
  timeZone: z.string(),
  currency: z.string(),
});

export type StudioDto = z.infer<typeof studioDto>;

export function toStudioDto(studio: queries.studios.Studio): StudioDto {
  return {
    id: studio.id,
    slug: studio.slug,
    name: studio.name,
    defaultLocale: studio.defaultLocale,
    timeZone: studio.timeZone,
    currency: studio.currency,
  };
}

export const studioGet = defineCommand({
  name: 'studio.get',
  summary: "Read the studio's name, language, time zone and currency.",
  input: z.strictObject({}),
  output: studioDto,
  permission: 'studio:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    return toStudioDto(studio);
  },
});
