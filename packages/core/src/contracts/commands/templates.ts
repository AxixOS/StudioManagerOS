/**
 * A studio's contract templates (ADR 0058): the list, copying the platform's
 * starters, writing one and archiving it. A template is never deleted.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { fieldsIn, MAX_TEMPLATE_CHARS, readTemplate } from '../domain/merge.ts';
import { STARTER_WORDING, STARTERS } from '../domain/starters.ts';

const templateSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  locale: localeSchema,
  body: z.string(),
  /** Copied from one of the platform's starters, whose wording may still be a draft. */
  starter: z.string().nullable(),
  /** Fields the template names that do not exist: it cannot be sent until they are put right. */
  unknownFields: z.array(z.string()),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
});

const asTemplate = (row: queries.contracts.ContractTemplate): z.input<typeof templateSchema> => ({
  id: row.id,
  name: row.name,
  locale: row.locale === 'de' ? 'de' : 'en',
  body: row.body,
  starter: row.starter,
  unknownFields: fieldsIn(readTemplate(row.body)).unknown,
  archived: row.archivedAt !== null,
  updatedAt: row.updatedAt.toISOString(),
});

export const contractTemplates = defineCommand({
  name: 'contract.templates',
  summary:
    "List the studio's contract templates, and say whether the starters' wording was checked.",
  input: z.strictObject({ archived: z.boolean().default(false) }),
  output: z.strictObject({
    templates: z.array(templateSchema),
    /** Whether anybody has checked the starters' wording yet (plan decision 20). */
    starterWording: z.enum(['draft', 'reviewed']),
    /** The starters, by key and language, the studio has no copy of yet. */
    startersLeft: z.int(),
  }),
  permission: 'contracts:read',
  effect: 'read',
  async handler(ctx, { archived }) {
    const rows = await queries.contracts.listTemplates(ctx.tx, { archived });
    const copied = await queries.contracts.startersCopied(ctx.tx);
    const left = STARTERS.filter(
      (starter) =>
        !copied.some((copy) => copy.starter === starter.key && copy.locale === starter.locale),
    );
    return {
      templates: rows.map(asTemplate),
      starterWording: STARTER_WORDING.status,
      startersLeft: left.length,
    };
  },
});

export const contractAddStarters = defineCommand({
  name: 'contract.add-starters',
  summary:
    'Copy the platform’s starter templates, a photography contract and three model releases, into the studio.',
  input: z.strictObject({}),
  output: z.strictObject({ added: z.int() }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx) {
    const copied = await queries.contracts.startersCopied(ctx.tx);
    let added = 0;
    for (const starter of STARTERS) {
      if (copied.some((copy) => copy.starter === starter.key && copy.locale === starter.locale)) {
        continue;
      }
      const row = await queries.contracts.insertTemplate(ctx.tx, {
        studioId: ctx.studioId,
        name: starter.name,
        locale: starter.locale,
        body: starter.body,
        starter: starter.key,
      });
      ctx.entity('contract-template', row.id);
      added += 1;
    }
    return { added };
  },
});

export const contractSaveTemplate = defineCommand({
  name: 'contract.save-template',
  summary: 'Write a contract template: a new one, or a change to one the studio has.',
  input: z.strictObject({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(160),
    locale: localeSchema,
    body: z.string().max(MAX_TEMPLATE_CHARS),
  }),
  output: z.strictObject({ id: z.uuid(), unknownFields: z.array(z.string()) }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx, { id, name, locale, body }) {
    if (readTemplate(body).length === 0) {
      throw new CommandError('invalid_input', 'template_empty', [{ path: 'body', code: 'empty' }]);
    }
    const unknownFields = fieldsIn(readTemplate(body)).unknown;
    if (id === undefined) {
      const row = await queries.contracts.insertTemplate(ctx.tx, {
        studioId: ctx.studioId,
        name,
        locale,
        body,
      });
      ctx.entity('contract-template', row.id);
      return { id: row.id, unknownFields };
    }
    const existing = await queries.contracts.findTemplate(ctx.tx, id);
    if (existing === undefined) throw new CommandError('not_found', 'template');
    await queries.contracts.updateTemplate(ctx.tx, id, { name, locale, body }, ctx.now);
    ctx.entity('contract-template', id);
    return { id, unknownFields };
  },
});

export const contractArchiveTemplate = defineCommand({
  name: 'contract.archive-template',
  summary: 'Archive a contract template, or bring it back. Contracts made from it keep their text.',
  input: z.strictObject({ id: z.uuid(), archived: z.boolean() }),
  output: z.strictObject({ archived: z.boolean() }),
  permission: 'contracts:edit',
  effect: 'write',
  async handler(ctx, { id, archived }) {
    const existing = await queries.contracts.findTemplate(ctx.tx, id);
    if (existing === undefined) throw new CommandError('not_found', 'template');
    await queries.contracts.updateTemplate(
      ctx.tx,
      id,
      { archivedAt: archived ? (existing.archivedAt ?? ctx.now) : null },
      ctx.now,
    );
    ctx.entity('contract-template', id);
    return { archived };
  },
});
