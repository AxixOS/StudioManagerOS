/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { product } from '@studio/config/product';
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

export interface MagicLinkProps {
  locale: EmailLocale;
  /** The single-use sign-in address. */
  url: string;
  expiresInMinutes: number;
}

export function magicLinkSubject({ locale }: Pick<MagicLinkProps, 'locale'>): string {
  return translator(locale, 'magicLink')('subject', { product: product.name });
}

export function MagicLinkEmail({ locale, url, expiresInMinutes }: MagicLinkProps) {
  const t = translator(locale, 'magicLink');
  const values = { product: product.name, minutes: expiresInMinutes };
  return (
    <Layout locale={locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      <Action url={url} label={t('button')} fallback={t('fallback')} />
      <Text style={styles.muted}>{t('ignore')}</Text>
    </Layout>
  );
}
