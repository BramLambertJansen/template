// Access to any existing account again, for whoever has MIGRATOR_DATABASE_URL (spec accountbeheer, "Recovery of any
// account with `account:recover`"; runbook docs/operations/eerste-admin.md). It disables the password, clears 2FA and
// mails a new password link; the role stays, and a block or deactivation too. On a database that is not local or test
// only a person in their own terminal, who types the host name (spec production-database-guard).
// Usage: pnpm account:recover --email <address>
import { parseArgs } from 'node:util';
import pg from 'pg';
import { accountRejection } from '../src/core/api/auth/session-policy.ts';
import { guardDatabase } from './db/database-guard.mjs';
import { openRecovery, recover, required, sendResetOrInvitation, watchMigrator } from './db/recovery-steps.mjs';

/** @returns {string}  the address, or empty when the arguments are anything else than `--email <address>` */
function emailArgument() {
  try {
    const { values } = parseArgs({ options: { email: { type: 'string', multiple: true } } });
    const [address = '', ...more] = values.email ?? [];
    // Two addresses: which one is meant is not ours to guess, and there is no way back for the account.
    return more.length === 0 ? address.trim().toLowerCase() : '';
  } catch {
    // Another option or a loose argument: the usage text says what is allowed.
    return '';
  }
}

const email = emailArgument();
if (email === '') {
  console.error('Usage: pnpm account:recover --email <address>');
  process.exit(2);
}

const databaseUrls = {
  AUTH_DATABASE_URL: process.env['AUTH_DATABASE_URL'],
  MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'],
};
await guardDatabase({ script: 'account:recover', urls: databaseUrls, allow: 'local-and-test', person: true });
const { auth, context } = await openRecovery({
  script: 'account:recover',
  databaseUrls,
  authUrl: required('AUTH_DATABASE_URL'),
});

const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
watchMigrator(migrator);
/** @type {import('./db/recovery-steps.mjs').Recovery} */
const recovery = {
  auth,
  context,
  migrator,
  email,
  clearedText:
    '✓ 2FA cleared; sessions, waiting logins and open password links ended; after signing in the person can set up TOTP again.',
  repeatCommand: `pnpm account:recover --email ${email}`,
};

try {
  const existing = await context.internalAdapter.findUserByEmail(email);
  if (existing === null) {
    console.error(`✗ ${email}: no account with this address; nothing was changed.`);
    process.exitCode = 1;
  } else {
    const { user } = existing;
    const state = accountRejection(user);
    if (state !== null) {
      console.info(
        `! ${email}: this account is ${state} and stays ${state}; signing in works only after an administrator lifts that.`,
      );
    }
    const reset = { resetMfa: true, resetPassword: true };
    if (await recover(recovery, user.id, reset)) await sendResetOrInvitation(recovery, user.id);
  }
} finally {
  await migrator.end();
}
process.exit(process.exitCode ?? 0);
