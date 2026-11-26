/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Link, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Layout, styles } from './layout.tsx';

/**
 * An email the studio wrote (ADR 0059): a template's paragraphs, filled in,
 * in the studio's own words. A marketing email ends with why it came and a
 * one-click way to stop it; a service email does not need one.
 */
export interface StudioMessageProps {
  locale: EmailLocale;
  studioName: string;
  subject: string;
  paragraphs: readonly string[];
  /** The one-click unsubscribe page of a marketing email; `null` for a service email. */
  unsubscribeUrl: string | null;
}

export function StudioMessageEmail(props: StudioMessageProps) {
  const t = translator(props.locale, 'studioMessage');
  return (
    <Layout locale={props.locale} preview={props.paragraphs[0] ?? props.subject}>
      {props.paragraphs.map((paragraph, index) => (
        <Text key={index} style={{ ...styles.text, whiteSpace: 'pre-line' }}>
          {paragraph}
        </Text>
      ))}
      {props.unsubscribeUrl !== null && (
        <Text style={styles.muted}>
          {t('why', { studio: props.studioName })}{' '}
          <Link href={props.unsubscribeUrl}>{t('unsubscribe')}</Link>
        </Text>
      )}
    </Layout>
  );
}
