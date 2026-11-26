import type { ReactNode } from 'react';
import type { SiteTranslate } from '../translator.ts';
import { PortalPage, portalButton, portalInput, portalQuiet, portalStatus } from './portal.tsx';
import { SIGN_SCRIPT } from './sign-script.ts';

/**
 * A client's contracts and questionnaires in the portal (ADR 0058). Plain
 * forms in the studio's frame. The contract is the one document component,
 * handed in drawn; signing takes a typed name, or a drawing where the page's
 * few lines of script run. Every value is formatted already; nothing here
 * signs, reads or decides anything.
 */

export type ContractPageState = 'sign' | 'signed' | 'executed' | 'declined' | 'closed';

const CONTRACT_PROBLEMS = {
  signature_missing: 'portal.contract.problems.missing',
  signature_too_long: 'portal.contract.problems.tooLong',
  signature_unreadable: 'portal.contract.problems.unreadable',
  consent: 'portal.contract.problems.consent',
  contract_changed: 'portal.contract.problems.changed',
  contract_closed: 'portal.contract.problems.closed',
} as const;
export type ContractProblem = keyof typeof CONTRACT_PROBLEMS;

const CONTRACT_STATES = {
  sign: 'portal.contract.states.sign',
  signed: 'portal.contract.states.signed',
  executed: 'portal.contract.states.executed',
  declined: 'portal.contract.states.declined',
  closed: 'portal.contract.states.closed',
} as const;

export function PortalContract({
  title,
  document,
  state,
  until,
  consent,
  contentHash,
  action,
  problem,
  typed,
  t,
}: {
  title: string;
  /** The contract, drawn by the one document component. */
  document: ReactNode;
  state: ContractPageState;
  /** Its last day for signing, written for the reader; `null` once that no longer matters. */
  until: string | null;
  /** The words of the box, exactly as they are kept with the signature. */
  consent: string;
  contentHash: string;
  action: string;
  problem: ContractProblem | null;
  /** What was typed before the page said something was wrong. */
  typed: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={title}>
      <p className={portalStatus} role="status">
        {state === 'sign' && until !== null
          ? t('portal.contract.toSign', { day: until })
          : t(CONTRACT_STATES[state])}
      </p>
      <div className="overflow-x-auto rounded-site border border-line editorial:rounded-none">
        {document}
      </div>
      {state === 'sign' && (
        <>
          <form method="post" action={action} className="grid gap-5" aria-labelledby="sign-heading">
            <h2 id="sign-heading" className="text-2xl font-semibold">
              {t('portal.contract.sign')}
            </h2>
            {problem !== null && (
              <p role="alert" className="rounded-site border border-line p-4 text-base text-ink">
                {t(CONTRACT_PROBLEMS[problem])}
              </p>
            )}
            <input type="hidden" name="do" value="sign" />
            <input type="hidden" name="hash" value={contentHash} />
            <label className="block text-base font-medium text-ink">
              {t('portal.contract.typedName')}
              <input
                type="text"
                name="typed"
                autoComplete="name"
                maxLength={120}
                defaultValue={typed}
                className={portalInput}
              />
            </label>
            <div data-sign-pad="" hidden className="grid gap-2">
              <p className="text-base text-ink">{t('portal.contract.orDraw')}</p>
              <canvas
                width={600}
                height={200}
                role="img"
                aria-label={t('portal.contract.drawLabel')}
                className="block aspect-[3/1] w-full max-w-xl touch-none rounded-site border border-line bg-white text-black editorial:rounded-none"
              />
              <input type="hidden" name="drawn" value="" />
              <button
                type="button"
                data-sign-clear=""
                className={`${portalQuiet} justify-self-start`}
              >
                {t('portal.contract.clear')}
              </button>
            </div>
            <label className="flex items-start gap-3 text-base text-ink">
              <input type="checkbox" name="consent" value="yes" className="mt-1 size-5" />
              <span>{consent}</span>
            </label>
            <button type="submit" className={`${portalButton} justify-self-start`}>
              {t('portal.contract.submit')}
            </button>
            <p className="text-sm text-ink">
              {t('portal.contract.hash')} <code className="break-all">{contentHash}</code>
            </p>
          </form>
          <script dangerouslySetInnerHTML={{ __html: SIGN_SCRIPT }} />
          <details className="rounded-site border border-line p-5 editorial:rounded-none">
            <summary className="cursor-pointer text-base font-medium text-ink">
              {t('portal.contract.declineOpen')}
            </summary>
            <form method="post" action={action} className="mt-4 grid gap-4">
              <input type="hidden" name="do" value="decline" />
              <label className="block text-base font-medium text-ink">
                {t('portal.contract.reason')}
                <textarea name="reason" rows={3} maxLength={1000} className={portalInput} />
              </label>
              <button type="submit" className={`${portalQuiet} justify-self-start`}>
                {t('portal.contract.decline')}
              </button>
            </form>
          </details>
        </>
      )}
    </PortalPage>
  );
}

