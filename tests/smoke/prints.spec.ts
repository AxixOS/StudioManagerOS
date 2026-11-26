import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { stickingOutOnAPhone } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import {
  makeGallery,
  seedClient,
  sendGallery,
  signInFromEmail,
  uploadInto,
  weddingPhotos,
} from './support/galleries.ts';
import { connectStripe, PAYING_CARD, payWith, resend, standInEvents } from './support/payments.ts';
import { SMOKE } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/** The stand-in for WHCC (ADR 0055): no test ever reaches the lab. */
const LAB = `http://whcc.localhost:${String(SMOKE.fixturesPort)}/api`;
const REFUSED_KEY = 'whcc-refused-key';

interface Placed {
  reference: string;
  quantity: number;
  state: string;
  imageSha256: string | null;
}

/** What the stand-in was asked to print for one order, read on its own page. */
async function placedAtLab(request: APIRequestContext, orderId: string): Promise<Placed[]> {
  const answer = await request.get(`${LAB}/_stand-in/placed`);
  const { placed } = (await answer.json()) as { placed: Placed[] };
  return placed.filter((each) => each.reference === orderId.replaceAll('-', ''));
}

/**
 * Phase 13's acceptance test: a client orders a print of a gallery photo,
 * pays with a Stripe test card, and the order is dispatched exactly once to
 * the lab (the stand-in for WHCC) with the correct image, then shows the
 * lab's status. A money path: it stays in the suite.
 */
