import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { createLoginPolicy } from '../../src/core/api/account/login-policy.ts';
import { roles } from '../../src/shared/roles.ts';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { authGateway, createAuth, inviteUser, sendCoreMail, type Auth } from '../../src/core/api/auth/index.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import type { FilesConfig } from '../../src/core/api/http/create-app.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { invitationMailTextSets } from '../../src/core/shared/account/mail-texts.ts';
import { mailTextSets } from '../../src/core/api/mail/texts.ts';
import { UI_LOCALES } from '../../src/core/shared/language.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_LANGUAGE, APP_NAME } from '../../src/shared/app.ts';

// Test setup for the auth integration tests (runner, ADR 0044): real database as auth_service, real SMTP to Mailpit.
export function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing: run via pnpm test:db`);
  return value;
}

export const APP_ORIGIN = required('APP_ORIGIN');
// The invitation as the running app and the scripts write it: in the language of the app.
export const invitationMail = createInvitationMail({
  appName: APP_NAME,
  texts: accountMailTexts,
  language: {
    texts: mailTextSets[APP_LANGUAGE],
    invitationTexts: invitationMailTextSets[APP_LANGUAGE],
    locale: UI_LOCALES[APP_LANGUAGE],
  },
});

export interface TestAppOptions {
  // Opt-in for tests that hold a lock on purpose: the app connections (api_user and auth_service) then fail after that many
  // ms with 55P03 (lock_timeout) instead of after the statement_timeout of 5 s from db/init/01-roles.sql. For the route
  // that is the same class of error: an untranslated pg error becomes INTERNAL_ERROR with rollback, just like 57014.
  readonly lockTimeoutMs?: number;
  // File storage (spec bestandsopslag, part B): the service, the limits and the dev route of an adapter (test/support/files.ts).
  // Without a value the app gets no files config: all five /api/files routes then return STORAGE_UNAVAILABLE (files/AC-21).
  readonly files?: FilesConfig;
  // Idle time of a session (spec idle-sign-out); without it the default of createAuth.
  readonly sessionIdleSeconds?: number;
  // The switch of "stay signed in" (spec stay-signed-in); without it the default of createAuth (off).
  readonly staySignedIn?: boolean;
  // Replaces the login policy (spec stay-signed-in, AC-23, AC-25 to AC-27, AC-36).
  readonly loginRequiresMfa?: (userId: string) => Promise<boolean>;
  // Mail server of this app (spec eigen-account, AC-33 to AC-36); without it SMTP_URL.
  readonly smtpUrl?: string;
}

// Sets lock_timeout as a session parameter in the connection URL (pg passes `options` on in the startup packet).
export function connectionUrl(url: string, { lockTimeoutMs }: TestAppOptions = {}): string {
  if (lockTimeoutMs === undefined) return url;
  const parsed = new URL(url);
  parsed.searchParams.set('options', `-c lock_timeout=${String(lockTimeoutMs)}ms`);
  return parsed.toString();
}

export function createTestApp(options: TestAppOptions = {}) {
  const smtpUrl = options.smtpUrl ?? required('SMTP_URL');
  const sendMail = createSmtpMailer(smtpUrl, 'no-reply@template.test', { requireTls: false });
  const pool = createPool(connectionUrl(required('DATABASE_URL'), options));
  const withUser = createWithUser(pool);
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: connectionUrl(required('AUTH_DATABASE_URL'), options),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    paths: accountPaths,
    sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
    // Spec eigen-account: the general `sendMail` of AuthConfig (the four mails of the email change). As a spread, so that
    // this also compiles before the developer adds the option; after that it is just the option.
    ...{ sendMail },
    loginRequiresMfa: options.loginRequiresMfa ?? createLoginPolicy(roles, withUser),
    // Spec test-password-hashing: cheap scrypt in the int tests; the real cost is covered by test/auth/password-hashing.int.test.ts.
    passwordHashing: testPasswordHashing,
    ...(options.sessionIdleSeconds === undefined ? {} : { sessionIdleSeconds: options.sessionIdleSeconds }),
    ...(options.staySignedIn === undefined ? {} : { staySignedIn: options.staySignedIn }),
  });
  // ctx.services.files is the FileService of the adapter (spec bestandsopslag), as runServer passes it via createServices
  // (spec create-server, AC-13). Without an adapter the app itself shows a service without an adapter.
  const services = {
    ...createServices(auth),
    ...(options.files === undefined ? {} : { files: options.files.service }),
  };
  return {
    auth,
    pool,
    withUser,
    app: buildApp({
      appOrigin: APP_ORIGIN,
      auth: authGateway(auth),
      withUser,
      services,
      // The maxima of the kit: an app may lower its RATE_LIMITS, and tests make several calls as one user.
      rateLimits: RATE_LIMIT_MAX,
      ...(options.files === undefined ? {} : { files: options.files }),
    }),
  };
}

type App = ReturnType<typeof createTestApp>['app'];

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.${String(process.pid % 250)}.${String(Math.floor(ipCounter / 250))}.${String(ipCounter % 250)}`;
}

// A browser with cookies, which sends the CSRF headers like the SPA (ADR 0041).
export class Browser {
  readonly cookies = new Map<string, string>();
  private readonly app: App;
  // Each browser its own IP, so that the rate limit applies per test (as with real clients).
  readonly ip = nextIp();

