// First admin and emergency exit (spec accountbeheer; runbook docs/operations/eerste-admin.md), for whoever has
// MIGRATOR_DATABASE_URL. On a database that is not local or test only a person in their own terminal, who types the host
// name (spec production-database-guard). New address: account + invitation mail; existing account: role
// admin, optionally clear 2FA and/or a new password link. The order of the recovery steps, and what each one ends:
// spec accountbeheer, "Emergency recovery with `admin:create`".
// Usage: pnpm admin:create --email <adres> [--name "<naam>"] [--reset-mfa] [--reset-password]
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { createInvitationMail } from '../src/core/api/account/invitation-mail.ts';
import { accountMailTexts, accountPaths } from '../src/shared/account.ts';
import { APP_NAME } from '../src/shared/app.ts';
import { createAuth, inviteUser, MailSendError, sendCoreMail } from '../src/core/api/auth/index.ts';
import { runWithMailOutcome } from '../src/core/api/auth/mail-outcome.ts';
import { readErrorClass } from '../src/core/api/http/safe-error-log.ts';
import { senderAddress } from '../src/core/api/mail/sender.ts';
import { createSmtpMailer } from '../src/core/api/mail/smtp.ts';
import { checkMailTarget, guardDatabase, mailNeedsTls } from './db/database-guard.mjs';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'reset-mfa': { type: 'boolean', default: false },
    'reset-password': { type: 'boolean', default: false },
  },
});

