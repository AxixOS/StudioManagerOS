// Checks a running trial stack (ADR 0065), as a person would use it:
//
//   docker compose -f deploy/self-host/compose.trial.yaml up -d --build
//   node deploy/self-host/check.mjs
//
// It waits for the app, signs up with an invented address, reads the sign-in
// link from Mailpit, creates a studio, and opens the studio's public site.
// It needs the workspace installed (`pnpm install`): it borrows the smoke
// suite's browser. Exit code 0 when everything answered as it should.
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = 'http://app.localhost:8080';
const MAIL = 'http://localhost:8025';
const smoke = fileURLToPath(new URL('../../tests/smoke/package.json', import.meta.url));
const { chromium } = createRequire(smoke)('@playwright/test');

const step = (text) => console.log(`- ${text}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, test, seconds) {
  for (let left = seconds; left > 0; left -= 2) {
    if (await test().catch(() => false)) return;
    await sleep(2000);
  }
  throw new Error(`${what} did not happen within ${String(seconds)} seconds.`);
}

await until('The app answering', async () => (await fetch(`${APP}/healthz`)).ok, 600);
step('the app answers');

const tag = Math.random().toString(36).slice(2, 8);
const email = `owner-${tag}@trial.example`;
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
try {
  const page = await browser.newPage({ locale: 'en-GB' });
  const since = Date.now();
  await page.goto(`${APP}/sign-in`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  let link;
  await until(
    'The sign-in email arriving in Mailpit',
    async () => {
      const found = await (
        await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
      ).json();
      const mail = found.messages.find((m) => new Date(m.Created).getTime() >= since - 5000);
      if (mail === undefined) return false;
      const body = await (await fetch(`${MAIL}/api/v1/message/${mail.ID}`)).json();
      link = /https?:\/\/\S+/.exec(body.Text)?.[0];
      return link !== undefined;
    },
    120,
  );
  step('the sign-in email arrived');
  await page.goto(link);
  await page.getByRole('heading', { name: 'Create your studio' }).waitFor();
  await page.getByLabel('Your name').fill('Trial Owner');
  await page.getByLabel('Studio name').fill(`Trial ${tag}`);
  await page.getByLabel('Time zone').selectOption('Europe/London');
  await page.getByLabel('Currency').selectOption('GBP');
  const slug = await page.getByLabel('Studio address').inputValue();
  await page.getByRole('button', { name: 'Create studio' }).click();
  await page.waitForURL(new RegExp(`/studio/${slug}$`));
  step('a studio was created');
  const site = await fetch(`http://${slug}.localhost:8080/`);
  const html = await site.text();
  if (!html.includes(`Trial ${tag}`))
    throw new Error(`The site answered ${String(site.status)} without the studio's name.`);
  step(`its site answers on http://${slug}.localhost:8080/`);
  console.log('The trial stack works.');
} catch (error) {
  // What the page showed when it stopped, for the person reading the error.
  const pages = browser.contexts().flatMap((context) => context.pages());
  const shot = join(tmpdir(), 'studiomanageros-check.png');
  await pages[0]?.screenshot({ path: shot }).catch(() => undefined);
  console.error(`The page as it was: ${shot}`);
  throw error;
} finally {
  await browser.close();
}
