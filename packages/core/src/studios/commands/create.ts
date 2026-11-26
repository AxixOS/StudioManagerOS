import { getEnv } from '@studio/config/env';
import { isUniqueViolation, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { studioProfileSchema } from '../domain/settings.ts';
import { slugSchema } from '../domain/slug.ts';

/** A signed-in person creates a studio and becomes its owner. */
export const studioCreate = defineCommand({
  name: 'studio.create',
  summary: 'Create a studio and make the signed-in person its owner.',
  input: studioProfileSchema.extend({ slug: slugSchema }),
  output: z.strictObject({ studioId: z.uuid(), slug: z.string() }),
  permission: 'studios:create',
  effect: 'write',
  scope: 'new-studio',
  // Creating a tenant is account administration: never reachable from an AI door.
  category: 'accounts',
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'needs_a_person');
    const { slug, ...profile } = input;
    try {
      await queries.studios.insertStudio(ctx.tx, { id: ctx.studioId, slug, ...profile });
      await queries.studios.insertPrimarySubdomain(ctx.tx, {
        studioId: ctx.studioId,
        host: `${slug}.${getEnv().SITES_DOMAIN}`,
        now: ctx.now,
      });
    } catch (error) {
      // The slug is also the site's host name, so either constraint means "taken".
      if (isUniqueViolation(error)) throw new CommandError('conflict', 'slug_taken');
      throw error;
    }
    await queries.members.insertMember(ctx.tx, {
      studioId: ctx.studioId,
      userId: ctx.actor.userId,
      role: 'owner',
    });
    ctx.entity('studio', ctx.studioId);
    return { studioId: ctx.studioId, slug };
  },
});
