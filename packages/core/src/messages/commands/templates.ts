/**
 * A studio's email templates (ADR 0059): the list, writing one, archiving it.
 * A template is never deleted: a sequence that names it keeps working.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import {
  fieldsNamed,
  MAX_BODY,
  MAX_SUBJECT,
  paragraphsOf,
  TEMPLATE_KINDS,
} from '../domain/templates.ts';

export const templateSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  locale: localeSchema,
  kind: z.enum(TEMPLATE_KINDS),
  subject: z.string(),
  body: z.string(),
  /** Fields it names that do not exist: an email from it would never go out. */
  unknownFields: z.array(z.string()),
  archived: z.boolean(),
});

const asTemplate = (row: queries.messages.EmailTemplate): z.input<typeof templateSchema> => ({
  id: row.id,
  name: row.name,
  locale: row.locale === 'de' ? 'de' : 'en',
  kind: row.kind,
  subject: row.subject,
  body: row.body,
  unknownFields: fieldsNamed([row.subject, ...paragraphsOf(row.body)]).unknown,
  archived: row.archivedAt !== null,
});

export const messageTemplates = defineCommand({
  name: 'message.templates',
  summary: "List the studio's email templates.",
  input: z.strictObject({ archived: z.boolean().default(false) }),
  output: z.strictObject({ templates: z.array(templateSchema) }),
  permission: 'messages:read',
  effect: 'read',
  async handler(ctx, { archived }) {
    const rows = await queries.messages.listTemplates(ctx.tx, { archived });
    return { templates: rows.map(asTemplate) };
  },
});

export const messageSaveTemplate = defineCommand({
  name: 'message.save-template',
  summary: 'Write an email template: a new one, or a change to one the studio has.',
  input: z.strictObject({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(160),
    locale: localeSchema,
    kind: z.enum(TEMPLATE_KINDS),
    subject: z.string().trim().min(1).max(MAX_SUBJECT),
    body: z.string().max(MAX_BODY),
  }),
  output: z.strictObject({ id: z.uuid(), unknownFields: z.array(z.string()) }),
  permission: 'messages:edit',
  effect: 'write',
  async handler(ctx, { id, ...template }) {
    if (paragraphsOf(template.body).length === 0) {
      throw new CommandError('invalid_input', 'template_empty', [{ path: 'body', code: 'empty' }]);
    }
    const unknownFields = fieldsNamed([template.subject, ...paragraphsOf(template.body)]).unknown;
    if (id === undefined) {
      const row = await queries.messages.insertTemplate(ctx.tx, {
        studioId: ctx.studioId,
        ...template,
      });
      ctx.entity('email-template', row.id);
      return { id: row.id, unknownFields };
    }
    if ((await queries.messages.findTemplate(ctx.tx, id)) === undefined) {
      throw new CommandError('not_found', 'template');
    }
    await queries.messages.updateTemplate(ctx.tx, id, template, ctx.now);
    ctx.entity('email-template', id);
    return { id, unknownFields };
  },
});

export const messageArchiveTemplate = defineCommand({
  name: 'message.archive-template',
  summary: 'Archive an email template, or bring it back.',
  input: z.strictObject({ id: z.uuid(), archived: z.boolean() }),
  output: z.strictObject({ archived: z.boolean() }),
  permission: 'messages:edit',
  effect: 'write',
  async handler(ctx, { id, archived }) {
    const existing = await queries.messages.findTemplate(ctx.tx, id);
    if (existing === undefined) throw new CommandError('not_found', 'template');
    await queries.messages.updateTemplate(
      ctx.tx,
      id,
      { archivedAt: archived ? (existing.archivedAt ?? ctx.now) : null },
      ctx.now,
    );
    ctx.entity('email-template', id);
    return { archived };
  },
});
