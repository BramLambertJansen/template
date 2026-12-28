// The recovery steps that `admin:create` and `account:recover` share (spec accountbeheer, "Emergency recovery with
// `admin:create`" and "Recovery of any account with `account:recover`"): the set-up of sender, mailer and Better Auth,
// the steps and their errors. Each command guards the database and makes its own migrator pool; this module gets the
// pool and the URLs as values (spec production-database-guard, AC-8: the scan keeps seeing every entry point).
import { randomBytes } from 'node:crypto';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_LANGUAGE, APP_NAME } from '../../src/shared/app.ts';
import { createAuth } from '../../src/core/api/auth/index.ts';
import { runWithMailOutcome } from '../../src/core/api/auth/mail-outcome.ts';
import { readErrorClass } from '../../src/core/api/http/safe-error-log.ts';
import { senderAddress } from '../../src/core/api/mail/sender.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { mailTextSets } from '../../src/core/api/mail/texts.ts';
import { invitationMailTextSets } from '../../src/core/shared/account/mail-texts.ts';
import { UI_LOCALES } from '../../src/core/shared/language.ts';
import { checkMailTarget, mailNeedsTls } from './database-guard.mjs';

/** @param {string} name */
export function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing`);
  return value;
}

/**
 * Mail server check, sender, mailer and Better Auth, in that order; a refusal prints and exits 1.
 *
 * @param {object} request
 * @param {string} request.script  name in the refusal texts
 * @param {Record<string, string | undefined>} request.databaseUrls  as `urls` of `guardDatabase`
 * @param {string} request.authUrl  URL of the auth connection
 */
export async function openRecovery({ script, databaseUrls, authUrl }) {
  // Before any connection.
  const refusal = checkMailTarget({
    script,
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
    console.error(`✗ ${script} refuses: MAIL_FROM is not a plain email address`);
    process.exit(1);
  }
  const smtpUrl = required('SMTP_URL');
  // APP_ENV is unknown here: every mail server that is not local must offer TLS.
  const sendMail = createSmtpMailer(smtpUrl, sender, { requireTls: mailNeedsTls(smtpUrl) });
  const mailLanguage = {
    texts: mailTextSets[APP_LANGUAGE],
    invitationTexts: invitationMailTextSets[APP_LANGUAGE],
    locale: UI_LOCALES[APP_LANGUAGE],
  };
  const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts, language: mailLanguage });
  const auth = createAuth({
    origin,
    secret: required('AUTH_SECRET'),
    databaseUrl: authUrl,
    paths: accountPaths,
    sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
    // A reset for an account with a password sends the reset mail (1 hour, spec accountbeheer-uitbreiding); that
    // needs sendMail, otherwise sendResetPassword refuses (no fallback to the invitation).
    sendMail,
    mailLanguage,
    appName: APP_NAME,
    // This process handles no sign-in (it creates accounts and sends mail), so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  });
  return { auth, context: await auth.$context };
}

/**
 * @typedef {Awaited<ReturnType<typeof openRecovery>> & {
 *   migrator: import('pg').Pool,
 *   email: string,
 *   clearedText: string,
 *   repeatCommand: string,
 * }} Recovery  `clearedText`: the line of step 4; `repeatCommand`: what to run again after a failed mail
 */

// With a password the reset mail, without one (invited) the invitation again. Inside a mail outcome context, so that
// an SMTP error is visible here; otherwise Better Auth catches that error itself and only logs it.
/**
 * @param {Recovery} recovery
 * @param {string} userId
 */
export async function sendResetOrInvitation({ auth, context, email, repeatCommand }, userId) {
  const credential = await context.internalAdapter.findCredentialAccount(userId);
  const expected = credential === null ? 'invitation' : 'reset';
  const outcome = await runWithMailOutcome(() => auth.api.requestPasswordReset({ body: { email } }), expected);
  if (outcome.failed || outcome.skipped) {
    console.error(`✗ ${email}: the link could not be sent (SMTP). Check SMTP_URL and then run again: ${repeatCommand}`);
    process.exitCode = 1;
    return;
  }
  console.info('✓ link to set a new password sent; once it is set, all sessions expire.');
}

/** A reason to stop that these steps word themselves, so it is safe to print. */
class RecoveryStopped extends Error {}

// Before the second factor is cleared the old password goes. Overwritten, not deleted: without its credential account
// the person would count as invited. Returns the written hash, or null without a password.
/**
 * @param {Recovery} recovery
 * @param {string} userId
 */
async function disablePassword({ auth, context }, userId) {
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
 * @param {import('pg').PoolClient} client  in a transaction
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
 * @param {import('pg').Pool} migrator
 * @param {string} userId
 * @param {string | null} writtenHash
 */
async function clearSecondFactor(migrator, userId, writtenHash) {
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

// The connection is idle during step 2. Without a listener a drop would end the process with a dump of the client.
/** @param {import('pg').Pool} migrator */
export function watchMigrator(migrator) {
  migrator.on('error', (error) => {
    console.error(`migrator connection lost: ${describeError(error)}`);
  });
}

// Every step commits before the next one starts. The second ending catches what began after the first one.
/**
 * @param {Recovery} recovery
 * @param {string} userId
 * @param {{ resetMfa: boolean, resetPassword: boolean }} reset
 * @returns {Promise<boolean>}  false when a step failed; the reset link may then not be sent
 */
export async function recover(recovery, userId, { resetMfa, resetPassword }) {
  const { auth, migrator, email, clearedText } = recovery;
  try {
    const writtenHash = resetMfa && resetPassword ? await disablePassword(recovery, userId) : null;
    if (resetMfa) {
      await clearSecondFactor(migrator, userId, writtenHash);
      await auth.endOpenAccess(userId, null);
      console.info(clearedText);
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
