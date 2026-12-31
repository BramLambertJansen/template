import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { accountPaths } from '../../src/shared/account.ts';
import type { Role } from '../../src/shared/roles.ts';
import { createAuth } from '../../src/core/api/auth/index.ts';
import { ensureAccount } from '../../src/core/api/dev/ensure-account.ts';

// Accounts for the e2e tests in the runner (ADR 0044): directly via Better Auth and app.assign_role, as the local seed.
function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing (only in the runner: pnpm ui:check)`);
  return value;
}

const auth = createAuth({
  origin: required('APP_ORIGIN'),
  secret: required('AUTH_SECRET'),
  databaseUrl: required('AUTH_DATABASE_URL'),
  sendInvitation: () => Promise.resolve(),
  paths: accountPaths,
  // This process handles no sign-in (it creates accounts), so the policy is never asked. A real one would need the
  // database as api_user, which this process does not have.
  loginRequiresMfa: () => Promise.resolve(false),
});
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });

// Every test is its own client for the rate limit of Better Auth (framework §6): its own IP in CLIENT_IP_HEADER,
// as the host sets it in production. Otherwise all tests share one counter and the fourth login gets RATE_LIMITED.
// The third octet is the Playwright worker index (unique per worker process, also after a restart), so two workers never
// share a bucket; a process id modulo 250 could collide.
let clients = 0;
export function clientIpHeaders(): Record<string, string> {
  clients += 1;
  const worker = Number(required('TEST_WORKER_INDEX'));
  if (!Number.isInteger(worker) || worker < 0) throw new Error('TEST_WORKER_INDEX is not a worker index');
  return { [required('CLIENT_IP_HEADER')]: `10.20.${String(worker % 250)}.${String(clients % 250)}` };
}

// Demo password, built so that it does not look like a secret (Betterleaks).
export const PASSWORD = 'e2e-'.repeat(4);

export interface TestAccount {
  readonly email: string;
  readonly name: string;
  readonly totpSecret?: string;
}

export async function createAccount(
  role: Role,
  options: { readonly totp?: boolean; readonly name?: string } = {},
): Promise<TestAccount> {
  const id = randomUUID().slice(0, 8);
  const email = `${role}-${id}@e2e.test`;
  const name = options.name ?? (role === 'admin' ? 'Eva Beheer' : 'Gert Guest');
  const totpSecret = options.totp === true ? `e2e-totp-${id}`.padEnd(32, '0') : undefined;
  const { userId } = await ensureAccount(auth, {
    email,
    name,
    password: PASSWORD,
    ...(totpSecret === undefined ? {} : { totpSecret }),
  });
  await migrator.query('select app.assign_role($1, $2)', [userId, role]);
  return { email, name, ...(totpSecret === undefined ? {} : { totpSecret }) };
}

// RFC 6238 as in Better Auth: the key is the text of the secret as bytes.
export function totpFor(secret: Buffer | string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac('sha1', typeof secret === 'string' ? Buffer.from(secret, 'utf8') : secret)
    .update(counter)
    .digest();
  const offset = (hmac.at(-1) ?? 0) & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7f_ff_ff_ff) % 1_000_000).padStart(6, '0');
}

// A code works once (spec inloggat-dichten AC-1): per secret this helper gives each time step at most once (first the
// current one, then the next, which the server still accepts too) and then throws instead of waiting.
const usedSteps = new Map<string, Set<number>>();
export function freshTotpFor(secret: Buffer | string, at = Date.now()): string {
  const id = typeof secret === 'string' ? secret : secret.toString('hex');
  const step = Math.floor(at / 30_000);
  const used = usedSteps.get(id) ?? new Set<number>();
  usedSteps.set(id, used);
  for (const candidate of [step, step + 1]) {
    if (used.has(candidate)) continue;
    used.add(candidate);
    return totpFor(secret, candidate * 30_000);
  }
  throw new Error('freshTotpFor: current and next time step already used for this secret; use a separate account');
}

// The key on the screen "Tweestapsverificatie instellen" is base32 (as in the otpauth URI).
export function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of input.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

// The link from the last mail to this address (Mailpit in the runner). The mail comes from the mail outbox worker
// (spec mail-outbox, outbox/AC-27; interval 5 s), so wait up to ~15 s instead of 3 s.
export async function invitationLink(email: string): Promise<string> {
  const base = required('MAILPIT_URL');
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const found: unknown = await search.json();
    const id = idOfFirst(found);
    if (id !== null) {
      const message: unknown = await (await fetch(`${base}/api/v1/message/${id}`)).json();
      const text = typeof message === 'object' && message !== null && 'Text' in message ? String(message.Text) : '';
      const link = new RegExp(`https?://\\S+${accountPaths.invitation}\\?token=\\S+`).exec(text)?.[0];
      if (link !== undefined) return new URL(link).pathname + new URL(link).search;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no invitation to ${email}`);
}

// Pins the invitation state of an account as the worker would leave it (spec mail-outbox, outbox/AC-30): the worker
// runs every 5 s, so "queued" can only stay with a send_after in the future. Updates the newest core.invitation row
// of the address; the row must exist (the invitation via the UI or the API is done).
export async function setInvitationState(email: string, state: 'queued' | 'sent' | 'failed'): Promise<void> {
  const set = {
    queued:
      "sent_at = null, failed_at = null, last_error = null, locked_until = null, send_after = now() + interval '1 hour'",
    sent: 'sent_at = now(), failed_at = null, last_error = null, locked_until = null, recipient = null',
    failed: "failed_at = now(), sent_at = null, last_error = 'SMTP_ERROR', locked_until = null, recipient = null",
  }[state];
  const { rowCount } = await migrator.query(
    `update app.mail_outbox set ${set}
     where id = (select m.id from app.mail_outbox m join better_auth."user" u on u.id = m.user_id
                 where lower(u.email) = lower($1) and m.kind = 'core.invitation' order by m.created_at desc, m.id desc limit 1)`,
    [email],
  );
  if (rowCount !== 1) throw new Error(`no invitation row for ${email}`);
}

// Ends the `expensive` rate limit window of this account: the server of the browser tests has the limits of the app, which
// an app may lower to 1. Call it directly after the answer to a `expensive` call that another one follows: later the purge may
// have removed the row. An update, because a policy allows a delete only of an expired window.
export async function endRateLimitWindow(email: string): Promise<void> {
  const { rowCount } = await migrator.query(
    `update app.rate_limits set window_start = window_start - interval '60 seconds'
     where key = 'expensive:' || (select id from better_auth."user" where lower(email) = lower($1))`,
    [email],
  );
  if (rowCount !== 1) throw new Error(`no expensive rate limit row for ${email}`);
}

function idOfFirst(found: unknown): string | null {
  if (typeof found !== 'object' || found === null || !('messages' in found) || !Array.isArray(found.messages))
    return null;
  const first: unknown = found.messages[0];
  return typeof first === 'object' && first !== null && 'ID' in first && typeof first.ID === 'string' ? first.ID : null;
}
