import { queries } from '@studio/db';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { studioProfileSchema } from '../domain/settings.ts';
import { studioDto, toStudioDto } from './get.ts';

export const studioUpdateProfile = defineCommand({
  name: 'studio.update-profile',
  summary: "Change the studio's name, language, time zone or currency.",
  input: studioProfileSchema,
  output: studioDto,
  permission: 'studio:update',
  effect: 'write',
  async handler(ctx, input) {
    const studio = await queries.studios.updateStudioProfile(ctx.tx, ctx.studioId, input, ctx.now);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    ctx.entity('studio', studio.id);
    return toStudioDto(studio);
  },
});
