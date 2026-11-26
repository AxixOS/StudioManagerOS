import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { waitForEmail } from './support/mailbox.ts';
import { callFor, connectPublicClient } from './support/mcp.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Phase 15's second line (ADR 0057): a customer's AI assistant, on a studio's
 * public MCP server, finds the sessions with their prices and a free time, and
 * asks for it. The request lands in the CRM as an enquiry the studio books or
 * not, and the assistant is never handed anybody's details, or an id.
 */
test.describe('mcp public', () => {
  test.describe.configure({ timeout: 180_000 });

  test('an assistant finds a session, its price and a free time, and its request waits in the CRM', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true, vouchers: true });
    const customer = `nina.berger.${studio.slug}@example.org`;

    // No sign-in: the assistant connects to the studio's own site.
    const mcp = await connectPublicClient(siteUrl(site.host, '/mcp'));
    const { tools } = await mcp.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'ask_for_time',
      'free_times',
      'list_sessions',
      'list_vouchers',
      'voucher_link',
    ]);

    // The sessions with their prices, as the booking page shows them.
    const sessions = await callFor(mcp, 'list_sessions');
    expect(sessions.status).toBe('done');
    const types = (
      sessions.body as {
        types: { key: string; name: string; price: { amountMinor: number } | null }[];
      }
    ).types;
    const portrait = types.find((type) => type.name === site.book.type);
    expect(portrait?.price?.amountMinor).toBeGreaterThan(0);

    // A free day, then a free time on it.
    const days = await callFor(mcp, 'free_times', { session: portrait?.key });
    const day = (days.body as { days: { day: string; free: number }[] }).days[0]?.day;
    expect(day).toBeDefined();
    const times = await callFor(mcp, 'free_times', { session: portrait?.key, day });
    const start = (times.body as { times: { start: string; local: string }[] }).times[0];
    expect(start).toBeDefined();

    // It asks for that time, and is told only that it was asked.
    const asked = await callFor(mcp, 'ask_for_time', {
      session: portrait?.key,
      start: start?.start,
      name: 'Nina Berger',
      email: customer,
      message: 'A portrait for my new website, please.',
    });
    expect(asked.status).toBe('done');
    expect(asked.body).toEqual({ asked: true });

    // Nothing it was given names a person or an id: not the owner, not another customer.
    const vouchers = await callFor(mcp, 'list_vouchers');
    for (const answer of [sessions, days, times, asked, vouchers]) {
      expect(answer.text).not.toContain(email);
      expect(answer.text).not.toMatch(UUID);
    }
    await mcp.close();

    // In the CRM it is an enquiry asked by an AI assistant, waiting to be booked.
    await page.goto(`/studio/${studio.slug}/leads`);
    await page.getByRole('link', { name: 'Nina Berger' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nina Berger');
    await expect(page.getByText('Asked by an AI assistant')).toBeVisible();
    await expect(page.getByText('Time asked for', { exact: true })).toBeVisible();
    await shot(page, testInfo, 'mcp-public-01-enquiry');
    expect(await violationsOn(page)).toEqual([]);

    // The studio books it; the time is checked again, and the customer is told.
    await page.getByRole('button', { name: 'Book the time asked for' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Nina Berger');
    await expect(confirm).toContainText(site.book.type);
    await shot(page, testInfo, 'mcp-public-02-book');
    await confirm.getByRole('button', { name: 'Book it' }).click();
    await expect(page.getByText('Booked. The confirmation is on its way.')).toBeVisible();
    // The first free time may be too close to change, and then the email offers no link to change it.
    await waitForEmail(page.request, customer, `Booked: ${site.book.type}`, 20_000, false);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Book the time asked for' })).toHaveCount(0);
    await shot(page, testInfo, 'mcp-public-03-booked');

    // The studio can switch its site off for assistants; it is a proposal like the look.
    await page.goto(`/studio/${studio.slug}/setup/website`);
    await expect(page.getByText('Assistants are answered.')).toBeVisible();
    await page.getByRole('button', { name: 'Stop answering assistants' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Change it' }).click();
    await expect(page.getByText('Assistants are not answered.')).toBeVisible();
    await shot(page, testInfo, 'mcp-public-04-switched-off');
    const refused = await connectPublicClient(siteUrl(site.host, '/mcp')).then(
      () => 'connected',
      () => 'refused',
    );
    expect(refused).toBe('refused');
  });
});
