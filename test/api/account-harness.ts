import pg from 'pg';
import { z } from 'zod';
import { accountPaths } from '../../src/shared/account.ts';
import {
  APP_ORIGIN,
  Browser,
  createTestApp,
  type TestAppOptions,
  latestMailTo,
  required,
  tokenFrom,
  freshTotp,
  inviteAndSend,
  uniqueEmail,
} from '../auth/harness.ts';

// Setup for the integration tests of spec eigen-account (runner, ADR 0044): real database, Better Auth and Mailpit.
// Test passwords from repetition: valid for the length requirement, without looking like a real secret (Betterleaks).
export const PASSWORD = 'ab-'.repeat(6);
export const NEW_PASSWORD = 'cd-'.repeat(6);

export function createAccountTestApp(options: TestAppOptions = {}) {
  const setup = createTestApp(options);
  const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
  const authDb = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 1 });
  type App = typeof setup.app;

  // Like Browser.send, but any method (PATCH, DELETE) and the browser's cookies and IP: `call(b, 'PATCH /api/me')`.
  // Pass a custom app to exercise its registered handlers with the same CSRF headers and cookie handling.
  async function callWith(
    browser: Browser,
    route: string,
    {
      app = setup.app,
      body,
      headers: extraHeaders = {},
    }: { app?: App; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const [method = 'GET', path = '/'] = route.split(' ');
    const headers = new Headers({
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: APP_ORIGIN,
    });
    headers.set(required('CLIENT_IP_HEADER'), browser.ip);
    for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
    if (browser.cookies.size > 0) {
      headers.set('cookie', [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const response = await app.fetch(new Request(`${APP_ORIGIN}${path}`, init));
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const index = pair.indexOf('=');
      const value = pair.slice(index + 1);
      if (value === '' || /max-age=0/i.test(line)) browser.cookies.delete(pair.slice(0, index));
      else browser.cookies.set(pair.slice(0, index), value);
    }
    return response;
  }

  const call = (browser: Browser, route: string, body?: unknown) => callWith(browser, route, { body });

  async function signIn(app: App, email: string, password = PASSWORD): Promise<Browser> {
    const browser = new Browser(app);
    const response = await browser.post('/api/auth/sign-in/email', { email, password });
    if (response.status !== 200) throw new Error(`sign-in failed: ${String(response.status)}`);
    return browser;
  }

  // An active account with a role (invite, set password) and a first session. Any role name: the database refuses a
  // role that is not in app.roles with 23503 (spec suite-volgt-contract, design 7).
  async function account(role: string, name = 'Someone') {
    const email = uniqueEmail(`own-${role}`);
    const { userId } = await inviteAndSend(setup.auth, { name, email });
    await migrator.query('select app.assign_role($1, $2)', [userId, role]);
    const token = tokenFrom((await latestMailTo(email)).text);
    await new Browser(setup.app).post('/api/auth/reset-password', { token, newPassword: PASSWORD });
    return { email, userId, browser: await signIn(setup.app, email) };
  }

  // Enrol and confirm TOTP: after that this browser has an MFA session (after hook on verify-totp).
  async function enableTotp(browser: Browser): Promise<string> {
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());
    const verify = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });
    if (verify.status !== 200) throw new Error(`confirming TOTP failed: ${String(verify.status)}`);
    return totpURI;
  }

  async function sessionsOf(userId: string) {
    const { rows } = await authDb.query<{ token: string; session_strength: string; createdAt: Date }>(
      'select token, session_strength, "createdAt" from session where "userId" = $1 order by "createdAt"',
      [userId],
    );
    return rows;
  }

  // Age a session (fresh-session requirement 10 minutes, absolute lifetime 7 days): both createdAt and updatedAt set
  // back.
  async function ageSession(token: string, seconds: number): Promise<void> {
    await authDb.query(
      `update session set "createdAt" = now() - make_interval(secs => $2), "updatedAt" = now() - make_interval(secs => $2) where token = $1`,
      [token, seconds],
    );
  }

  return {
    ...setup,
    ageSession,
    authDb,
    migrator,
    call,
    callWith,
    signIn: (email: string, password?: string) => signIn(setup.app, email, password),
    account,
    enableTotp,
    sessionsOf,
    close: () => Promise.all([setup.pool.end(), migrator.end(), authDb.end(), setup.auth.closePool()]),
  };
}

export interface MailSummary {
  readonly subject: string;
  readonly text: string;
}

// All mails to an address from Mailpit (newest first), with text.
export async function mailsTo(email: string): Promise<MailSummary[]> {
  const base = required('MAILPIT_URL');
  const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const { messages } = z
    .object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) })
    .parse(await search.json());
  return Promise.all(
    messages.map(async ({ ID, Subject }) => {
      const message = z.object({ Text: z.string() }).parse(await (await fetch(`${base}/api/v1/message/${ID}`)).json());
      return { subject: Subject, text: message.Text };
    }),
  );
}

// Waits until there is a mail with this subject to the address (SMTP is asynchronous).
export async function waitForMail(email: string, subject: string): Promise<MailSummary> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const found = (await mailsTo(email)).find((mail) => mail.subject === subject);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no mail "${subject}" to ${email}`);
}

// The number of mails now, without a pause: for the baseline count before the action, as long as the mails of the setup
// have already been awaited (waitForMail). A late setup mail can only make the later count higher (the test then fails
// loudly), never hide a mail that the action itself sends.
export async function mailCountNow(email: string, subject?: string): Promise<number> {
  const mails = await mailsTo(email);
  return subject === undefined ? mails.length : mails.filter((mail) => mail.subject === subject).length;
}

// Returns after a pause the number of mails with this subject (for "nothing goes out"): the pause gives an
// asynchronously sent mail the time to arrive, so it stays here for every assertion that there is no mail.
export async function countMails(email: string, subject?: string): Promise<number> {
  await new Promise((resolve) => setTimeout(resolve, 500));
  return mailCountNow(email, subject);
}

// The link from a confirmation mail: `${APP_ORIGIN}/email-bevestigen?token=…` (spec eigen-account).
export function confirmTokenFrom(text: string): string {
  // A path holds only a-z, 0-9, '-' and '/' (defineAccountPaths), so it needs no escaping in a pattern.
  const match = new RegExp(`${accountPaths.emailConfirm}\\?token=([^\\s]+)`).exec(text);
  if (match?.[1] === undefined) throw new Error('no confirmation link in the mail');
  return decodeURIComponent(match[1]);
}

export async function json(response: Response): Promise<unknown> {
  return response.json();
}