export interface PortalQuestion {
  key: string;
  kind: 'short' | 'long' | 'choice' | 'choices' | 'date' | 'yes-no';
  label: string;
  help: string;
  required: boolean;
  options: string[];
}

export function PortalQuestionnaire({
  title,
  intro,
  state,
  until,
  questions,
  values,
  problems,
  answered,
  action,
  t,
}: {
  title: string;
  intro: string;
  state: 'open' | 'answered' | 'closed';
  until: string;
  questions: PortalQuestion[];
  /** What was sent before the page said something was wrong, by question key. */
  values: Record<string, string[]>;
  problems: Record<string, 'answer_required' | 'answer_invalid'>;
  /** Once answered: each question with its answer, written for the reader. */
  answered: { label: string; answer: string }[];
  action: string;
  t: SiteTranslate;
}): ReactNode {
  const wrong = Object.keys(problems).length > 0;
  return (
    <PortalPage heading={title}>
      {intro !== '' && <p className="whitespace-pre-line text-lg text-ink">{intro}</p>}
      <p className={portalStatus} role="status">
        {state === 'open'
          ? t('portal.questionnaire.openUntil', { day: until })
          : t(
              state === 'answered'
                ? 'portal.questionnaire.states.answered'
                : 'portal.questionnaire.states.closed',
            )}
      </p>
      {state === 'answered' && (
        <dl className="grid gap-4">
          {answered.map((item) => (
            <div key={item.label}>
              <dt className="text-base font-semibold text-ink">{item.label}</dt>
              <dd className="mt-1 whitespace-pre-line text-base text-ink">{item.answer}</dd>
            </div>
          ))}
        </dl>
      )}
      {state === 'open' && (
        <form method="post" action={action} className="grid gap-6">
          {wrong && (
            <p role="alert" className="rounded-site border border-line p-4 text-base text-ink">
              {t('portal.questionnaire.fix')}
            </p>
          )}
          <input type="hidden" name="do" value="answer" />
          {questions.map((question) => (
            <Question
              key={question.key}
              question={question}
              given={values[question.key] ?? []}
              problem={problems[question.key]}
              t={t}
            />
          ))}
          <button type="submit" className={`${portalButton} justify-self-start`}>
            {t('portal.questionnaire.submit')}
          </button>
        </form>
      )}
    </PortalPage>
  );
}

function Question({
  question,
  given,
  problem,
  t,
}: {
  question: PortalQuestion;
  given: string[];
  problem: 'answer_required' | 'answer_invalid' | undefined;
  t: SiteTranslate;
}): ReactNode {
  const name = `q-${question.key}`;
  const helpId = `${name}-help`;
  const errorId = `${name}-error`;
  const described =
    [question.help === '' ? null : helpId, problem === undefined ? null : errorId]
      .filter((id) => id !== null)
      .join(' ') || undefined;
  const label = (
    <>
      {question.label}
      {question.required && (
        <span className="font-normal"> ({t('portal.questionnaire.required')})</span>
      )}
    </>
  );
  const notes = (
    <>
      {question.help !== '' && (
        <span id={helpId} className="block text-sm font-normal text-ink">
          {question.help}
        </span>
      )}
      {problem !== undefined && (
        <span id={errorId} className="block text-sm font-semibold text-ink">
          {t(
            problem === 'answer_required'
              ? 'portal.questionnaire.missing'
              : 'portal.questionnaire.invalid',
          )}
        </span>
      )}
    </>
  );
  const invalid = problem === undefined ? undefined : true;

  if (question.kind === 'choice' || question.kind === 'choices' || question.kind === 'yes-no') {
    const options =
      question.kind === 'yes-no'
        ? [
            { value: 'yes', label: t('portal.questionnaire.yes') },
            { value: 'no', label: t('portal.questionnaire.no') },
          ]
        : question.options.map((option) => ({ value: option, label: option }));
    return (
      <fieldset className="grid gap-2" aria-describedby={described} aria-invalid={invalid}>
        <legend className="text-base font-medium text-ink">{label}</legend>
        {notes}
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-3 text-base text-ink">
            <input
              type={question.kind === 'choices' ? 'checkbox' : 'radio'}
              name={name}
              value={option.value}
              defaultChecked={given.includes(option.value)}
              className="size-5"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <label className="block text-base font-medium text-ink">
      {label}
      {notes}
      {question.kind === 'long' ? (
        <textarea
          name={name}
          rows={4}
          maxLength={5000}
          defaultValue={given[0] ?? ''}
          aria-describedby={described}
          aria-invalid={invalid}
          aria-required={question.required || undefined}
          className={portalInput}
        />
      ) : (
        <input
          type={question.kind === 'date' ? 'date' : 'text'}
          name={name}
          maxLength={300}
          defaultValue={given[0] ?? ''}
          aria-describedby={described}
          aria-invalid={invalid}
          aria-required={question.required || undefined}
          className={portalInput}
        />
      )}
    </label>
  );
}
