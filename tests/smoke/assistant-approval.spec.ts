import { expect, test } from '@playwright/test';
import { answered, ask, card, conversation } from './support/assistant.ts';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, seedInvoicing } from './support/invoicing.ts';
import { countAfterWaiting, waitForEmail } from './support/mailbox.ts';
import { connectStripe, issueFromBooking } from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * Phase 14's second line (ADR 0056): asked to send an invoice, the assistant
 * produces an approval card showing the recipient and the amount, and nothing
 * is sent until a person approves it.
 */
test.describe('assistant approval', () => {
  test.describe.configure({ timeout: 240_000 });

  test('asked to send an invoice, it shows a card, and nothing is sent until a person approves', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const client = `eva.huber.${studio.slug}@example.org`;
    await connectStripe(page, studio.slug);
    const number = await issueFromBooking(page, studio.slug, seeded.sessionDay);

    await ask(page, studio.slug, `Please send invoice ${number} to the client.`);
    await answered(page);
    const said = conversation(page);
    await expect(said.getByText('Looked at the invoices and quotes.')).toBeVisible();
    await expect(
      said.getByText(`I have prepared sending invoice ${number} to ${client}.`, { exact: false }),
    ).toBeVisible();

    // The card says what would happen: which invoice, to whom, how much is open.
    const proposal = card(page, 'sending an invoice');
    await expect(proposal).toContainText('Proposed: sending an invoice');
    await expect(proposal).toContainText(number);
    await expect(proposal).toContainText(client);
    await expect(proposal).toContainText('€180.00');
    await expect(proposal.getByRole('status')).toHaveText(
      'Waits for your approval. Nothing happens until then.',
    );
    await shot(page, testInfo, 'assistant-approval-01-card');

    // Nothing has gone to the client.
    expect(await countAfterWaiting(page.request, client)).toBe(0);

    // The person approves it on the card, and only then does it go.
    await proposal.getByRole('button', { name: 'Approve' }).click();
    await expect(proposal.getByRole('status')).toHaveText('Approved and done.');
    const sent = await waitForEmail(
      page.request,
      client,
      `Invoice ${number} from ${FIXTURE.businessName}`,
    );
    expect(sent.text).toContain('€180.00 is still open');
    await shot(page, testInfo, 'assistant-approval-02-approved');
  });
});
