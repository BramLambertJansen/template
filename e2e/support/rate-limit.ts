import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { accountPaths } from '../../src/shared/account.ts';
import { createAuth, inviteUser } from '../../src/core/api/auth/index.ts';

// Helper for e2e/rate-limit.spec.ts (spec rate-limit/AC-6), only in the runner (ADR 0044).
function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} ontbreekt (alleen in de runner: pnpm ui:check)`);
  return value;
}

// Invite outside the UI and without mail (sendInvitation does nothing): the first mail to this address then comes from
// "Opnieuw uitnodigen", and the invitation itself does not count towards the rate limit of the admin.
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

export async function createInvitedAccount(): Promise<{ email: string }> {
  const email = `uitgenodigd-${randomUUID().slice(0, 8)}@e2e.test`;
  const { userId } = await inviteUser(auth, { name: 'Nog Niet Actief', email });
  await migrator.query('select app.assign_role($1, $2)', [userId, 'user']);
  return { email };
}

const search = z.object({ messages: z.array(z.object({ ID: z.string() })) });

// The number of mails to this address in Mailpit.
export async function mailCount(email: string): Promise<number> {
  const query = encodeURIComponent(`to:"${email}"`);
  const response = await fetch(`${required('MAILPIT_URL')}/api/v1/search?query=${query}&limit=100`);
  return search.parse(await response.json()).messages.length;
}
