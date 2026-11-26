/**
 * Printing HTML to an A4 PDF with Chromium (ADR 0010), the one way the
 * platform makes a PDF. On this machine and in CI it is the Chrome that is
 * installed (the smoke suite uses the same); a deployment brings its own
 * Chromium when there is a deployment (ADR 0050). One browser is kept for the
 * life of the process and a page is opened per document.
 */
import { chromium, type Browser } from 'playwright-core';

let browser: Promise<Browser> | undefined;

export async function printPdf(html: string): Promise<Buffer> {
  browser ??= chromium.launch({ channel: 'chrome', headless: true }).catch((error: unknown) => {
    browser = undefined;
    throw error;
  });
  const page = await (await browser).newPage();
  try {
    // Nothing is fetched: the HTML carries its stylesheet, and the document has no pictures.
    await page.route('**/*', (route) => route.abort());
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    await page.close();
  }
}

export async function closePrinter(): Promise<void> {
  const open = browser;
  browser = undefined;
  if (open !== undefined) await (await open).close();
}
