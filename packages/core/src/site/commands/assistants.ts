/**
 * Whether the studio's site answers customers' AI assistants through its
 * public MCP server (plan decision 19, ADR 0057): on until the studio switches
 * it off. Changing what the site says to the world is a publication, so a
 * person approves it.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { DEFAULT_LOOK } from '../domain/look.ts';

export const siteAssistants = defineCommand({
  name: 'site.assistants',
  summary:
    'Whether the studio’s public MCP server answers customers’ AI assistants, and the studio’s name as it says it.',
  input: z.strictObject({}),
  output: z.strictObject({ answers: z.boolean(), studioName: z.string() }),
  permission: 'site:read',
  effect: 'read',
  exposure: { mcpPublic: true },
  async handler(ctx) {
    const [settings, studio] = await Promise.all([
      queries.site.findSiteSettings(ctx.tx),
      queries.studios.currentStudio(ctx.tx, ctx.studioId),
    ]);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    return { answers: settings?.answersAssistants ?? true, studioName: studio.name };
  },
});

export const siteSetAssistants = defineCommand({
  name: 'site.set-assistants',
  summary: 'Switch the site’s public MCP server for customers’ AI assistants on or off.',
  input: z.strictObject({ answers: z.boolean() }),
  output: z.strictObject({ answers: z.boolean() }),
  permission: 'site:publish',
  effect: 'publish',
  preview(_ctx, { answers }) {
    return Promise.resolve({ facts: [{ key: 'answers', value: answers ? 'on' : 'off' }] });
  },
  async handler(ctx, { answers }) {
    const saved = await queries.site.saveAnswersAssistants(ctx.tx, {
      studioId: ctx.studioId,
      answersAssistants: answers,
      defaultLook: DEFAULT_LOOK,
      now: ctx.now,
    });
    ctx.entity('site-settings', saved.id);
    return { answers: saved.answersAssistants };
  },
});
