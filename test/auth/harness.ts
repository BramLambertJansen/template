import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { createLoginPolicy } from '../../src/api/login-policy.ts';
import { invitationMail } from '../../src/api/mail/invitation.ts';
import { authGateway, createAuth, inviteUser, sendCoreMail, type Auth } from '../../src/core/api/auth/index.ts';
import { testPasswordHashing } from '../../src/core/api/auth/testing.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import type { FilesConfig } from '../../src/core/api/http/create-app.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';

// Testopzet voor de auth-integratietests (runner, ADR 0044): echte database als auth_service, echte SMTP naar Mailpit.
export function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} ontbreekt: draai via pnpm test:db`);
  return value;
}

export const APP_ORIGIN = required('APP_ORIGIN');

export interface TestAppOptions {
  // Opt-in voor tests die bewust een lock vasthouden: de app-verbindingen (api_user én auth_service) falen dan na zoveel
  // ms met 55P03 (lock_timeout) in plaats van na de statement_timeout van 5 s uit db/init/01-roles.sql. Voor de route
  // is dat dezelfde klasse fout: een niet-vertaalde pg-fout wordt INTERNAL_ERROR met rollback, net als 57014.
  readonly lockTimeoutMs?: number;
  // Bestandsopslag (spec bestandsopslag, deel B): de service, de grenzen en de dev-route van een adapter (test/support/files.ts).
  // Zonder waarde krijgt de app geen files-config: alle vijf de /api/files-routes geven dan STORAGE_UNAVAILABLE (files/AC-21).
  readonly files?: FilesConfig;
}

// Zet lock_timeout als sessieparameter in de verbindings-URL (pg geeft `options` door in het startpakket).
export function connectionUrl(url: string, { lockTimeoutMs }: TestAppOptions = {}): string {
  if (lockTimeoutMs === undefined) return url;
  const parsed = new URL(url);
  parsed.searchParams.set('options', `-c lock_timeout=${String(lockTimeoutMs)}ms`);
  return parsed.toString();
}

export function createTestApp(options: TestAppOptions = {}) {
  const sendMail = createSmtpMailer(required('SMTP_URL'), 'no-reply@template.test');
  const pool = createPool(connectionUrl(required('DATABASE_URL'), options));
  const withUser = createWithUser(pool);
  const auth = createAuth({
    origin: APP_ORIGIN,
    secret: required('AUTH_SECRET'),
    databaseUrl: connectionUrl(required('AUTH_DATABASE_URL'), options),
    clientIpHeader: required('CLIENT_IP_HEADER'),
    sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
    // Spec eigen-account: de algemene `sendMail` van AuthConfig (de vier mails van de e-mailwijziging). Als spread, zodat
    // dit ook compileert voordat de developer de optie toevoegt; daarna is het gewoon de optie.
    ...{ sendMail },
    loginRequiresMfa: createLoginPolicy(withUser),
    // Spec test-password-hashing: cheap scrypt in the int tests; the real cost is covered by test/auth/password-hashing.int.test.ts.
    passwordHashing: testPasswordHashing,
  });
  // ctx.services.files is de FileService van de adapter (spec bestandsopslag), zoals runServer hem via createServices
  // meegeeft (spec create-server, AC-13). Zonder adapter laat de app zelf een service zonder adapter zien.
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

// Een browser met cookies, die de CSRF-headers stuurt zoals de SPA (ADR 0041).
export class Browser {
  readonly cookies = new Map<string, string>();
  private readonly app: App;
  // Elke browser een eigen IP, zodat de rate limit per test geldt (zoals bij echte clients).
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

// RFC 6238 (SHA-1, 30 s, 6 cijfers); het geheim staat base32 in de otpauth-URI.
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

// Haalt de laatste mail aan dit adres uit Mailpit en geeft de tekst terug.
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
  throw new Error(`geen mail aan ${email}`);
}

export function tokenFrom(text: string): string {
  const match = /\/uitnodiging\?token=([^\s]+)/.exec(text);
  if (match?.[1] === undefined) throw new Error('geen uitnodigingslink in de mail');
  return decodeURIComponent(match[1]);
}

let counter = 0;
export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${String(Date.now())}-${String(counter)}@template.test`;
}

// Sinds spec mail-outbox (deel B) maakt inviteUser/reinviteUser geen link en verstuurt geen mail meer: dat doet de worker met
// sendCoreMail. Een test die rechtstreeks uitnodigt (geen route, geen app-transactie, dus geen outbox-rij) roept daarna dit aan.
export async function deliverInvitation(auth: Auth, userId: string): Promise<void> {
  await sendCoreMail(auth, { kind: 'core.invitation', userId });
}

// inviteUser en daarna de mail zoals de worker hem verstuurt: de vervanger van de oude "uitnodigen verstuurt direct".
export async function inviteAndSend(auth: Auth, input: { name: string; email: string }): Promise<{ userId: string }> {
  const invited = await inviteUser(auth, input);
  await deliverInvitation(auth, invited.userId);
  return invited;
}
