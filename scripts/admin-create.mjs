// First admin and emergency exit (spec accountbeheer; runbook docs/operations/eerste-admin.md), for whoever has
// MIGRATOR_DATABASE_URL. On a database that is not local or test only a person in their own terminal, who types the host
// name (spec production-database-guard). New address: account + invitation mail; existing account: role
// admin, optionally clear 2FA and/or a new password link (all sessions then lapse).
// Usage: pnpm admin:create --email <adres> [--name "<naam>"] [--reset-mfa] [--reset-password]
import { parseArgs } from 'node:util';
import pg from 'pg';
import { invitationMail } from '../src/api/mail/invitation.ts';
import { APP_NAME } from '../src/shared/app.ts';
import { createAuth, inviteUser, MailSendError, sendCoreMail } from '../src/core/api/auth/index.ts';
import { runWithMailOutcome } from '../src/core/api/auth/mail-outcome.ts';
import { createSmtpMailer } from '../src/core/api/mail/smtp.ts';
import { guardDatabase } from './db/database-guard.mjs';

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

await guardDatabase({
  script: 'admin:create',
  urls: {
    AUTH_DATABASE_URL: process.env['AUTH_DATABASE_URL'],
    MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'],
  },
  allow: 'local-and-test',
  person: true,
});

const origin = required('APP_ORIGIN');
const sendMail = createSmtpMailer(required('SMTP_URL'), `no-reply@${new URL(origin).hostname}`);
const auth = createAuth({
  origin,
  secret: required('AUTH_SECRET'),
  databaseUrl: required('AUTH_DATABASE_URL'),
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
    if (values['reset-mfa']) {
      await context.adapter.deleteMany({ model: 'twoFactor', where: [{ field: 'userId', value: userId }] });
      await context.internalAdapter.updateUser(userId, { twoFactorEnabled: false });
      await context.internalAdapter.deleteUserSessions(userId);
      console.info('✓ 2FA cleared and sessions revoked; at the next login the admin sets up TOTP again.');
    }
    if (values['reset-password']) await sendResetOrInvitation(userId);
  }
} finally {
  await migrator.end();
}
process.exit(process.exitCode ?? 0);
