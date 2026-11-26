/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Layout, styles } from './layout.tsx';

/**
 * A voucher's emails (ADR 0052), each with the voucher's PDF attached:
 *   - `buyer`: the voucher, to the person who bought it
 *   - `gift`: the voucher, to the person it is for, on the day the buyer chose
 *   - `gift-planned`: to the buyer, saying when the gift goes out; no PDF yet
 * The code is in the PDF and in the email, the same both times.
 */
export type VoucherMail = 'buyer' | 'gift' | 'gift-planned';

export interface VoucherProps {
  mail: VoucherMail;
  locale: EmailLocale;
  studioName: string;
  productName: string;
  /** Formatted already. */
  value: string;
  code: string;
  buyerName: string;
  recipientName: string | null;
  message: string | null;
  sendOn: Date | null;
}

const KEYS = {
  buyer: 'voucherBuyer',
  gift: 'voucherGift',
  'gift-planned': 'voucherPlanned',
} as const;

const valuesOf = (props: VoucherProps) => ({
  studio: props.studioName,
  product: props.productName,
  value: props.value,
  code: props.code,
  buyer: props.buyerName,
  recipient: props.recipientName ?? '',
  day:
    props.sendOn === null
      ? ''
      : new Intl.DateTimeFormat(props.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
          props.sendOn,
        ),
});

export function voucherSubject(props: VoucherProps): string {
  return translator(props.locale, KEYS[props.mail])('subject', valuesOf(props));
}

export function VoucherEmail(props: VoucherProps) {
  const t = translator(props.locale, KEYS[props.mail]);
  const values = valuesOf(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      {props.mail === 'gift' && props.message !== null && (
        <Text style={styles.text}>{props.message}</Text>
      )}
      {props.mail !== 'gift-planned' && (
        <Text style={styles.text}>
          {t('code', values)} <strong>{props.code}</strong>
        </Text>
      )}
      <Text style={styles.muted}>{t('closing', values)}</Text>
    </Layout>
  );
}