test.describe('prints', () => {
  test.describe.configure({ timeout: 300_000 });

  test('a print of a gallery photograph is paid, placed once with its photograph, and shipped', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo, 'USD');
    await seedSite(email, studio.slug);
    await connectStripe(page, studio.slug);
    const june = `june.${studio.slug}@example.org`;
    await seedClient(email, studio.slug, { firstName: 'June', lastName: 'Example', email: june });

    // The studio connects its own WHCC account. A key the lab does not know is refused.
    await page.goto(`/studio/${studio.slug}/prints`);
    await expect(page.getByText('No WHCC account is connected yet.')).toBeVisible();
    await page.getByLabel('API key').fill(REFUSED_KEY);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByText('The key is kept; the account is being connected.')).toBeVisible();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText('WHCC did not accept this key.')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await page.getByLabel('API key').fill(`whcc-key-${studio.slug}`);
    await page.getByRole('button', { name: 'Connect with a new key' }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText(/^Connected\. The catalogue is read/)).toBeVisible({
        timeout: 1000,
      });
    }).toPass({ timeout: 30_000 });
    await shot(page, testInfo, 'prints-01-connected');

    // One print on sale at the studio's price, beside what the lab charges; shipping and tax.
    await page.getByLabel('Print and size').selectOption({ label: 'Lustre print 8×10' });
    await page.getByLabel('Name clients see').fill('Lustre print');
    await page.getByLabel('Price in USD').fill('39');
    await page.getByRole('button', { name: 'Sell this print' }).click();
    await expect(page.getByText('The print is on sale.')).toBeVisible();
    await page.getByLabel('Shipping per order, in USD').fill('8.50');
    await page.getByLabel('Sales tax on prints, in %').fill('7');
    await page.getByRole('button', { name: 'Save', exact: true }).last().click();
    await expect(page.getByText('The terms are saved.')).toBeVisible();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText('WHCC charges $18.50; double would be $37.00')).toBeVisible({
        timeout: 1000,
      });
    }).toPass({ timeout: 30_000 });
    await shot(page, testInfo, 'prints-02-on-sale');

    // A gallery for June, sent.
    await makeGallery(page, studio.slug, `June Example (${june})`, 'June, family portraits');
    const photos = await weddingPhotos(2);
    await uploadInto(page, photos);
    await sendGallery(page, [june]);

    // June opens the second photograph and orders two prints of it.
    const client = await signInFromEmail(browser, page.request, june, 'Your photographs from');
    await client.getByRole('link', { name: 'Photograph 2 of 2' }).click();
    await shot(client, testInfo, 'prints-03-photo');
    await client.getByRole('link', { name: 'Order a print' }).click();
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Order a print');
    await expect(
      client.getByText('Shipping is $8.50 per order. Sales tax of 7% is added at checkout.'),
    ).toBeVisible();
    await client
      .getByLabel('Print', { exact: true })
      .selectOption({ label: 'Lustre print 8×10 · $39.00' });
    await client.getByLabel('How many (1 to 20)').fill('2');
    await client.getByLabel('Name', { exact: true }).fill('June Example');
    await client.getByLabel('Street and number').fill('1200 Prairie Avenue');
    await client.getByLabel('City').fill('Springfield');
    await client.getByLabel('State (two letters, e.g. IL)').fill('Illinois');
    await client.getByLabel('ZIP code').fill('62701');
    await client.getByRole('button', { name: 'Continue to payment' }).click();

    // A state that is not two letters is asked for again; what was typed stays.
    await expect(client.getByLabel('State (two letters, e.g. IL)')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(client.getByLabel('Street and number')).toHaveValue('1200 Prairie Avenue');
    await expect(client.getByLabel('How many (1 to 20)')).toHaveValue('2');
    await shot(client, testInfo, 'prints-04-form');
    expect(await violationsOn(client)).toEqual([]);
    await client.getByLabel('State (two letters, e.g. IL)').fill('IL');
    await client.getByRole('button', { name: 'Continue to payment' }).click();

    // She pays $78.00 + $8.50 shipping + 7% tax on both ($6.06) with the test card.
    await expect(client.getByRole('heading', { name: `Pay ${studio.name}` })).toBeVisible({
      timeout: 30_000,
    });
    await expect(client.getByRole('button', { name: 'Pay $92.56' })).toBeVisible();
    const session = new URL(client.url()).pathname.split('/').at(-1) ?? '';
    await shot(client, testInfo, 'prints-05-pay');
    await payWith(client, PAYING_CARD);
    await expect(client).toHaveURL(/\/_portal\/prints\/[0-9a-f-]{36}\?paid=1$/, {
      timeout: 30_000,
    });
    const orderId = /\/_portal\/prints\/([0-9a-f-]{36})/.exec(client.url())?.[1] ?? '';
    await shot(client, testInfo, 'prints-06-paid');

    // The lab's status arrives by its signed events: accepted, then shipped with tracking.
    await expect(client.getByRole('status')).toHaveText('Shipped.', { timeout: 60_000 });
    await expect(client.getByRole('link', { name: /^Track the parcel: UPS 1Z/ })).toBeVisible();
    await expect(client.getByText('Total')).toBeVisible();
    await expect(client.getByText('$92.56')).toBeVisible();
    await shot(client, testInfo, 'prints-07-shipped');
    expect(await violationsOn(client)).toEqual([]);

    // Dispatched exactly once, with the photograph she chose, as uploaded.
    const placed = await placedAtLab(page.request, orderId);
    expect(placed).toHaveLength(1);
    expect(placed[0]?.quantity).toBe(2);
    const chosen = photos[1];
    if (chosen === undefined) throw new Error('Two photographs were drawn.');
    expect(placed[0]?.imageSha256).toBe(createHash('sha256').update(chosen.buffer).digest('hex'));

    // Stripe sends the paid event again: still one order at the lab.
    const ours = (await standInEvents(page)).find(
      (event) => event.type === 'checkout.session.completed' && event.objectId === session,
    );
    if (ours === undefined) throw new Error('The stand-in sent no paid event.');
    expect(await resend(page, ours.id)).toBe(true);
    await client.reload();
    await expect(client.getByRole('status')).toHaveText('Shipped.');
    expect(await placedAtLab(page.request, orderId)).toHaveLength(1);

    // The studio sees the order, where it is, and how to follow it.
    await page.goto(`/studio/${studio.slug}/prints`);
    const order = page.getByRole('listitem').filter({ hasText: '2 × Lustre print 8×10 · $92.56' });
    await expect(order).toContainText('June Example, Springfield IL · shipped');
    await expect(order.getByRole('link', { name: /^Track: UPS 1Z/ })).toBeVisible();
    await shot(page, testInfo, 'prints-08-orders');
    // On a phone the shop and its orders fit the screen.
    expect(await stickingOutOnAPhone(page)).toBe(0);
  });
});