/** @param {string} name */
function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing`);
  return value;
}

const email = values.email?.trim().toLowerCase();
if (email === undefined || email === '') {
  console.error('Usage: pnpm admin:create --email <adres> [--name "<naam>"] [--reset-mfa] [--reset-password]');
  process.exit(2);
}
// After the check above a string, also in the functions below (there the narrowing of email is lost).
const address = email;

const databaseUrls = {
  AUTH_DATABASE_URL: process.env['AUTH_DATABASE_URL'],
  MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'],
};
await guardDatabase({ script: 'admin:create', urls: databaseUrls, allow: 'local-and-test', person: true });
// Before any connection.
const refusal = checkMailTarget({
  script: 'admin:create',
  origin: process.env['APP_ORIGIN'],
  databaseUrls,
  smtpUrl: process.env['SMTP_URL'],
});
if (refusal !== null) {
  console.error(`✗ ${refusal}`);
  process.exit(1);
}

const origin = required('APP_ORIGIN');
// The same sender as the API; also before any connection.
const sender = senderAddress(origin, process.env['MAIL_FROM']);
if (sender === null) {
  console.error('✗ admin:create refuses: MAIL_FROM is not a plain email address');
  process.exit(1);
}
const smtpUrl = required('SMTP_URL');
// APP_ENV is unknown here: every mail server that is not local must offer TLS.
const sendMail = createSmtpMailer(smtpUrl, sender, { requireTls: mailNeedsTls(smtpUrl) });
const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts });
const auth = createAuth({
  origin,
  secret: required('AUTH_SECRET'),
  databaseUrl: required('AUTH_DATABASE_URL'),
  paths: accountPaths,
  sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
  // --reset-password for an account with a password sends the reset mail (1 hour, spec accountbeheer-uitbreiding);
  // that needs sendMail, otherwise sendResetPassword refuses (no fallback to the invitation).
  sendMail,
  appName: APP_NAME,
});
const context = await auth.$context;

// Send directly, not via the mail outbox: this emergency path also runs without a running API (and so without a
// worker), and the administrator must see right away whether the mail went out (spec mail-outbox, part B).
/** @param {string} userId */
async function sendFirstInvitation(userId) {
  try {
    await sendCoreMail(auth, { kind: 'core.invitation', userId });
    console.info(`✓ ${email}: new admin account; invitation sent (set a password, then TOTP).`);
  } catch (error) {
    if (!(error instanceof MailSendError)) throw error;
    console.error(
      `✗ ${email}: admin account created, but the invitation could not be sent (SMTP). Check SMTP_URL and then run: pnpm admin:create --email ${email} --reset-password`,
    );
    process.exitCode = 1;
  }
}

// --reset-password: with a password the reset mail, without one (invited) the invitation again. Inside a mail outcome
// context, so that an SMTP error is visible here; otherwise Better Auth catches that error itself and only logs it.
/** @param {string} userId */
async function sendResetOrInvitation(userId) {
  const credential = await context.internalAdapter.findCredentialAccount(userId);
  const expected = credential === null ? 'invitation' : 'reset';
  const outcome = await runWithMailOutcome(() => auth.api.requestPasswordReset({ body: { email: address } }), expected);
  if (outcome.failed || outcome.skipped) {
    console.error(
      `✗ ${email}: the link could not be sent (SMTP). Check SMTP_URL and then run again: pnpm admin:create --email ${email} --reset-password`,
    );
    process.exitCode = 1;
    return;
  }
  console.info('✓ link to set a new password sent; once it is set, all sessions expire.');
}
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
// The connection is idle during step 2. Without a listener a drop would end the process with a dump of the client.
migrator.on('error', (error) => {
  console.error(`migrator connection lost: ${describeError(error)}`);
});

/** A reason to stop that this script words itself, so it is safe to print. */
class RecoveryStopped extends Error {}

// Both reset flags: the old password goes before the second factor does. Overwritten, not deleted: without its
// credential account the person would count as invited. Returns the written hash, or null without a password.
/** @param {string} userId */
async function disablePassword(userId) {
  const credential = await context.internalAdapter.findCredentialAccount(userId);
  if (typeof credential?.password !== 'string') return null;
  const hash = await context.password.hash(randomBytes(32).toString('base64url'));
  await context.internalAdapter.updatePassword(userId, hash);
  await auth.endOpenAccess(userId, null);
  console.info('✓ old password disabled; sessions, waiting logins and open password links ended.');
  return hash;
}

// Lock order: user row, credential row, twoFactor row. `for no key update`: `for update` could deadlock with Better
// Auth, which needs a key share on the user row after writing the credential row.
/**
 * @param {pg.PoolClient} client  in a transaction
 * @param {string} userId
 * @param {string | null} writtenHash  the hash the password must still have, or null when it was not overwritten
 */
async function clearLocked(client, userId, writtenHash) {
  const user = await client.query(
    'select "twoFactorEnabled" as enabled from better_auth."user" where id = $1 for no key update',
    [userId],
  );
  if (user.rows.length === 0) throw new RecoveryStopped('the account no longer exists');
  if (writtenHash !== null) {
    const credential = await client.query(
      `select password from better_auth.account where "userId" = $1 and "providerId" = 'credential' for no key update`,
      [userId],
    );
    if (credential.rows[0]?.password !== writtenHash) {
      throw new RecoveryStopped('another password was set while this command ran');
    }
  }
  const removed = await client.query('delete from better_auth."twoFactor" where "userId" = $1', [userId]);
  await client.query('update better_auth."user" set "twoFactorEnabled" = false, "updatedAt" = now() where id = $1', [
    userId,
  ]);
  if (user.rows[0]?.enabled === true || (removed.rowCount ?? 0) > 0) {
    await client.query('select app.audit_second_factor_reset($1)', [userId]);
  }
}

// SQL on the migrator connection, not the Better Auth adapter: clearing and its audit row commit together.
/**
 * @param {string} userId
 * @param {string | null} writtenHash
 */
async function clearSecondFactor(userId, writtenHash) {
  const client = await migrator.connect();
  let broken = false;
  try {
    await client.query('begin');
    await clearLocked(client, userId, writtenHash);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

// Class and code only: the message and detail of a driver or database error can hold a host, user, password or row.
/** @param {unknown} error */
function describeError(error) {
  if (error instanceof RecoveryStopped) return error.message;
  const code = error instanceof Error ? Reflect.get(error, 'code') : undefined;
  const known = typeof code === 'string' && /^[0-9A-Z_]{2,40}$/.test(code);
  return known ? `${readErrorClass(error)} ${code}` : readErrorClass(error);
}

// Every step commits before the next one starts. The second ending catches what began after the first one.
/**
 * @param {string} userId
 * @returns {Promise<boolean>}  false when a step failed; the reset link may then not be sent
 */
async function recover(userId) {
  try {
    const writtenHash = values['reset-mfa'] && values['reset-password'] ? await disablePassword(userId) : null;
    if (values['reset-mfa']) {
      await clearSecondFactor(userId, writtenHash);
      await auth.endOpenAccess(userId, null);
      console.info(
        '✓ 2FA cleared; sessions, waiting logins and open password links ended; at the next login the admin sets up TOTP again.',
      );
    }
    return true;
  } catch (error) {
    console.error(
      `✗ ${email}: stopped halfway; the steps with ✓ are done. Fix the cause and run the same command again.`,
    );
    console.error(describeError(error));
    process.exitCode = 1;
    return false;
  }
}

try {
  const existing = await context.internalAdapter.findUserByEmail(email);
  if (existing === null) {
    const { userId } = await inviteUser(auth, { email, name: values.name ?? email });
    await migrator.query("select app.assign_role($1, 'admin')", [userId]);
    await sendFirstInvitation(userId);
  } else {
    const userId = existing.user.id;
    await migrator.query("select app.assign_role($1, 'admin')", [userId]);
    console.info(`✓ ${email}: role admin`);
    if ((await recover(userId)) && values['reset-password']) await sendResetOrInvitation(userId);
  }
} finally {
  await migrator.end();
}
process.exit(process.exitCode ?? 0);
