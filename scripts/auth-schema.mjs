// Generates the SQL for the tables of Better Auth from exactly the options of src/core/api/auth (framework §6: "auth generate",
// never "auth migrate"). Without a database: a fake pool answers "empty schema", so that getMigrations sees everything as new.
// Usage: node scripts/auth-schema.mjs > db/migrations/<tijdstempel>_better_auth.sql (then check and commit).
// test/auth/auth.int.test.ts proves against the real database that nothing is left to migrate after the migrations.
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
import { createAuthOptions } from '../src/core/api/auth/options.ts';
import { accountPaths } from '../src/shared/account.ts';

const emptyResult = { rows: [], rowCount: 0, command: 'SELECT', fields: [] };
const client = { query: async () => emptyResult, release: () => undefined };
// A real pg.Pool without a connection: connect and query return an empty result.
const pool = Object.assign(new pg.Pool(), { connect: async () => client, query: async () => emptyResult });

const options = createAuthOptions(
  {
    origin: 'http://localhost:5173',
    secret: 'x'.repeat(32),
    paths: accountPaths,
    sendInvitation: async () => undefined,
    // This process handles no sign-in (it only reads the schema), so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  },
  pool,
  pool,
);
const { compileMigrations, toBeCreated, toBeAdded } = await getMigrations(options);
if (toBeAdded.length > 0) throw new Error('unexpected: adding columns to an empty schema');
console.info(`-- migrate:up
-- Tables of Better Auth ${'1.7.30'} (ADR 0041, 0043), generated with scripts/auth-schema.mjs. Runs as app_migrator.
-- Grants: default privileges from the baseline give auth_service DML on schema better_auth.
set local search_path = better_auth;

${(await compileMigrations()).trim()}

-- Template: session_strength only 'password' or 'mfa', default 'password' (framework §6, ADR 0043).
alter table "session" alter column "session_strength" set default 'password';
alter table "session" add constraint "session_strength_check" check ("session_strength" in ('password', 'mfa'));

-- dbmate writes schema_migrations in the same transaction, without a schema name: without a reset it ends up in better_auth.
reset search_path;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).`);
console.error(`tables: ${toBeCreated.map((table) => table.table).join(', ')}`);
