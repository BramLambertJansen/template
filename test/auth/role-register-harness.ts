import pg from 'pg';
import { required } from './harness.ts';

// Helper for the integration tests of spec rollenregister (ST-16): test roles that are REALLY committed (the test kit and the
// race tests only see them that way), and cleaning them up idempotently. A leftover admin role would break the four existing
// race tests (which count on `admin` as the only admin role), so each file cleans up in `beforeAll` and in `finally`.
//
// Test register of the spec: planner (no admin), eigenaar (admin), toezicht (admin).
export const TEST_ROLES = ['planner', 'eigenaar', 'toezicht'] as const;
export const TEST_BEHEER: Readonly<Record<(typeof TEST_ROLES)[number], boolean>> = {
  planner: false,
  eigenaar: true,
  toezicht: true,
};

// A fixed, counted admin: as long as it exists, every test role with holders can go back to `user` without LAST_ADMIN.
const KEEPER = 'roles-keeper';

export function migratorPool(max = 4): pg.Pool {
  return new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max });
}

export interface AccountOptions {
  // Omitted: no role (like a user without a row in user_roles).
  readonly role?: string;
  // By default with a credential account (counted); false = invited, does not count for the last-admin rule.
  readonly credential?: boolean;
  readonly blocked?: boolean;
  readonly deactivated?: boolean;
}

// An account directly in better_auth (the test is app_migrator, owner of those tables), idempotent on id.
export async function addAccount(pool: pg.Pool, id: string, options: AccountOptions = {}): Promise<void> {
  await pool.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, $1, $2, true)
     on conflict (id) do nothing`,
    [id, `${id}@roles.test`],
  );
  if (options.credential !== false) {
    await pool.query(
      `insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       values ($1, $2, 'credential', $2, 'hash', now(), now()) on conflict (id) do nothing`,
      [`${id}-credential`, id],
    );
  }
  if (options.role !== undefined) await pool.query('select app.assign_role($1, $2)', [id, options.role]);
  if (options.blocked === true)
    await pool.query('update better_auth."user" set blocked_at = now() where id = $1', [id]);
  if (options.deactivated === true) {
    await pool.query('update better_auth."user" set deactivated_at = now() where id = $1', [id]);
  }
}

export async function registerTestRoles(pool: pg.Pool): Promise<void> {
  for (const name of TEST_ROLES) await pool.query('select app.register_role($1, $2)', [name, TEST_BEHEER[name]]);
}

// Idempotent: first puts down a counted admin, brings the holders of the roles back to `user` and removes the roles from
// the register. Roles that do not exist (any more) are skipped.
export async function cleanupTestRoles(pool: pg.Pool, names: readonly string[] = TEST_ROLES): Promise<void> {
  await addAccount(pool, KEEPER, { role: 'admin' });
  const list = [...names];
  const { rows } = await pool.query<{ user_id: string }>('select user_id from public.user_roles where role = any($1)', [
    list,
  ]);
  for (const row of rows) await pool.query("select app.assign_role($1, 'user')", [row.user_id]);
  await pool.query('select app.unregister_role(name) from app.roles where name = any($1)', [list]);
}

// All other holders of an admin role back to `user`: the admins that remain are exactly `keep` (other
// integration tests commit admins too). `keep` must be counted, otherwise the database refuses this with LAST_ADMIN.
export async function onlyCountedBeheer(pool: pg.Pool, keep: readonly string[]): Promise<void> {
  const { rows } = await pool.query<{ user_id: string }>(
    `select ur.user_id from public.user_roles ur join app.roles r on r.name = ur.role
     where r.beheer and ur.user_id <> all($1)`,
    [[...keep]],
  );
  for (const row of rows) await pool.query("select app.assign_role($1, 'user')", [row.user_id]);
}

export async function hasCountedBeheer(pool: pg.Pool): Promise<boolean> {
  const { rows } = await pool.query<{ ok: boolean }>('select app.has_counted_beheer() as ok');
  return rows[0]?.ok === true;
}

let counter = 0;
export function uniqueId(prefix: string): string {
  counter += 1;
  return `${prefix}-${String(Date.now())}-${String(counter)}`;
}

// The error message or code of a rejected promise: a pg error, an AppError or something else.
export function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function codeOf(reason: unknown): string | undefined {
  if (typeof reason === 'object' && reason !== null && 'code' in reason && typeof reason.code === 'string') {
    return reason.code;
  }
  return undefined;
}

// The reason of a rejected promise, or undefined if it succeeded (for Promise.allSettled).
export function reasonOf(result: PromiseSettledResult<unknown>): unknown {
  return result.status === 'rejected' ? result.reason : undefined;
}

export function isLastAdmin(reason: unknown): boolean {
  return messageOf(reason) === 'LAST_ADMIN' || codeOf(reason) === 'LAST_ADMIN';
}
