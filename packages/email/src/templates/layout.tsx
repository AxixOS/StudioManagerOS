/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { product } from '@studio/config/product';
import type { CSSProperties, ReactNode } from 'react';
import { Body, Button, Container, Head, Hr, Html, Link, Preview, Text } from 'react-email';

const font =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const styles = {
  body: { margin: 0, padding: '32px 0', backgroundColor: '#f5f3ef', fontFamily: font },
  container: {
    maxWidth: '520px',
    margin: '0 auto',
    padding: '32px',
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e4dfd7',
  },
  heading: { margin: '0 0 16px', fontSize: '22px', lineHeight: '28px', color: '#1c1b1a' },
  text: { margin: '0 0 16px', fontSize: '16px', lineHeight: '24px', color: '#1c1b1a' },
  muted: { margin: '0 0 8px', fontSize: '14px', lineHeight: '20px', color: '#5f5b55' },
  button: {
    display: 'inline-block',
    padding: '12px 20px',
    backgroundColor: '#1c1b1a',
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: 600,
    textDecoration: 'none',
    borderRadius: '8px',
  },
  link: { color: '#1c1b1a', wordBreak: 'break-all' },
  rule: { margin: '24px 0', borderColor: '#e4dfd7' },
} satisfies Record<string, CSSProperties>;

/** The frame every platform email shares. */
export function Layout({
  locale,
  preview,
  children,
}: {
  locale: string;
  preview: string;
  children: ReactNode;
}) {
  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          {children}
          <Hr style={styles.rule} />
          <Text style={styles.muted}>{product.name}</Text>
        </Container>
      </Body>
    </Html>
  );
}

/** The one action of an email: a button, and the same address as text for clients that hide buttons. */
export function Action({ url, label, fallback }: { url: string; label: string; fallback: string }) {
  return (
    <>
      <Text style={styles.text}>
        <Button href={url} style={styles.button}>
          {label}
        </Button>
      </Text>
      <Text style={styles.muted}>{fallback}</Text>
      <Text style={styles.muted}>
        <Link href={url} style={styles.link}>
          {url}
        </Link>
      </Text>
    </>
  );
}
