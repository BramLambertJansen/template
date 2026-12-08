// Local seed (spec accountbeheer, spec rollenregister): a fixed account per role of the registry (src/shared/roles.ts), every
// admin role with the fixed TOTP secret. A role without a row in app.roles fails here on the foreign key (23503). Idempotent; runs in `pnpm dev`
// after the migrations and via `pnpm db:seed`. Refuses outside APP_ENV=local or against a non-local database.
import pg from 'pg';
import { createAuth } from '../src/core/api/auth/index.ts';
import { ensureAccount } from '../src/core/api/dev/ensure-account.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from '../src/core/api/dev/seed-accounts.ts';
import { SEED_ACCOUNTS } from '../src/api/dev/seed-accounts.ts';
import { roles } from '../src/shared/roles.ts';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** @param {string} name */
function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} ontbreekt (.env.local)`);
  return value;
}

const authUrl = required('AUTH_DATABASE_URL');
const migratorUrl = required('MIGRATOR_DATABASE_URL');
if (process.env['APP_ENV'] !== 'local')
  throw new Error(`seed weigert: APP_ENV is '${String(process.env['APP_ENV'])}', alleen 'local'`);
for (const url of [authUrl, migratorUrl]) {
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host)) throw new Error(`seed weigert: database op '${host}' is niet lokaal`);
}

const auth = createAuth({
  origin: required('APP_ORIGIN'),
  secret: required('AUTH_SECRET'),
  databaseUrl: authUrl,
  sendInvitation: async () => undefined,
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
