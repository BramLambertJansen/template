// Local seed (spec accountbeheer, spec rollenregister): a fixed account per role of the registry (src/shared/roles.ts), every
// admin role with the fixed TOTP secret. A role without a row in app.roles fails here on the foreign key (23503). Idempotent; runs in `pnpm dev`
// after the migrations and via `pnpm db:seed`. Refuses outside APP_ENV=local or against a non-local database.
import pg from 'pg';
import { createAuth } from '../src/core/api/auth/index.ts';
import { ensureAccount } from '../src/core/api/dev/ensure-account.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from '../src/core/api/dev/seed-accounts.ts';
import { SEED_ACCOUNTS } from '../src/api/dev/seed-accounts.ts';
import { accountPaths } from '../src/shared/account.ts';
import { roles } from '../src/shared/roles.ts';
import { guardDatabase } from './db/database-guard.mjs';

/** @param {string} name */
function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing (.env.local)`);
  return value;
}

if (process.env['APP_ENV'] !== 'local')
  throw new Error(`seed refuses: APP_ENV is '${String(process.env['APP_ENV'])}', only 'local'`);
await guardDatabase({
  script: 'seed',
  urls: {
    AUTH_DATABASE_URL: process.env['AUTH_DATABASE_URL'],
    MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'],
  },
  allow: 'local',
  person: false,
});
const authUrl = required('AUTH_DATABASE_URL');
const migratorUrl = required('MIGRATOR_DATABASE_URL');

const auth = createAuth({
  origin: required('APP_ORIGIN'),
  secret: required('AUTH_SECRET'),
  databaseUrl: authUrl,
  paths: accountPaths,
  sendInvitation: async () => undefined,
  // This process handles no sign-in (it creates accounts), so the policy is never asked.
  loginRequiresMfa: () => Promise.resolve(false),
});
const migrator = new pg.Pool({ connectionString: migratorUrl, max: 1 });

try {
  for (const [role, account] of Object.entries(SEED_ACCOUNTS)) {
    const { userId } = await ensureAccount(auth, {
      email: account.email,
      name: account.name,
      password: SEED_DEMO_WACHTWOORD,
      ...(roles.isBeheer(role) ? { totpSecret: SEED_ADMIN_TOTP_SLEUTEL } : {}),
    });
    await migrator.query('select app.assign_role($1, $2)', [userId, role]);
    console.info(`✓ ${account.email} (${role})`);
  }
} finally {
  await migrator.end();
}
// The pool of Better Auth lives in createAuth and would keep the process open.
process.exit(process.exitCode ?? 0);
