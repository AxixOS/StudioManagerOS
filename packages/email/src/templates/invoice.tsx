/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

/**
 * An issued invoice, sent to its client once a person approved it (ADR 0051):
 * what it comes to, what is still owed, by when, and a link on the studio's
 * own site to read it and pay it by card. The words of the invoice stay on the
 * page the link opens; the email carries no copy of it.
 */
export interface InvoiceProps {
  locale: EmailLocale;
  studioName: string;
  clientName: string;
  number: string;
  /** Formatted already, in the invoice's currency and language. */
  total: string;
  balance: string;
  dueDate: Date | null;
  url: string;
}

/**
 * A receipt for a payment by card (ADR 0051), sent where the studio switched
 * receipts on: how much arrived, for which invoice, and what is still open.
 */
export interface ReceiptProps {
  locale: EmailLocale;
  studioName: string;
  clientName: string;
  number: string;
  amount: string;
  paidOn: Date;
  /** What is still open, formatted; `null` when nothing is. */
  balance: string | null;
}

const day = (locale: EmailLocale, date: Date): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date);

const invoiceValues = (props: InvoiceProps) => ({
  studio: props.studioName,
  client: props.clientName,
  number: props.number,
  total: props.total,
  balance: props.balance,
  due: props.dueDate === null ? '' : day(props.locale, props.dueDate),
});

export function invoiceSubject(props: InvoiceProps): string {
  return translator(props.locale, 'invoiceSent')('subject', invoiceValues(props));
}

export function InvoiceEmail(props: InvoiceProps) {
  const t = translator(props.locale, 'invoiceSent');
  const values = invoiceValues(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Text style={styles.text}>{t(props.dueDate === null ? 'open' : 'openUntil', values)}</Text>
      <Action url={props.url} label={t('button', values)} fallback={t('fallback', values)} />
    </Layout>
  );
}

const receiptValues = (props: ReceiptProps) => ({
  studio: props.studioName,
  client: props.clientName,
  number: props.number,
  amount: props.amount,
  day: day(props.locale, props.paidOn),
  balance: props.balance ?? '',
});

export function receiptSubject(props: ReceiptProps): string {
  return translator(props.locale, 'paymentReceipt')('subject', receiptValues(props));
}

export function ReceiptEmail(props: ReceiptProps) {
  const t = translator(props.locale, 'paymentReceipt');
  const values = receiptValues(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Text style={styles.muted}>
        {t(props.balance === null ? 'settled' : 'stillOpen', values)}
      </Text>
    </Layout>
  );
}
