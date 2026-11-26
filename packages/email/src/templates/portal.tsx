/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

export interface PortalLinkProps {
  locale: EmailLocale;
  /**
   * asked: the person asked for a sign-in link. gallery: the studio sent a
   * gallery. reminder: a gallery closes soon (ADRs 0053, 0054). contract: a
   * contract to sign; questionnaire: questions to answer, and their one
   * reminder (ADR 0058).
   */
  kind: PortalLinkKind;
  studioName: string;
  /** The single-use address of the link's page on the studio's site. */
  url: string;
  /** The gallery's, the contract's or the questionnaire's title, and its last open day. */
  title: string | null;
  lastDay: Date | null;
  /** How long the link works: minutes for one that was asked for, days for one the studio sent. */
  expiresIn: { minutes: number } | { days: number };
}

export type PortalLinkKind =
  'asked' | 'gallery' | 'reminder' | 'contract' | 'questionnaire' | 'questionnaire-reminder';

/** The kind as the words' keys spell it: `questionnaireReminderSubject`. */
const keyOf = (
  kind: PortalLinkKind,
): Exclude<PortalLinkKind, 'questionnaire-reminder'> | 'questionnaireReminder' =>
  kind === 'questionnaire-reminder' ? 'questionnaireReminder' : kind;

const valuesOf = (props: PortalLinkProps) => ({
  studio: props.studioName,
  gallery: props.title ?? '',
  title: props.title ?? '',
  day:
    props.lastDay === null
      ? ''
      : new Intl.DateTimeFormat(props.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
          props.lastDay,
        ),
  hasDay: String(props.lastDay !== null),
  minutes: 'minutes' in props.expiresIn ? props.expiresIn.minutes : 0,
  days: 'days' in props.expiresIn ? props.expiresIn.days : 0,
  unit: 'minutes' in props.expiresIn ? 'minutes' : 'days',
});

export function portalLinkSubject(props: PortalLinkProps): string {
  return translator(props.locale, 'portalLink')(`${keyOf(props.kind)}Subject`, valuesOf(props));
}

/**
 * A way into a studio's portal: asked for, or with a gallery the studio sent,
 * or a reminder that it closes. The link works once; its page has one button
 * that signs in, so a mail scanner that opens it signs nobody in.
 */
export function PortalLinkEmail(props: PortalLinkProps) {
  const t = translator(props.locale, 'portalLink');
  const values = valuesOf(props);
  const key = keyOf(props.kind);
  return (
    <Layout locale={props.locale} preview={t(`${key}Preview`, values)}>
      <Heading style={styles.heading}>{t(`${key}Heading`, values)}</Heading>
      <Text style={styles.text}>{t(`${key}Body`, values)}</Text>
      <Action url={props.url} label={t(`${key}Button`)} fallback={t('fallback')} />
      <Text style={styles.muted}>{t('once', values)}</Text>
      {props.kind === 'asked' ? <Text style={styles.muted}>{t('ignore')}</Text> : null}
    </Layout>
  );
}

export interface SelectionProps {
  locale: EmailLocale;
  /** Where the gallery opens in the studio's admin. */
  url: string;
  studioName: string;
  galleryTitle: string;
  viewerEmail: string;
  count: number;
}

export function selectionSubject(props: SelectionProps): string {
  return translator(props.locale, 'selection')('subject', {
    gallery: props.galleryTitle,
    count: props.count,
  });
}

/** Tells a studio's owners that a viewer sent their selection of a gallery (ADR 0054). */
export function SelectionEmail(props: SelectionProps) {
  const t = translator(props.locale, 'selection');
  const values = {
    studio: props.studioName,
    gallery: props.galleryTitle,
    who: props.viewerEmail,
    count: props.count,
  };
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Action url={props.url} label={t('button')} fallback={t('fallback')} />
    </Layout>
  );
}
