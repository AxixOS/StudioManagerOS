/**
 * A client's contracts and questionnaires in the portal (ADR 0058): reading a
 * contract and signing or declining it, and answering a questionnaire once.
 * The evidence a signature keeps (the address and the browser) is read here
 * from the request, never from the form. Each press is answered with a
 * redirect back, unless something was wrong: then the page is drawn again
 * with what was typed kept.
 */
import { commands } from '@studio/core';
import { isCommandError, type PortalActor } from '@studio/core/kernel';
import { contractPath, questionnairePath } from '@studio/core/portal';
import { ContractDocument, DOCUMENT_CSS } from '@studio/documents';
import {
  PortalContract,
  PortalNotFound,
  PortalQuestionnaire,
  siteTranslator,
  type ContractProblem,
} from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';
import { back, field, page, type PortalAnswer, type PortalContext } from './portal-answer.tsx';

const CONTRACT = /^\/_portal\/c\/([a-f0-9]{32})$/;
const QUESTIONNAIRE = /^\/_portal\/q\/([a-f0-9]{32})$/;

export const contractRefOf = (address: string): string | undefined => CONTRACT.exec(address)?.[1];
export const questionnaireRefOf = (address: string): string | undefined =>
  QUESTIONNAIRE.exec(address)?.[1];

/** What the request says about itself: the first address it passed through, and its browser. */
export function evidenceOf(request: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip =
    forwarded !== undefined && forwarded !== '' ? forwarded : request.headers.get('x-real-ip');
  return {
    ipAddress: ip === null || ip === '' ? null : ip.slice(0, 64),
    userAgent: request.headers.get('user-agent')?.slice(0, 512) ?? null,
  };
}

