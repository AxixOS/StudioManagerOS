/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

export interface LeadProps {
  locale: EmailLocale;
  /** Where the enquiry opens in the studio's admin. */
  url: string;
  studioName: string;
  /** Who wrote, as they wrote their name. */
  name: string;
  form: 'contact' | 'waiting-list' | 'booking' | 'manual' | 'assistant';
  /** The address of the page the form was on, if it came through the site. */
  pagePath: string | null;
  receivedAt: Date;
  /** The studio's time zone, so the time reads as the studio would write it. */
  timeZone: string;
}

const valuesOf = (props: LeadProps) => ({
  studio: props.studioName,
  name: props.name,
  // A select key is one word: the message cannot name `waiting-list`.
  form: props.form === 'waiting-list' ? 'waiting' : props.form,
  page: props.pagePath ?? '',
  hasPage: String(props.pagePath !== null),
  date: new Intl.DateTimeFormat(props.locale, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: props.timeZone,
  }).format(props.receivedAt),
});

export function leadSubject(props: LeadProps): string {
  return translator(props.locale, 'lead')('subject', valuesOf(props));
}

/**
 * Tells a studio's owners that an enquiry arrived (ADR 0045). It names who
 * wrote and through which form, and leads to the enquiry. The message itself
 * stays in the admin: an email is forwarded, printed and kept in places the
 * studio does not control.
 */
export function LeadEmail(props: LeadProps) {
  const t = translator(props.locale, 'lead');
  const values = valuesOf(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Action url={props.url} label={t('button')} fallback={t('fallback')} />
      <Text style={styles.muted}>{t('privacy', values)}</Text>
    </Layout>
  );
}
