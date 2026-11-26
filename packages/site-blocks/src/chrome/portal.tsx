import type { ReactNode } from 'react';
import { CONTAINER } from '../parts/section.tsx';
import type { SiteTranslate } from '../translator.ts';

/**
 * The client portal on a studio's site (ADR 0053): asking for a link, the
 * page a link leads to, and the front page of a signed-in viewer. Plain links
 * and forms, no script, in the studio's own frame. Every value is formatted
 * already; nothing here signs, reads or decides anything.
 */

export const portalButton =
  'inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong editorial:rounded-none';
export const portalQuiet =
  'inline-flex min-h-12 items-center justify-center rounded-site border border-line px-5 py-3 text-base font-medium text-ink hover:border-brand editorial:rounded-none';
export const portalInput =
  'mt-2 block w-full rounded-site border border-line bg-ground px-4 py-3 text-base text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand editorial:rounded-none';
export const portalStatus = 'rounded-site bg-card p-5 text-lg text-ink';

/** How a contract or a questionnaire stands, as the front page says it (ADR 0058). */
const CONTRACT_PAPER_STATES = {
  'to-sign': 'portal.home.contractStates.to-sign',
  signed: 'portal.home.contractStates.signed',
  executed: 'portal.home.contractStates.executed',
  declined: 'portal.home.contractStates.declined',
  closed: 'portal.home.contractStates.closed',
} as const;
const QUESTIONNAIRE_PAPER_STATES = {
  'to-answer': 'portal.home.questionnaireStates.to-answer',
  answered: 'portal.home.questionnaireStates.answered',
  closed: 'portal.home.questionnaireStates.closed',
} as const;

export function PortalPage({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className={`${CONTAINER} grid max-w-5xl gap-8 py-12 sm:py-16`}>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{heading}</h1>
      {children}
    </div>
  );
}

/** Asking for a link by email. The answer is the same for every address. */
export function PortalSignIn({
  studioName,
  action,
  sent,
  invalid,
  email,
  t,
}: {
  studioName: string;
  action: string;
  sent: boolean;
  invalid: boolean;
  email: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={t('portal.signIn.title')}>
      <p className="max-w-2xl text-lg text-ink">
        {t('portal.signIn.intro', { studio: studioName })}
      </p>
      {sent ? (
        <p role="status" className={portalStatus}>
          {t('portal.signIn.sent', { studio: studioName })}
        </p>
      ) : null}
      <form method="post" action={action} className="grid max-w-xl gap-4" noValidate>
        <input type="hidden" name="do" value="ask" />
        <label className="block text-base font-medium text-heading">
          {t('portal.signIn.email')}
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            defaultValue={email}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? 'portal-email-problem' : undefined}
            className={portalInput}
          />
        </label>
        {invalid ? (
          <p id="portal-email-problem" className="text-base font-medium text-ink">
            {t('portal.signIn.invalid')}
          </p>
        ) : null}
        <div>
          <button type="submit" className={portalButton}>
            {t('portal.signIn.send')}
          </button>
        </div>
      </form>
    </PortalPage>
  );
}

/** The page a link leads to. Fetching it opens nothing: its button does. */
export function PortalLinkPage({
  studioName,
  state,
  action,
  askPath,
  t,
}: {
  studioName: string;
  state: 'open' | 'used' | 'expired' | 'none';
  action: string;
  askPath: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={t('portal.link.title', { studio: studioName })}>
      {state === 'open' ? (
        <form method="post" action={action}>
          <input type="hidden" name="do" value="sign-in" />
          <button type="submit" className={portalButton}>
            {t('portal.link.button')}
          </button>
        </form>
      ) : (
        <>
          <p role="status" className={portalStatus}>
            {state === 'used'
              ? t('portal.link.used')
              : state === 'expired'
                ? t('portal.link.expired')
                : t('portal.link.none')}
          </p>
          <p className="text-base text-ink">
            <a href={askPath} className="underline">
              {t('portal.link.ask')}
            </a>
          </p>
        </>
      )}
    </PortalPage>
  );
}

/** What each kind of document is called, written out so every word is found where it is used. */
const KIND = {
  invoice: 'portal.home.kinds.invoice',
  quote: 'portal.home.kinds.quote',
  credit_note: 'portal.home.kinds.credit_note',
} as const;

export interface PortalHomeView {
  email: string;
  galleries: { href: string; title: string; open: boolean; until: string | null; photos: number }[];
  documents: {
    kind: 'invoice' | 'quote' | 'credit_note';
    number: string;
    date: string;
    amount: string;
    open: string | null;
  }[];
  bookings: { title: string; when: string; cancelled: boolean }[];
  prints: { href: string; what: string; total: string; state: string }[];
  /** Contracts and questionnaires (ADR 0058), each with how it stands. */
  papers: PortalPaper[];
}

