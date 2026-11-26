/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Layout, styles } from './layout.tsx';

/**
 * An executed contract (ADR 0058), sent to its client once both parties
 * signed, under the send a person approved: the signed contract is attached
 * as its PDF, with its audit trail, and the email names the SHA-256 of what
 * was signed. The words of the contract stay in the PDF.
 */
export interface ContractExecutedProps {
  locale: EmailLocale;
  studioName: string;
  clientName: string;
  title: string;
  contentHash: string;
}

const valuesOf = (props: ContractExecutedProps) => ({
  studio: props.studioName,
  client: props.clientName,
  title: props.title,
  hash: props.contentHash,
});

export function contractExecutedSubject(props: ContractExecutedProps): string {
  return translator(props.locale, 'contractExecuted')('subject', valuesOf(props));
}

export function ContractExecutedEmail(props: ContractExecutedProps) {
  const t = translator(props.locale, 'contractExecuted');
  const values = valuesOf(props);
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Text style={styles.muted}>{t('hash', values)}</Text>
    </Layout>
  );
}