  constructor(app: App) {
    this.app = app;
  }

  async post(path: string, body: unknown = {}): Promise<Response> {
    return this.send(path, { method: 'POST', body: JSON.stringify(body) });
  }

  async get(path: string): Promise<Response> {
    return this.send(path, { method: 'GET' });
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers({
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: APP_ORIGIN,
    });
    headers.set(required('CLIENT_IP_HEADER'), this.ip);
    if (this.cookies.size > 0) {
      headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const response = await this.app.fetch(new Request(`${APP_ORIGIN}${path}`, { ...init, headers }));
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

// RFC 6238 (SHA-1, 30 s, 6 digits); the secret is in base32 in the otpauth URI.
export function totp(otpauthUri: string, at = Date.now()): string {
  const secret = new URL(otpauthUri).searchParams.get('secret') ?? '';
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac.at(-1) ?? 0) & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7f_ff_ff_ff) % 1_000_000;
  return String(code).padStart(6, '0');
}

// A code works once (spec inloggat-dichten AC-1): a test that signs in or confirms takes a fresh code. Per secret this helper
// hands out each 30 s step at most once: the current, then the next (the server accepts ±1 step, Better Auth's default
// window), and then throws: waiting hides slowness. A test that needs a third code from one account calls
// ensureTotpMargin(uri) first; only then does the previous step become available, and only while the current step has at
// least PREVIOUS_STEP_MARGIN_MS left, so the server cannot move on before the request arrives.
const usedSteps = new Map<string, Set<number>>();
const previousAllowed = new Map<string, number>();
const TOTP_STEP_MS = 30_000;
const PREVIOUS_STEP_MARGIN_MS = 2_000;
const ENSURED_MARGIN_MS = 5_000;
export function freshTotp(otpauthUri: string, at = Date.now()): string {
  const step = Math.floor(at / TOTP_STEP_MS);
  const used = usedSteps.get(otpauthUri) ?? new Set<number>();
  usedSteps.set(otpauthUri, used);
  const previousFits =
    previousAllowed.get(otpauthUri) === step && TOTP_STEP_MS - (at % TOTP_STEP_MS) >= PREVIOUS_STEP_MARGIN_MS;
  for (const candidate of previousFits ? [step, step + 1, step - 1] : [step, step + 1]) {
    if (used.has(candidate)) continue;
    used.add(candidate);
    return totp(otpauthUri, candidate * TOTP_STEP_MS);
  }
  throw new Error(
    'freshTotp: current and next step already used for this secret; call ensureTotpMargin(uri) right before it, or use a separate account',
  );
}

// Makes room for one code from the previous step: if the current step ends within 5 s, wait until the next step starts (at
// most 5 s instead of up to 30 s), then allow the previous step of the step we are in. The 5 s leave room for the requests
// between this call and freshTotp(). Returns how long it waited (ms).
export async function ensureTotpMargin(otpauthUri: string, now: () => number = Date.now): Promise<number> {
  const left = TOTP_STEP_MS - (now() % TOTP_STEP_MS);
  const wait = left < ENSURED_MARGIN_MS ? left + 50 : 0;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  previousAllowed.set(otpauthUri, Math.floor(now() / TOTP_STEP_MS));
  return wait;
}

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of input.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
}

// Fetches the latest mail to this address from Mailpit and returns the text.
export async function latestMailTo(email: string): Promise<{ subject: string; text: string }> {
  const base = required('MAILPIT_URL');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const { messages } = z
      .object({ messages: z.array(z.object({ ID: z.string(), Subject: z.string() })) })
      .parse(await search.json());
    const [latest] = messages;
    if (latest !== undefined) {
      const message = z
        .object({ Text: z.string() })
        .parse(await (await fetch(`${base}/api/v1/message/${latest.ID}`)).json());
      return { subject: latest.Subject, text: message.Text };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no mail to ${email}`);
}

// The greeting of the invitation mail in force (the app may have its own wording).
export function invitationGreeting(name: string): string {
  const [greeting = ''] = invitationMail({ email: 'x@template.test', name, url: 'http://localhost/x' }).text.split(
    '\n',
  );
  return greeting;
}

export function tokenFrom(text: string): string {
  const match = new RegExp(`${accountPaths.invitation}\\?token=([^\\s]+)`).exec(text);
  if (match?.[1] === undefined) throw new Error('no invitation link in the mail');
  return decodeURIComponent(match[1]);
}

let counter = 0;
export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${String(Date.now())}-${String(counter)}@template.test`;
}

// Since spec mail-outbox (part B) inviteUser/reinviteUser no longer makes a link or sends a mail: the worker does that with
// sendCoreMail. A test that invites directly (no route, no app transaction, so no outbox row) calls this afterwards.
export async function deliverInvitation(auth: Auth, userId: string): Promise<void> {
  await sendCoreMail(auth, { kind: 'core.invitation', userId });
}

// inviteUser and then the mail as the worker sends it: the replacement of the old "inviting sends immediately".
export async function inviteAndSend(auth: Auth, input: { name: string; email: string }): Promise<{ userId: string }> {
  const invited = await inviteUser(auth, input);
  await deliverInvitation(auth, invited.userId);
  return invited;
}
