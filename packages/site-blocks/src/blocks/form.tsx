import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { SiteMessageKey, SiteMessages } from '../translator.ts';
import type { BlockContext, FormFields } from './context.ts';

type Problem = Exclude<keyof SiteMessages['form']['problems'], 'heading'>;

/** The codes a command answers a form with that the site has words for, each with its words. */
const PROBLEMS: Record<Problem, SiteMessageKey> = {
  name_missing: 'form.problems.name_missing',
  name_too_long: 'form.problems.name_too_long',
  email_invalid: 'form.problems.email_invalid',
  phone_too_long: 'form.problems.phone_too_long',
  company_too_long: 'form.problems.company_too_long',
  message_too_long: 'form.problems.message_too_long',
  date_invalid: 'form.problems.date_invalid',
};

const problemKey = (code: string): SiteMessageKey =>
  Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code as Problem] : 'form.problems.heading';

interface Props {
  block: BlockOf<'form'>;
  context: BlockContext;
}

/** The names a form's fields are posted under. The site's route reads exactly these. */
export const FORM_FIELDS = {
  block: 'form-block',
  stamp: 'form-stamp',
  /** The field nobody sees. A person leaves it empty; a script that fills every field does not. */
  hidden: 'website',
  name: 'name',
  email: 'email',
  phone: 'phone',
  company: 'company',
  preferredDate: 'preferred-date',
  message: 'message',
} as const;

const input =
  'mt-2 block w-full rounded-site border border-line bg-ground px-4 py-3 text-base text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand editorial:rounded-none';
const labelText = 'block text-base font-medium text-heading';

/**
 * A contact form or a place on the waiting list (ADR 0045). A plain form that
 * posts to the page it is on: no script, so it works on every phone and with
 * every assistive technology. The fixed words address nobody; what the form
 * is for and the thank-you are the studio's own.
 *
 * Drawn without a place to post (the editor's preview), it shows what a
 * visitor will see and sends nothing.
 */
export function Form({ block, context }: Props): ReactNode {
  const { t } = context;
  const forms = context.forms;
  const returned = forms?.returned?.block === block.id ? forms.returned : undefined;
  const value = (field: keyof FormFields): string => returned?.values[field] ?? '';
  const problem = (field: keyof FormFields): string | undefined => {
    const code = returned?.problems[field];
    if (code === undefined) return undefined;
    // A code the site has no words for is still a problem: the general line says so.
    return t(problemKey(code));
  };
  const id = (field: string): string => `${block.id}-${field}`;

  if (forms?.sent === block.id) {
    return (
      <Section id={block.id} type="form">
        <SectionHeading heading={block.heading} />
        <p
          role="status"
          className="mx-auto max-w-2xl rounded-site bg-card p-6 text-lg text-ink editorial:mx-0"
        >
          {block.thanks}
        </p>
      </Section>
    );
  }

  const field = (
    name: keyof FormFields,
    label: string,
    attributes: Record<string, string | boolean>,
    multiline = false,
  ): ReactNode => {
    const error = problem(name);
    const described = error === undefined ? undefined : id(`${name}-problem`);
    const shared = {
      id: id(name),
      name: FORM_FIELDS[name],
      defaultValue: value(name),
      className: input,
      'aria-invalid': error === undefined ? undefined : true,
      'aria-describedby': described,
      ...attributes,
    };
    return (
      <div>
        <label htmlFor={id(name)} className={labelText}>
          {label}
          {attributes.required !== true && (
            <span className="font-normal text-muted"> {t('form.optional')}</span>
          )}
        </label>
        {multiline ? <textarea rows={6} {...shared} /> : <input {...shared} />}
        {error !== undefined && (
          <p id={described} className="mt-2 text-base font-medium text-ink">
            {error}
          </p>
        )}
      </div>
    );
  };

  const asksPhone = block.asks !== 'nothing-more';
  const asksCompany = block.asks === 'phone-and-company';
  const waiting = block.form === 'waiting-list';
  return (
    <Section id={block.id} type="form">
      <SectionHeading heading={block.heading} intro={block.intro} />
      <form
        method="post"
        // The page's own address, back to this block when the answer comes.
        action={forms === undefined ? undefined : `${forms.action}#${block.id}`}
        className="mx-auto grid max-w-2xl gap-6 editorial:mx-0"
        noValidate={false}
      >
        {returned !== undefined && (
          <p
            role="alert"
            className="rounded-site border border-line bg-card p-4 text-base text-ink"
          >
            {t('form.problems.heading')}
          </p>
        )}
        <input type="hidden" name={FORM_FIELDS.block} value={block.id} />
        {forms !== undefined && (
          <input type="hidden" name={FORM_FIELDS.stamp} value={forms.stamp} />
        )}
        {Object.entries(forms?.campaign ?? {}).map(([tag, tagValue]) => (
          <input key={tag} type="hidden" name={`utm_${tag}`} value={tagValue} />
        ))}
        {/* Out of sight and out of reach: no person fills this in. */}
        <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label htmlFor={id('website')}>{t('form.hidden')}</label>
          <input
            id={id('website')}
            type="text"
            name={FORM_FIELDS.hidden}
            tabIndex={-1}
            autoComplete="off"
            defaultValue=""
          />
        </div>
        {field('name', t('form.name'), {
          type: 'text',
          autoComplete: 'name',
          required: true,
          maxLength: '200',
        })}
        {field('email', t('form.email'), {
          type: 'email',
          autoComplete: 'email',
          required: true,
          maxLength: '254',
        })}
        {asksPhone &&
          field('phone', t('form.phone'), { type: 'tel', autoComplete: 'tel', maxLength: '40' })}
        {asksCompany &&
          field('company', t('form.company'), {
            type: 'text',
            autoComplete: 'organization',
            maxLength: '200',
          })}
        {waiting && field('preferredDate', t('form.preferredDate'), { type: 'date' })}
        {field(
          'message',
          t(waiting ? 'form.note' : 'form.message'),
          { required: !waiting, maxLength: '5000' },
          true,
        )}
        <div>
          <button
            type="submit"
            disabled={forms === undefined}
            className="inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand editorial:rounded-none"
          >
            {t(waiting ? 'form.sendWaiting' : 'form.send')}
          </button>
        </div>
      </form>
    </Section>
  );
}
