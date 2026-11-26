/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { product } from '@studio/config/product';
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

export interface InvitationProps {
  locale: EmailLocale;
  /** Where the invited person views and accepts the invitation. */
  url: string;
  studioName: string;
  /** Empty when the inviter has not set a name yet. */
  inviterName: string;
  role: 'owner' | 'staff' | 'assistant';
  /** The invited address: only someone signed in with it can accept. */
  email: string;
  expiresAt: Date;
  /** The studio's time zone, so "valid until" is a date the studio would recognise. */
  timeZone: string;
}

const valuesOf = (props: InvitationProps) => ({
  product: product.name,
  studio: props.studioName,
  inviter: props.inviterName,
  hasInviter: String(props.inviterName.trim() !== ''),
  role: props.role,
  email: props.email,
  date: new Intl.DateTimeFormat(props.locale, {
    dateStyle: 'long',
    timeZone: props.timeZone,
  }).format(props.expiresAt),
});

export function invitationSubject(props: InvitationProps): string {
  return translator(props.locale, 'invitation')('subject', valuesOf(props));
}

export function InvitationEmail(props: InvitationProps) {
  const t = translator(props.locale, 'invitation');
  const values = valuesOf(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Text style={styles.text}>{t('steps', values)}</Text>
      <Action url={props.url} label={t('button')} fallback={t('fallback')} />
      <Text style={styles.muted}>{t('expires', values)}</Text>
      <Text style={styles.muted}>{t('ignore', values)}</Text>
    </Layout>
  );
}
