import pg from 'pg';
import { expect, type Browser, type Page } from '@playwright/test';
import { mailTextSets } from '../../src/core/api/mail/texts.ts';
import { accountPaths } from '../../src/shared/account.ts';
import { APP_LANGUAGE } from '../../src/shared/app.ts';
import type { Role } from '../../src/shared/roles.ts';
import { copy } from '../../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './accounts.ts';
import { scanAxe } from './axe.ts';

// Helpers for the e2e tests of spec eigen-account. Every browser context gets its own IP (Better Auth rate limit per
// IP and path), so the tests do not slow each other down.

export async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
    // As text: e2e has no DOM types.
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
    expect(overflow, `horizontal scrolling at ${String(width)} px`).toBeLessThanOrEqual(0);
  }
}

// Waits until the browser is on this path. The screen there can be of the app, so nothing on it is read.
export async function expectPath(page: Page, path: string): Promise<void> {
  await expect(page).toHaveURL((url) => url.pathname === path);
}

// Sign in via the screen; with a TOTP secret also the code. Ends when the browser has left the login path: where it
// arrives is of the app.
export async function signIn(page: Page, account: TestAccount, password = PASSWORD): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(password);
  await page.getByRole('button', { name: copy.login.submit, exact: true }).click();
  if (account.totpSecret !== undefined) {
    await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(account.totpSecret));
    await page.getByRole('button', { name: copy.totp.submit, exact: true }).click();
  }
  await expect(page).not.toHaveURL((url) => url.pathname === accountPaths.login);
}

// A new account with this role and a second step, signed in with both: so it works whatever the role demands.
export async function signInAs(page: Page, role: Role): Promise<TestAccount> {
  const account = await createAccount(role, { totp: true });
  await signIn(page, account);
  return account;
}

// A second device: its own context (own cookies and IP), signed in.
export async function secondDevice(browser: Browser, account: TestAccount, password = PASSWORD): Promise<Page> {
  const page = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await signIn(page, account, password);
  return page;
}

// ---- Part 2: mails from Mailpit and ageing sessions (runner, ADR 0044) ----

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing (only in the runner: pnpm ui:check)`);
  return value;
}

interface MailpitMessage {
  readonly ID: string;
  readonly Subject: string;
}

async function messagesTo(email: string): Promise<MailpitMessage[]> {
  const search = await fetch(`${env('MAILPIT_URL')}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const found: unknown = await search.json();
  if (typeof found !== 'object' || found === null || !('messages' in found) || !Array.isArray(found.messages))
    return [];
  const messages: unknown[] = found.messages;
  return messages.flatMap((message) =>
    typeof message === 'object' &&
    message !== null &&
    'ID' in message &&
    typeof message.ID === 'string' &&
    'Subject' in message &&
    typeof message.Subject === 'string'
      ? [{ ID: message.ID, Subject: message.Subject }]
      : [],
  );
}

export async function mailSubjects(email: string): Promise<string[]> {
  return (await messagesTo(email)).map((message) => message.Subject);
}

// Waits for a mail with this subject and returns its text.
export async function mailText(email: string, subject: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const found = (await messagesTo(email)).find((message) => message.Subject === subject);
    if (found !== undefined) {
      const body: unknown = await (await fetch(`${env('MAILPIT_URL')}/api/v1/message/${found.ID}`)).json();
      return typeof body === 'object' && body !== null && 'Text' in body ? String(body.Text) : '';
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no mail "${subject}" to ${email}`);
}

// The path with search parameters of the link in the mail ("/email-bevestigen?token=…"), for page.goto.
export async function confirmLink(email: string, subject: string): Promise<string> {
  // A path holds only a-z, 0-9, '-' and '/' (defineAccountPaths), so it needs no escaping in a pattern.
  const pattern = new RegExp(`https?://\\S+${accountPaths.emailConfirm}\\?token=\\S+`);
  const link = pattern.exec(await mailText(email, subject))?.[0];
  if (link === undefined) throw new Error(`no confirmation link in "${subject}" to ${email}`);
  return new URL(link).pathname + new URL(link).search;
}

// The subjects the server of the browser tests sends: the mail set of APP_LANGUAGE (src/api/domain/mail-language.ts).
const mails = mailTextSets[APP_LANGUAGE];
export const MAIL = {
  old: mails.confirmOld.subject,
  next: mails.verifyNew.subject,
  taken: mails.addressTaken.subject,
  changed: mails.emailChanged.subject,
} as const;

// Ages all sessions of an account (the fresh-session limit is 10 minutes); directly in better_auth as auth_service.
export async function ageSessionsOf(email: string, seconds: number): Promise<void> {
  const pool = new pg.Pool({ connectionString: env('AUTH_DATABASE_URL'), max: 1 });
  try {
    await pool.query(
      `update session set "createdAt" = now() - make_interval(secs => $2), "updatedAt" = now() - make_interval(secs => $2)
       where "userId" = (select id from "user" where email = $1)`,
      [email, seconds],
    );
  } finally {
    await pool.end();
  }
}
