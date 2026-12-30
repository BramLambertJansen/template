// First admin and emergency exit (spec accountbeheer; runbook docs/operations/first-admin.md), for whoever has
// MIGRATOR_DATABASE_URL. On a database that is not local or test only a person in their own terminal, who types the host
// name (spec production-database-guard). New address: account + invitation mail; existing account: role
// admin, optionally clear 2FA and/or a new password link. The order of the recovery steps, and what each one ends:
// spec accountbeheer, "Emergency recovery with `admin:create`".
// Usage: pnpm admin:create --email <address> [--name "<name>"] [--reset-mfa] [--reset-password]
import { parseArgs } from 'node:util';
import pg from 'pg';
import { inviteUser, MailSendError, sendCoreMail } from '../src/core/api/auth/index.ts';
import { guardDatabase } from './db/database-guard.mjs';
import { openRecovery, recover, required, sendResetOrInvitation, watchMigrator } from './db/recovery-steps.mjs';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'reset-mfa': { type: 'boolean', default: false },
    'reset-password': { type: 'boolean', default: false },
  },
});

const email = values.email?.trim().toLowerCase();
if (email === undefined || email === '') {
  console.error('Usage: pnpm admin:create --email <address> [--name "<name>"] [--reset-mfa] [--reset-password]');
  process.exit(2);
}

const databaseUrls = {
  AUTH_DATABASE_URL: process.env['AUTH_DATABASE_URL'],
  MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'],
};
await guardDatabase({ script: 'admin:create', urls: databaseUrls, allow: 'local-and-test', person: true });
const { auth, context } = await openRecovery({
  script: 'admin:create',
  databaseUrls,
  authUrl: required('AUTH_DATABASE_URL'),
});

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

const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
watchMigrator(migrator);
/** @type {import('./db/recovery-steps.mjs').Recovery} */
const recovery = {
  auth,
  context,
  migrator,
  email,
  clearedText:
    '✓ 2FA cleared; sessions, waiting logins and open password links ended; at the next login the admin sets up TOTP again.',
  repeatCommand: `pnpm admin:create --email ${email} --reset-password`,
};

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
    const reset = { resetMfa: values['reset-mfa'], resetPassword: values['reset-password'] };
    if ((await recover(recovery, userId, reset)) && reset.resetPassword) await sendResetOrInvitation(recovery, userId);
  }
} finally {
  await migrator.end();
}
process.exit(process.exitCode ?? 0);