export type PortalPaper = (
  | { kind: 'contract'; state: keyof typeof CONTRACT_PAPER_STATES }
  | { kind: 'questionnaire'; state: keyof typeof QUESTIONNAIRE_PAPER_STATES }
) & {
  href: string;
  title: string;
  /** The last day it is open, written for the reader. */
  day: string;
};

/** The front page of a signed-in viewer: their galleries, documents and bookings. */
export function PortalHome({
  studioName,
  view,
  action,
  t,
}: {
  studioName: string;
  view: PortalHomeView;
  action: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={studioName}>
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-base text-ink">{t('portal.home.signedInAs', { email: view.email })}</p>
        <form method="post" action={action}>
          <input type="hidden" name="do" value="sign-out" />
          <button type="submit" className={portalQuiet}>
            {t('portal.home.signOut')}
          </button>
        </form>
      </div>

      <section aria-labelledby="portal-galleries" className="grid gap-4">
        <h2 id="portal-galleries" className="text-2xl font-semibold">
          {t('portal.home.galleries')}
        </h2>
        {view.galleries.length === 0 ? (
          <p className="text-base text-ink">{t('portal.home.noGalleries')}</p>
        ) : (
          <ul className="grid gap-3">
            {view.galleries.map((gallery) => (
              <li
                key={gallery.href}
                className="rounded-site border border-line p-5 editorial:rounded-none"
              >
                <a href={gallery.href} className="text-xl font-semibold underline">
                  {gallery.title}
                </a>
                <p className="mt-1 text-base text-ink">
                  {t('portal.home.photos', { count: gallery.photos })}
                  {' · '}
                  {gallery.open
                    ? gallery.until === null
                      ? t('portal.home.open')
                      : t('portal.home.openUntil', { day: gallery.until })
                    : t('portal.home.closed')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="portal-documents" className="grid gap-4">
        <h2 id="portal-documents" className="text-2xl font-semibold">
          {t('portal.home.documents')}
        </h2>
        {view.documents.length === 0 ? (
          <p className="text-base text-ink">{t('portal.home.none')}</p>
        ) : (
          <ul className="grid gap-2">
            {view.documents.map((document) => (
              <li key={`${document.kind}-${document.number}`} className="text-base text-ink">
                {t(KIND[document.kind])} {document.number} · {document.date} · {document.amount}
                {document.open === null
                  ? null
                  : ` · ${t('portal.home.toPay', { amount: document.open })}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      {view.prints.length === 0 ? null : (
        <section aria-labelledby="portal-prints" className="grid gap-4">
          <h2 id="portal-prints" className="text-2xl font-semibold">
            {t('portal.home.prints')}
          </h2>
          <ul className="grid gap-2">
            {view.prints.map((print) => (
              <li key={print.href} className="text-base text-ink">
                <a href={print.href} className="underline">
                  {print.what}
                </a>
                {' · '}
                {print.total}
                {' · '}
                {print.state}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(['contract', 'questionnaire'] as const).map((kind) => {
        const papers = view.papers.filter((paper) => paper.kind === kind);
        if (papers.length === 0) return null;
        return (
          <section key={kind} aria-labelledby={`portal-${kind}s`} className="grid gap-4">
            <h2 id={`portal-${kind}s`} className="text-2xl font-semibold">
              {kind === 'contract' ? t('portal.home.contracts') : t('portal.home.questionnaires')}
            </h2>
            <ul className="grid gap-2">
              {papers.map((paper) => (
                <li key={paper.href} className="text-base text-ink">
                  <a href={paper.href} className="underline">
                    {paper.title}
                  </a>
                  {' · '}
                  {t(
                    paper.kind === 'contract'
                      ? CONTRACT_PAPER_STATES[paper.state]
                      : QUESTIONNAIRE_PAPER_STATES[paper.state],
                    { day: paper.day },
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section aria-labelledby="portal-bookings" className="grid gap-4">
        <h2 id="portal-bookings" className="text-2xl font-semibold">
          {t('portal.home.bookings')}
        </h2>
        {view.bookings.length === 0 ? (
          <p className="text-base text-ink">{t('portal.home.none')}</p>
        ) : (
          <ul className="grid gap-2">
            {view.bookings.map((booking) => (
              <li key={`${booking.when}-${booking.title}`} className="text-base text-ink">
                {booking.title} · {booking.when}
                {booking.cancelled ? ` · ${t('portal.home.cancelled')}` : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </PortalPage>
  );
}
