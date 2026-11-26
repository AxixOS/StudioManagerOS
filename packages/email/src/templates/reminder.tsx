/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Layout, styles } from './layout.tsx';

/**
 * A reminder about an unpaid invoice (ADR 0008): what is still owed, never
 * the total; by when, or since when; and where to pay. Sent by a job under
 * the studio's standing approval. The pay link joins it in Phase 10.
 */
export interface ReminderProps {
  locale: EmailLocale;
  studioName: string;
  clientName: string;
  number: string;
  /** Formatted already, in the invoice's currency and language. */
  balance: string;
  dueDate: Date;
  overdue: boolean;
  payment: { accountHolder: string; iban: string; bic: string | null } | null;
}

const day = (props: ReminderProps): string =>
  new Intl.DateTimeFormat(props.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    props.dueDate,
  );

const valuesOf = (props: ReminderProps) => ({
  studio: props.studioName,
  client: props.clientName,
  number: props.number,
  balance: props.balance,
  due: day(props),
});

export function reminderSubject(props: ReminderProps): string {
  const t = translator(props.locale, 'invoiceReminder');
  return t(props.overdue ? 'subjectOverdue' : 'subject', valuesOf(props));
}

export function ReminderEmail(props: ReminderProps) {
  const t = translator(props.locale, 'invoiceReminder');
  const values = valuesOf(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t(props.overdue ? 'bodyOverdue' : 'body', values)}</Text>
      {props.payment !== null && (
        <Text style={styles.text}>
          {t('payTo', values)}
          <br />
          {props.payment.accountHolder}
          <br />
          IBAN {props.payment.iban}
          {props.payment.bic !== null && (
            <>
              <br />
              BIC {props.payment.bic}
            </>
          )}
          <br />
          {t('reference', values)}
        </Text>
      )}
      <Text style={styles.muted}>{t('paidAlready', values)}</Text>
    </Layout>
  );
}
