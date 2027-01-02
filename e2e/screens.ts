import { randomUUID } from 'node:crypto';
import type { APIResponse, Page } from '@playwright/test';
import { z } from 'zod';
import { trialScreenTexts } from '../src/core/web/copy/trial-screen.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { createAccount, invitationLink } from './support/accounts.ts';
import type { Screens } from './support/open-screen.ts';
import { confirmLink, MAIL, secondDevice, signInAs } from './support/own-account.ts';

// The table of screens (spec screen-check): one entry per address of the app. An entry opens its screen with data in it
// and returns what proves that. e2e/screens.spec.ts runs checkScreen on each; `pnpm check:catalog` names a screen that
// has no entry. Import nothing but types from @playwright/test here.

/** A POST through the API as this signed-in page; fails when the API refuses it. */
async function post(page: Page, address: string, data: object = {}): Promise<APIResponse> {
  const answer = await page.request.post(address, { data, headers: { origin: new URL(page.url()).origin } });
  if (!answer.ok()) throw new Error(`${address} answered ${String(answer.status())}`);
  return answer;
}

const invite = (page: Page, name: string, email: string) =>
  post(page, '/api/accounts/invite', { name, email, role: 'user' });

export const screens = {
  '/login': async ({ page }) => {
    await page.goto(accountPaths.login);
    return page.getByRole('button', { name: copy.login.submit, exact: true });
  },
  // An open invitation, sent by an admin on a device of their own.
  '/uitnodiging': async ({ page, browser }) => {
    const admin = await secondDevice(browser, await createAccount('admin', { totp: true }));
    const email = `invited-${randomUUID()}@e2e.test`;
    await invite(admin, 'Ina Invited', email);
    await admin.context().close();
    await page.goto(await invitationLink(email));
    return page.getByRole('button', { name: copy.invitation.submit, exact: true });
  },
  '/': async ({ page }) => {
    await signInAs(page, 'user');
    await page.goto('/');
    return page.getByRole('heading', { level: 1, name: copy.home.title });
  },
  // With a second session in the list: only another session has a button (on a phone the row of headings does not count).
  '/account': async ({ page, browser }) => {
    const user = await signInAs(page, 'user');
    await secondDevice(browser, user);
    await page.goto(accountPaths.account);
    return page
      .getByRole('region', { name: copy.account.sessions.title, exact: true })
      .getByRole('row')
      .filter({ has: page.getByRole('button') });
  },
  '/bestanden': async ({ page }) => {
    await signInAs(page, 'user');
    await page.goto('/bestanden');
    await page.getByRole('button', { name: copy.files.upload, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.files.uploadDialog.title });
    await dialog.getByLabel(copy.files.uploadDialog.field).setInputFiles({
      name: 'Annual report.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(1_572_864, 7),
    });
    await dialog.getByRole('button', { name: copy.files.uploadDialog.submit, exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: 'Annual report.pdf' });
    await row.waitFor();
    await dialog.waitFor({ state: 'hidden' });
    // Without the toast, which would lie over the screen.
    await page.reload();
    return row;
  },
  '/design-system': async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/design-system');
    return page.getByRole('heading', { level: 1 });
  },
  // With an order in progress: two products counted and the bar at the bottom.
  '/design-system/example': async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/design-system/example');
    const cola = page.getByRole('button', { name: /^Cola/ });
    await cola.click();
    await cola.click();
    await page.getByRole('button', { name: /^Ham and cheese toastie/ }).click();
    return page.getByRole('button', { name: trialScreenTexts.chooseMember, exact: true });
  },
  // A confirmation link that works: the first of the two of an email change.
  '/email-bevestigen': async ({ page }) => {
    const user = await signInAs(page, 'user');
    await page.goto(accountPaths.account);
    const field = page.getByRole('textbox', { name: copy.account.email.label, exact: true });
    await field.fill(`new-${randomUUID()}@e2e.test`);
    await field.press('Enter');
    await page
      .getByRole('status')
      .filter({ hasText: copy.account.email.requested(user.email) })
      .waitFor();
    await page.goto(await confirmLink(user.email, MAIL.old));
    return page.getByRole('button', { name: copy.account.confirmEmail.submit, exact: true });
  },
  '/admin': async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/admin');
    return page.getByRole('link', { name: copy.dashboard.designSystem });
  },
  // Three accounts with their own status, found by a name that only they have.
  '/admin/accounts': async ({ page }) => {
    await signInAs(page, 'admin');
    // The router reads a search value as JSON: without the letter, a mark such as 1234e567 is searched as a number.
    const mark = `m${randomUUID().slice(0, 8)}`;
    // No status word in a name: the row returned below proves the status.
    await createAccount('user', { name: `Ada Aalders ${mark}` });
    const blocked = await createAccount('user', { name: `Bea Bakker ${mark}` });
    await invite(page, `Ina White ${mark}`, `guest-${mark}@e2e.test`);
    const found = await page.request.get(`/api/accounts?q=${encodeURIComponent(blocked.email)}`);
    const { items } = z.object({ items: z.tuple([z.object({ id: z.string() })]) }).parse(await found.json());
    await post(page, `/api/accounts/${items[0].id}/block`);
    await page.goto(`${accountPaths.accounts}?q=${mark}`);
    return page.getByRole('row').filter({ hasText: copy.accounts.statuses.blocked });
  },
} satisfies Screens;
