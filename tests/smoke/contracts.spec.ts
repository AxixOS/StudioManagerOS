import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { extractText, getDocumentProxy } from 'unpdf';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { seedClient, signInFromEmail } from './support/galleries.ts';
import { attachmentsOf, countAfterWaiting, waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/** What the studio types into the fields the app cannot fill: this studio has no legal profile. */
const TYPED: Record<string, string> = {
  'field:studio-address': 'Neubaugasse 1',
  'field:city-name': '1070 Wien',
  'field:state-country': 'Austria',
  'field:client-phone': '+43 660 0000000',
  'field:session-date': '2 December 2026',
  'field:session-type': 'Portrait',
  'field:session-location': 'the studio',
  'field:total-fee': '€480.00',
  'field:retainer-amount': '€100.00',
  'field:balance-amount': '€380.00',
  'field:final-due-date': '1 December 2026',
};

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Draws a signature on the pad with the mouse, as a person would with a finger. */
async function drawSignature(page: Page): Promise<void> {
  const pad = page.locator('canvas');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (box === null) throw new Error('The drawing pad is not shown.');
  await page.mouse.move(box.x + 20, box.y + box.height * 0.6);
  await page.mouse.down();
  for (let i = 0; i <= 24; i += 1) {
    await page.mouse.move(
      box.x + 20 + (i * (box.width - 40)) / 24,
      box.y + box.height * (0.5 + 0.3 * Math.sin(i / 3)),
    );
  }
  await page.mouse.up();
}

/**
 * Phase 16's acceptance test (ADR 0058): a contract sent to a client is signed
 * in the portal, countersigned by the studio, and stored as a PDF whose hash
 * and audit trail match.
 */
test.describe('contracts', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a contract is sent, signed in the portal, countersigned, and kept as a PDF whose hash and trail match', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug);
    const client = `eva.huber.${studio.slug}@example.org`;
    await seedClient(email, studio.slug, { firstName: 'Eva', lastName: 'Huber', email: client });

    // The starters, marked as wording nobody has checked yet.
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Contracts' }).click();
    await page.getByRole('link', { name: 'Templates' }).click();
    await page.getByRole('button', { name: 'Add the starter templates' }).click();
    await expect(page.getByRole('link', { name: 'Photography contract' }).first()).toBeVisible();
    await expect(page.getByRole('note')).toContainText('has not been checked by a lawyer');
    await shot(page, testInfo, 'contracts-01-templates');

    // A contract for Eva, from the English photography contract.
    await page.getByRole('link', { name: 'Contracts' }).first().click();
    await page.getByLabel('Client').selectOption({ label: `Eva Huber (${client})` });
    await page.getByLabel('Template').selectOption({ label: 'Photography contract' });
    await page.getByRole('button', { name: 'Start a contract' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Photography contract');
    // Nothing fills the fee or the studio's address yet: it cannot be sent as it is.
    await expect(page.getByText('Total fee has no value yet ([Total Fee]).')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send to sign' })).toBeDisabled();

    for (const [name, value] of Object.entries(TYPED)) {
      await page.locator(`input[name="${name}"]`).fill(value);
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Before it can be sent' })).toHaveCount(0);
    const preview = page.getByRole('figure');
    await expect(preview).toContainText('The fee for the session is €480.00.');
    await expect(preview).toContainText('Eva Huber');
    await shot(page, testInfo, 'contracts-02-draft');
    expect(await violationsOn(page)).toEqual([]);

    // Sending is a proposal: nothing goes out until the owner approves it.
    await page.getByRole('button', { name: 'Send to sign' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText(client);
    await expect(confirm).toContainText('Photography contract');
    await shot(page, testInfo, 'contracts-03-send');
    expect(await countAfterWaiting(page.request, client)).toBe(0);
    await confirm.getByRole('button', { name: 'Send it' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Waiting for the client' }),
    ).toBeVisible();

    // Eva signs in the portal: the box first, then a drawn signature.
    const portal = await signInFromEmail(browser, page.request, client, 'contract to sign');
    await expect(portal.getByRole('heading', { level: 1 })).toHaveText('Photography contract');
    await expect(portal.getByText('The fee for the session is €480.00.')).toBeVisible();
    const consent = portal.getByLabel('I have read this contract and sign it electronically.');
    await drawSignature(portal);
    await portal.getByRole('button', { name: 'Sign the contract' }).click();
    await expect(
      portal.getByRole('alert').filter({ hasText: 'Please tick the box' }),
    ).toBeVisible();
    await shot(portal, testInfo, 'contracts-04-portal');
    expect(await violationsOn(portal)).toEqual([]);
    await drawSignature(portal);
    await consent.check();
    await portal.getByRole('button', { name: 'Sign the contract' }).click();
    await expect(portal.getByText('Signed. The studio signs next')).toBeVisible();
    await expect(portal.getByRole('button', { name: 'Sign the contract' })).toHaveCount(0);
    await shot(portal, testInfo, 'contracts-05-signed');

    // The owner countersigns, and the contract is executed.
    await page.reload();
    await expect(
      page.getByRole('status').filter({ hasText: 'Signed by the client' }),
    ).toBeVisible();
    await page.getByLabel('Your full name').fill('Mara Owner');
    await page.getByLabel('Signature', { exact: true }).fill('Mara Owner');
    await page.getByLabel('I have read this contract and sign it electronically.').check();
    await page.getByRole('button', { name: 'Countersign' }).click();
    await expect(page.getByText('Countersigned.')).toBeVisible();
    await expect
      .poll(
        async () => {
          await page.reload();
          return page.getByRole('link', { name: 'Download the signed PDF' }).count();
        },
        { timeout: 60_000, intervals: [1000] },
      )
      .toBe(1);
    const recorded = (await page.getByTestId('pdf-hash').innerText()).trim();
    const contractHash = (await page.locator('.doc-contract-hash').innerText()).trim();
    expect(recorded).toMatch(/^[0-9a-f]{64}$/);
    expect(contractHash).toMatch(/^[0-9a-f]{64}$/);
    await shot(page, testInfo, 'contracts-06-executed');

    // The PDF the studio keeps, the one Eva was sent, and the hash recorded are one and the same.
    const download = await page.request.get(
      `/studio/${studio.slug}/contracts/${page.url().split('/').at(-1) ?? ''}/pdf`,
    );
    expect(download.ok()).toBe(true);
    const kept = await download.body();
    expect(sha256(kept)).toBe(recorded);
    const mail = await waitForEmail(page.request, client, 'Your signed contract', 40_000, false);
    expect(mail.text).toContain(contractHash);
    const [attached] = await attachmentsOf(page.request, mail.id);
    expect(attached?.contentType).toBe('application/pdf');
    expect(sha256(attached?.body ?? Buffer.alloc(0))).toBe(recorded);

    // And its audit trail names both signatures and the hash of what both signed.
    const read = await extractText(await getDocumentProxy(new Uint8Array(kept)), {
      mergePages: true,
    });
    const text = read.text.replace(/\s+/g, ' ');
    for (const fact of [
      'Audit trail',
      'Eva Huber',
      'Mara Owner',
      'Drawn signature',
      'I have read this contract and sign it electronically.',
      'The fee for the session is €480.00.',
    ]) {
      expect(text, `pdf: ${fact}`).toContain(fact);
    }
    expect(text.replace(/\s/g, '')).toContain(contractHash);
  });
});
