import { product } from '@studio/config/product';
import { expect, test, type Page } from '@playwright/test';
import { address, requestSignInLink, signUpWithStudio } from './support/flows.ts';
import { countAfterWaiting, emailsTo, waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';

/** Fills the invitation form and stops at the preview. Nothing has been sent at that point. */
async function proposeInvitation(page: Page, email: string): Promise<void> {
  await page.getByRole('button', { name: 'Invite a colleague' }).click();
  const form = page.getByRole('dialog', { name: 'Invite a colleague' });
  await form.getByLabel('Email address').fill(email);
  await form.getByLabel('Role').selectOption('staff');
  await form.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Send this invitation?' })).toBeVisible();
}

test.describe('proposals', () => {
  test('inviting a colleague sends nothing until a person approves the preview', async ({
    page,
    browser,
  }, testInfo) => {
    const { studio, tag } = await signUpWithStudio(page, testInfo);
    const colleague = address('colleague', tag);
    await page.goto(`/studio/${studio.slug}/setup/team`);
    await expect(page.getByText('No open invitations.')).toBeVisible();

    await page.getByRole('button', { name: 'Invite a colleague' }).click();
    const form = page.getByRole('dialog', { name: 'Invite a colleague' });
    await form.getByLabel('Email address').fill(colleague);
    await shot(page, testInfo, 'proposals-01-invitation-form');
    await form.getByRole('button', { name: 'Continue' }).click();

    // The preview is the stored proposal: exactly what will go out, and to whom.
    const preview = page.getByRole('alertdialog', { name: 'Send this invitation?' });
    await expect(preview).toBeVisible();
    await expect(preview.getByText(colleague)).toBeVisible();
    await expect(preview.getByText('Team member')).toBeVisible();
    await expect(preview.getByText(studio.name)).toBeVisible();
    await expect(preview.getByText('7 days')).toBeVisible();
    await shot(page, testInfo, 'proposals-02-preview-before-sending');

    // Nothing has been sent: the mailbox stays empty while the preview waits.
    expect(await countAfterWaiting(page.request, colleague)).toBe(0);

    await preview.getByRole('button', { name: 'Approve & send' }).click();
    await expect(page.getByText(`Invitation sent to ${colleague}.`)).toBeVisible();
    const invitations = page.getByRole('region', { name: 'Open invitations' });
    await expect(invitations.getByText(colleague)).toBeVisible();

    // Now, and only now, the invitation arrives.
    const invitation = await waitForEmail(
      page.request,
      colleague,
      `You're invited to ${studio.name} on ${product.name}`,
    );
    expect(invitation.text).toContain('Olive Owner invited you');
    expect(invitation.link).toContain('/join/');
    // The job records the send a moment after the email leaves, so look again until it shows.
    await expect(async () => {
      await page.reload();
      await expect(invitations.getByText('Sent', { exact: true })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await shot(page, testInfo, 'proposals-03-invitation-sent');

    const mailbox = await browser.newContext();
    try {
      const view = await mailbox.newPage();
      await view.goto(invitation.viewUrl);
      await expect(view.getByText(invitation.subject).first()).toBeVisible();
      await shot(view, testInfo, 'proposals-04-invitation-in-the-mailbox');
    } finally {
      await mailbox.close();
    }

    // The colleague, in their own browser, follows the invitation.
    const theirs = await browser.newContext();
    try {
      const guest = await theirs.newPage();
      await guest.goto(invitation.link);
      // The link carries no secret. They prove the address by signing in with it.
      await expect(guest).toHaveURL(/\/sign-in\?redirectTo=/);
      await requestSignInLink(guest, colleague);
      const signIn = await waitForEmail(guest.request, colleague, `Sign in to ${product.name}`);
      await guest.goto(signIn.link);

      await expect(
        guest.getByRole('heading', { level: 1, name: `Join ${studio.name}` }),
      ).toBeVisible();
      await guest.getByLabel('Your name').fill('Casey Colleague');
      await shot(guest, testInfo, 'proposals-05-colleague-accepts');
      await guest.getByRole('button', { name: 'Accept invitation' }).click();

      await expect(guest).toHaveURL(new RegExp(`/studio/${studio.slug}$`));
      await expect(guest.getByText('Team member').first()).toBeVisible();
      // A team member may see the team, and may not invite.
      await guest.goto(`/studio/${studio.slug}/setup/team`);
      await expect(guest.getByRole('region', { name: 'Members' })).toContainText(colleague);
      await expect(guest.getByRole('button', { name: 'Invite a colleague' })).toHaveCount(0);
      await shot(guest, testInfo, 'proposals-06-colleague-in-the-studio');
    } finally {
      await theirs.close();
    }
  });

  test('cancelling the preview sends nothing and leaves nothing behind', async ({
    page,
  }, testInfo) => {
    const { studio, tag } = await signUpWithStudio(page, testInfo);
    const colleague = address('cancelled', tag);
    await page.goto(`/studio/${studio.slug}/setup/team`);

    await proposeInvitation(page, colleague);
    await page
      .getByRole('alertdialog', { name: 'Send this invitation?' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(page.getByText('Nothing was sent.')).toBeVisible();

    await page.reload();
    await expect(page.getByText('No open invitations.')).toBeVisible();
    expect(await countAfterWaiting(page.request, colleague)).toBe(0);
  });

  test('withdrawing an invitation offers an Undo instead of asking first', async ({
    page,
  }, testInfo) => {
    const { studio, tag } = await signUpWithStudio(page, testInfo);
    const colleague = address('withdrawn', tag);
    await page.goto(`/studio/${studio.slug}/setup/team`);

    await proposeInvitation(page, colleague);
    await page.getByRole('button', { name: 'Approve & send' }).click();
    const invitations = page.getByRole('region', { name: 'Open invitations' });
    await expect(invitations.getByText(colleague)).toBeVisible();

    await page.getByRole('button', { name: `Withdraw the invitation for ${colleague}` }).click();
    await expect(page.getByText(`Invitation for ${colleague} withdrawn.`)).toBeVisible();
    await expect(invitations.getByText(colleague)).toHaveCount(0);
    await shot(page, testInfo, 'proposals-07-withdrawn-with-undo');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText(`The invitation for ${colleague} is open again.`)).toBeVisible();
    await expect(invitations.getByText(colleague)).toBeVisible();
    // The Undo did not send a second email.
    await waitForEmail(page.request, colleague, 'invited');
    expect(await emailsTo(page.request, colleague)).toHaveLength(1);
  });

  test('an address that already has an invitation is refused before any preview', async ({
    page,
  }, testInfo) => {
    const { studio, tag, email } = await signUpWithStudio(page, testInfo);
    await page.goto(`/studio/${studio.slug}/setup/team`);

    await page.getByRole('button', { name: 'Invite a colleague' }).click();
    const form = page.getByRole('dialog', { name: 'Invite a colleague' });
    // The owner tries to invite themselves.
    await form.getByLabel('Email address').fill(email);
    await form.getByRole('button', { name: 'Continue' }).click();
    await expect(form.getByRole('alert')).toHaveText('This person already works with the studio.');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(tag).not.toBe('');
  });
});
