/**
 * Sending a questionnaire to a client (ADR 0058): a proposal a person
 * approves. Approving it copies the questions as they are now into a request
 * that is open for 14 days, and emails the client a link into the portal. The
 * one reminder, 3 days before it closes, goes out under the same approval.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, publicToken } from '../../kernel/index.ts';
import { emailKey } from '../../clients/domain/keys.ts';
import { lastOpenDay } from '../../galleries/domain/galleries.ts';
import { questionnairePath, sentLinkExpiry } from '../../portal/domain/portal.ts';
import { localeSchema } from '../../studios/domain/settings.ts';
import { answerUntil, remindsBefore } from '../domain/terms.ts';

export const questionnaireSend = defineCommand({
  name: 'questionnaire.send',
  summary:
    'Send a questionnaire to a client to answer in the portal, with one reminder before it closes.',
  input: z.strictObject({ questionnaireId: z.uuid(), clientId: z.uuid(), locale: localeSchema }),
  output: z.strictObject({ requestId: z.uuid(), openUntil: z.iso.datetime() }),
  permission: 'questionnaires:send',
  effect: 'send',
  proposalTtlSeconds: 7 * 24 * 3600,
  async preview(ctx, { questionnaireId, clientId }) {
    const questionnaire = await queries.questionnaires.findQuestionnaire(ctx.tx, questionnaireId);
    if (questionnaire === undefined) throw new CommandError('not_found', 'questionnaire');
    const client = await queries.clients.findClient(ctx.tx, clientId);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    return {
      facts: [
        { key: 'questionnaire', value: questionnaire.title },
        { key: 'questions', value: String(questionnaire.questions.length) },
        { key: 'to', value: client?.email ?? '' },
        { key: 'lastDay', value: lastOpenDay(answerUntil(ctx.now), studio?.timeZone ?? 'UTC') },
      ],
    };
  },
  async handler(ctx, { questionnaireId, clientId, locale }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const questionnaire = await queries.questionnaires.findQuestionnaire(ctx.tx, questionnaireId);
    if (questionnaire === undefined || questionnaire.archivedAt !== null) {
      throw new CommandError('not_found', 'questionnaire');
    }
    if (questionnaire.questions.length === 0) throw new CommandError('conflict', 'no_questions');
    const client = await queries.clients.findClient(ctx.tx, clientId);
    const key = emailKey(client?.email);
    if (client === undefined || client.deletedAt !== null || key === null) {
      throw new CommandError('conflict', 'client_has_no_email');
    }
    const openUntil = answerUntil(ctx.now);
    const request = await queries.questionnaires.insertRequest(ctx.tx, {
      studioId: ctx.studioId,
      questionnaireId: questionnaire.id,
      clientId: client.id,
      ref: publicToken(),
      title: questionnaire.title,
      intro: questionnaire.intro,
      questions: questionnaire.questions,
      sentAt: ctx.now,
      sendApprovalId: ctx.approvalId,
      openUntil,
      createdAt: ctx.now,
    });
    const viewer = await queries.portal.ensureViewer(ctx.tx, {
      studioId: ctx.studioId,
      email: client.email ?? '',
      emailKey: key,
      clientId: client.id,
    });
    const link = await queries.portal.insertLink(ctx.tx, {
      studioId: ctx.studioId,
      viewerId: viewer.id,
      kind: 'questionnaire',
      landing: questionnairePath(request.ref),
      locale,
      expiresAt: sentLinkExpiry(ctx.now),
      createdAt: ctx.now,
    });
    await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
    ctx.entity('questionnaire-request', request.id);
    return { requestId: request.id, openUntil: openUntil.toISOString() };
  },
});

export const questionnaireRemindDue = defineCommand({
  name: 'questionnaire.remind-due',
  summary:
    'Remind once, with a new link, every client who has not answered a questionnaire that closes soon.',
  input: z.strictObject({}),
  output: z.strictObject({ reminded: z.int() }),
  permission: 'contracts:deliver',
  effect: 'write',
  async handler(ctx) {
    const due = await queries.questionnaires.requestsToRemind(ctx.tx, {
      now: ctx.now,
      remindsBefore: remindsBefore(ctx.now),
    });
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    let reminded = 0;
    for (const found of due) {
      // Locked, and looked at again: an answer that arrived a moment ago needs no reminder.
      const request = await queries.questionnaires.lockRequest(ctx.tx, found.id);
      if (request === undefined || request.answeredAt !== null || request.remindedAt !== null) {
        continue;
      }
      const client = await queries.clients.findClient(ctx.tx, request.clientId);
      const key = emailKey(client?.email);
      await queries.questionnaires.markReminded(ctx.tx, request.id, ctx.now);
      ctx.entity('questionnaire-request', request.id);
      if (client === undefined || key === null) continue;
      const viewer = await queries.portal.ensureViewer(ctx.tx, {
        studioId: ctx.studioId,
        email: client.email ?? '',
        emailKey: key,
        clientId: client.id,
      });
      const link = await queries.portal.insertLink(ctx.tx, {
        studioId: ctx.studioId,
        viewerId: viewer.id,
        kind: 'questionnaire-reminder',
        landing: questionnairePath(request.ref),
        locale: studio?.defaultLocale ?? 'en',
        // The link works until the questionnaire closes, and never longer than a sent link.
        expiresAt: new Date(
          Math.min(request.openUntil.getTime(), sentLinkExpiry(ctx.now).getTime()),
        ),
        createdAt: ctx.now,
      });
      await ctx.emit('portal/link.created', { studioId: ctx.studioId, linkId: link.id });
      reminded += 1;
    }
    return { reminded };
  },
});