const dayOf = (ctx: PortalContext, iso: string): string =>
  new Intl.DateTimeFormat(ctx.locale === 'de' ? 'de-AT' : 'en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(new Date(iso).getTime() - 1));

const notFound = (ctx: PortalContext): PortalAnswer => {
  const t = siteTranslator(ctx.locale);
  return page(t('portal.gallery.notFound'), <PortalNotFound t={t} />, 404);
};

async function contractPage(
  ref: string,
  ctx: PortalContext,
  actor: PortalActor,
  shown: { problem: ContractProblem | null; typed: string } = { problem: null, typed: '' },
): Promise<PortalAnswer> {
  let result;
  try {
    result = await getKernel().run(commands.contract.portalView, { ref }, actor);
  } catch (error) {
    if (isCommandError(error) && error.code === 'not_found') return notFound(ctx);
    throw error;
  }
  if (result.status !== 'done') throw new Error('Reading a contract must not need approval.');
  const view = result.output;
  const state = view.signable
    ? 'sign'
    : view.status === 'signed' || view.status === 'executed' || view.status === 'declined'
      ? view.status
      : 'closed';
  return page(
    view.title,
    <PortalContract
      title={view.title}
      document={
        <>
          {/* The one stylesheet of documents, fixed: nothing a studio typed. */}
          <style dangerouslySetInnerHTML={{ __html: DOCUMENT_CSS }} />
          <ContractDocument
            titleLevel={2}
            contract={{
              locale: view.locale,
              title: view.title,
              studioName: ctx.studioName,
              blocks: view.blocks,
              // The page shows what it says; who signed and from where is in the executed PDF.
              contentHash: null,
              timeZone: 'UTC',
              sentAt: null,
              executedAt: null,
              signatures: [],
            }}
          />
        </>
      }
      state={state}
      until={view.openUntil === null || state !== 'sign' ? null : dayOf(ctx, view.openUntil)}
      consent={view.consent}
      contentHash={view.contentHash}
      action={contractPath(ref)}
      problem={shown.problem}
      typed={shown.typed}
      t={siteTranslator(ctx.locale)}
    />,
    shown.problem === null ? 200 : 422,
  );
}

const SIGN_PROBLEMS: readonly string[] = [
  'signature_missing',
  'signature_too_long',
  'signature_unreadable',
  'contract_changed',
  'contract_closed',
];

async function contractPost(
  request: Request,
  ref: string,
  what: string,
  data: FormData,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  const kernel = getKernel();
  const address = contractPath(ref);
  if (what === 'decline') {
    try {
      await kernel.run(
        commands.contract.decline,
        { ref, reason: field(data, 'reason').slice(0, 1000) },
        actor,
      );
    } catch (error) {
      if (!isCommandError(error)) throw error;
    }
    return back(address);
  }
  if (what !== 'sign') return back(address);
  const typed = field(data, 'typed').slice(0, 240);
  const drawn = field(data, 'drawn').slice(0, 6000);
  if (data.get('consent') !== 'yes') {
    return contractPage(ref, ctx, actor, { problem: 'consent', typed });
  }
  try {
    await kernel.run(
      commands.contract.sign,
      {
        ref,
        contentHash: field(data, 'hash'),
        signature:
          drawn !== '' ? { method: 'drawn', path: drawn } : { method: 'typed', name: typed },
        consent: true,
        evidence: evidenceOf(request),
      },
      actor,
    );
  } catch (error) {
    if (isCommandError(error)) {
      const reason = error.reason ?? '';
      if (SIGN_PROBLEMS.includes(reason)) {
        return contractPage(ref, ctx, actor, { problem: reason as ContractProblem, typed });
      }
      if (error.code === 'invalid_input') {
        return contractPage(ref, ctx, actor, { problem: 'signature_missing', typed });
      }
      // Signed already, or closed meanwhile: the page says how it stands.
      return back(address);
    }
    throw error;
  }
  return back(address);
}

const answerText = (
  ctx: PortalContext,
  question: { kind: string },
  answer: string | string[] | boolean | undefined,
): string => {
  const t = siteTranslator(ctx.locale);
  if (answer === undefined) return '–';
  if (typeof answer === 'boolean') {
    return answer ? t('portal.questionnaire.yes') : t('portal.questionnaire.no');
  }
  if (Array.isArray(answer)) return answer.join(', ');
  if (question.kind === 'date') {
    return new Intl.DateTimeFormat(ctx.locale === 'de' ? 'de-AT' : 'en-GB', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${answer}T00:00:00Z`));
  }
  return answer;
};

async function questionnairePage(
  ref: string,
  ctx: PortalContext,
  actor: PortalActor,
  shown: {
    values: Record<string, string[]>;
    problems: Record<string, 'answer_required' | 'answer_invalid'>;
  } = { values: {}, problems: {} },
): Promise<PortalAnswer> {
  let result;
  try {
    result = await getKernel().run(commands.questionnaire.portalView, { ref }, actor);
  } catch (error) {
    if (isCommandError(error) && error.code === 'not_found') return notFound(ctx);
    throw error;
  }
  if (result.status !== 'done') throw new Error('Reading a questionnaire must not need approval.');
  const view = result.output;
  const answers = view.answers;
  return page(
    view.title,
    <PortalQuestionnaire
      title={view.title}
      intro={view.intro}
      state={view.open ? 'open' : answers === null ? 'closed' : 'answered'}
      until={dayOf(ctx, view.openUntil)}
      questions={view.questions}
      values={shown.values}
      problems={shown.problems}
      answered={
        answers === null
          ? []
          : view.questions.map((question) => ({
              label: question.label,
              answer: answerText(ctx, question, answers[question.key]),
            }))
      }
      action={questionnairePath(ref)}
      t={siteTranslator(ctx.locale)}
    />,
    Object.keys(shown.problems).length === 0 ? 200 : 422,
  );
}

async function questionnairePost(
  ref: string,
  data: FormData,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  // Every field that names a question, with all its values: a group of boxes sends several.
  const form: Record<string, string[]> = {};
  const values: Record<string, string[]> = {};
  for (const name of new Set(data.keys())) {
    if (!/^q-[a-z0-9]{8}$/.test(name)) continue;
    const given = data.getAll(name).filter((value) => typeof value === 'string');
    form[name] = given.slice(0, 30).map((value) => value.slice(0, 5000));
    values[name.slice(2)] = form[name];
  }
  try {
    await getKernel().run(commands.questionnaire.answer, { ref, form }, actor);
  } catch (error) {
    if (isCommandError(error) && error.code === 'invalid_input' && error.reason === 'answers') {
      const problems: Record<string, 'answer_required' | 'answer_invalid'> = {};
      for (const issue of error.issues) {
        problems[issue.path] =
          issue.code === 'answer_required' ? 'answer_required' : 'answer_invalid';
      }
      return questionnairePage(ref, ctx, actor, { values, problems });
    }
    if (!isCommandError(error)) throw error;
  }
  return back(questionnairePath(ref));
}

export async function paperworkGet(
  address: string,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer | undefined> {
  const contract = contractRefOf(address);
  if (contract !== undefined) return contractPage(contract, ctx, actor);
  const questionnaire = questionnaireRefOf(address);
  if (questionnaire !== undefined) return questionnairePage(questionnaire, ctx, actor);
  return undefined;
}

export async function paperworkPost(
  request: Request,
  address: string,
  what: string,
  data: FormData,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer | undefined> {
  const contract = contractRefOf(address);
  if (contract !== undefined) return contractPost(request, contract, what, data, ctx, actor);
  const questionnaire = questionnaireRefOf(address);
  if (questionnaire !== undefined && what === 'answer') {
    return questionnairePost(questionnaire, data, ctx, actor);
  }
  return undefined;
}
