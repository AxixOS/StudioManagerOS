import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { card } from './support/assistant.ts';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, seedInvoicing } from './support/invoicing.ts';
import { countAfterWaiting, waitForEmail } from './support/mailbox.ts';
import { callFor, connectStudioClient } from './support/mcp.ts';
import { connectStripe, issueFromBooking } from './support/payments.ts';
import { SMOKE_BASE_URL } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * Phase 15's first line (ADR 0057): an MCP client signed in as a person of the
 * studio lists only the tools that person may use, reads the studio's
 * enquiries, and can only propose sending an invoice, which a person approves
 * in the app, on the page of what waits for approval.
 */
test.describe('mcp studio', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a signed-in MCP client reads the enquiries, and a send it asks for waits for a person', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const client = `eva.huber.${studio.slug}@example.org`;
    await connectStripe(page, studio.slug);
    const number = await issueFromBooking(page, studio.slug, seeded.sessionDay);

    // An enquiry that came by telephone, typed in by the owner.
    await page.goto(`/studio/${studio.slug}/leads`);
    await page.getByRole('button', { name: 'Type in an enquiry' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Paul Gruber');
    await dialog
      .getByLabel('Email', { exact: true })
      .fill(`paul.gruber.${studio.slug}@example.org`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paul Gruber');

    // The client registers itself, the owner lets it in, and it acts in this studio.
    const mcp = await connectStudioClient(page, `${SMOKE_BASE_URL}/mcp`, () =>
      shot(page, testInfo, 'mcp-studio-01-consent'),
    );
    await expect(page.getByText('Connected.')).toBeVisible();

    // Its tools are the commands open to it that the owner's role holds, and nothing else.
    const { tools } = await mcp.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('lead_list');
    expect(names).toContain('document_send');
    for (const never of ['member_invite', 'proposal_waiting', 'mcp_calls', 'stripe_connect']) {
      expect(names).not.toContain(never);
    }

    // It reads the enquiries.
    const leads = await callFor(mcp, 'lead_list', { view: 'new' });
    expect(leads.status).toBe('done');
    expect(JSON.stringify(leads.body)).toContain('Paul Gruber');

    // Asked to send the invoice, it can only propose it, and it is told where it waits.
    const list = await callFor(mcp, 'document_list', { kind: 'invoice' });
    const invoice = (
      list.body as { documents: { id: string; number: string | null }[] }
    ).documents.find((document) => document.number === number);
    expect(invoice).toBeDefined();
    const send = await callFor(mcp, 'document_send', { documentId: invoice?.id });
    expect(send.status).toBe('proposed');
    expect(send.text).toContain(`${SMOKE_BASE_URL}/studio/${studio.slug}/proposals`);
    expect(await countAfterWaiting(page.request, client)).toBe(0);
    await mcp.close();

    // In the app it waits for approval, with what would happen and where it was asked for.
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Waiting for approval' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Waiting for approval');
    const proposal = card(page, 'sending an invoice');
    await expect(proposal).toContainText(number);
    await expect(proposal).toContainText(client);
    await expect(proposal).toContainText('€180.00');
    await expect(page.getByText('By a connected AI client', { exact: false })).toBeVisible();
    // The owner sees the calls the client made, and what came of them.
    const calls = page.getByRole('table');
    await expect(calls.getByRole('row').filter({ hasText: 'document_send' })).toContainText(
      'Proposed',
    );
    await expect(calls.getByRole('row').filter({ hasText: 'lead_list' }).first()).toContainText(
      'Done',
    );
    await shot(page, testInfo, 'mcp-studio-02-waiting');
    expect(await violationsOn(page)).toEqual([]);

    // A person approves it, and only then does it go.
    await proposal.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Nothing is waiting.')).toBeVisible();
    const sent = await waitForEmail(
      page.request,
      client,
      `Invoice ${number} from ${FIXTURE.businessName}`,
    );
    expect(sent.text).toContain('€180.00 is still open');
    await shot(page, testInfo, 'mcp-studio-03-approved');
  });
});
