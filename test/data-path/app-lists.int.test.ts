import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { required } from '../auth/harness.ts';

// Spec kit-app-parts, PR 2: a kit pgTAP file, run on the migrated database with the app row file in place of its `\ir`
// line. The rows of a case go after the rows of the app, so an app with own rows stays green. Setup SQL goes directly
// after `begin;`, so the `rollback` at the end of the kit file removes it.
const TESTS = path.join(import.meta.dirname, '../../db/tests');
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await pool.end();
});

const ROW_FILES = {
  functions: 'app/functions.psql',
  security: 'app/security.psql',
  purge_expired: 'app/purge.psql',
} as const;
type KitFile = keyof typeof ROW_FILES;
type Case = { rows?: string; setup?: string };

/** The source with each `\ir` line replaced by that file, as psql reads it (relative to the including file). */
function expand(file: string, added: { rowFile: string; rows: string }): string {
  return readFileSync(file, 'utf8').replace(/^[ \t]*\\ir[ \t]+(\S+)[ \t]*$/gm, (_line, target: string) => {
    const content = expand(path.join(path.dirname(file), target), added);
    return target === added.rowFile ? `${content}\n${added.rows}\n` : content;
  });
}

const results = z.array(
  z.object({
    fields: z.array(z.object({ name: z.string() })),
    rows: z.array(z.record(z.string(), z.unknown())),
  }),
);
const sqlError = z.object({ message: z.string(), code: z.string().optional(), column: z.string().optional() });
type Outcome = { error: z.infer<typeof sqlError> | undefined; notOk: string[]; finish: string[] };

async function run(kitFile: KitFile, { rows = '', setup = '' }: Case = {}): Promise<Outcome> {
  const file = path.join(TESTS, `${kitFile}.sql`);
  const rowFile = ROW_FILES[kitFile];
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim());
  expect(lines, `db/tests/${kitFile}.sql reads ${rowFile}`).toContain(`\\ir ${rowFile}`);
  const script = expand(file, { rowFile, rows }).replace(/^begin;$/m, () => `begin;\n${setup}`);

  const client = await pool.connect();
  try {
    const answer: unknown = await client.query(script);
    const sets = results.parse(answer);
    const strings = (set: (typeof sets)[number]) =>
      set.rows.flatMap((row) => Object.values(row).filter((value) => typeof value === 'string'));
    return {
      error: undefined,
      notOk: sets.flatMap(strings).filter((value) => value.startsWith('not ok')),
      finish: sets.filter((set) => set.fields[0]?.name === 'finish').flatMap(strings),
    };
  } catch (error) {
    return { error: sqlError.parse(error), notOk: [], finish: [] };
  } finally {
    await client.query('rollback');
    client.release();
  }
}

const GREEN: Outcome = { error: undefined, notOk: [], finish: [] };

/** The file runs to the end and a failing assert names `name`. */
function expectFailingAssert(outcome: Outcome, name: string): void {
  expect(outcome.error).toBeUndefined();
  expect(outcome.notOk.join('\n')).toContain(name);
}

describe('functions.sql with app rows', () => {
  const OWN_JOB = `create function app.al_job() returns integer language sql return 1;
revoke all on function app.al_job() from public;
grant execute on function app.al_job() to app_jobs;`;

  test('kit-app-parts/AC-22: an own job function with its row passes; without the row the failure names it', async () => {
    const withRow = await run('functions', {
      setup: OWN_JOB,
      rows: "insert into app_catalogus values ('app.al_job()', 'job', 'probe');",
    });
    expect(withRow).toStrictEqual(GREEN);

    expectFailingAssert(await run('functions', { setup: OWN_JOB }), 'app.al_job()');
  });

  test.each(['client', 'intern'])(
    'kit-app-parts/AC-24: an app row for a kit function with class %s fails an assert with its name',
    async (routeClass) => {
      const rows = `insert into app_catalogus values ('app.audit(text, text, text, jsonb)', '${routeClass}', 'probe');`;

      expectFailingAssert(await run('functions', { rows }), 'app.audit(text, text, text, jsonb)');
    },
  );

  // The function does not look at the actor, so only a filled reason lets it pass as a client function.
  const OWN_CLIENT = `create function app.al_open() returns integer language sql return 1;
revoke all on function app.al_open() from public;
grant execute on function app.al_open() to app_authenticated;`;

  test.each(['', '   '])('kit-app-parts/AC-61: the blank reason "%s" is no reason', async (reason) => {
    const rows = `insert into app_catalogus values ('app.al_open()', 'client', '${reason}');`;

    expectFailingAssert(await run('functions', { setup: OWN_CLIENT, rows }), 'app.al_open()');
  });

  test('kit-app-parts/AC-61: a filled reason lets the client function pass', async () => {
    const rows = "insert into app_catalogus values ('app.al_open()', 'client', 'probe');";

    expect(await run('functions', { setup: OWN_CLIENT, rows })).toStrictEqual(GREEN);
  });

  const KIT_GRANT = 'grant execute on function app.audit(text, text, text, jsonb) to app_jobs;';

  test.each([
    ['without an app row', ''],
    ['with an app row', "insert into app_catalogus values ('app.audit(text, text, text, jsonb)', 'job', 'probe');"],
  ])(
    'kit-app-parts/AC-47: app_jobs may not run the kit function app.audit, %s: the grant check names it',
    async (_label, rows) => {
      const outcome = await run('functions', { setup: KIT_GRANT, rows });

      expectFailingAssert(outcome, 'app.audit(text, text, text, jsonb) (client): app_jobs');
    },
  );
});

describe('purge_expired.sql with app rows', () => {
  // Other integration tests leave expired rows; the kit file counts its own.
  const NO_EXPIRED_ROWS = `set local role app_jobs;
select app.purge_expired('app.rate_limits', 1000);
select app.purge_expired('app.audit_log', 1000);
select app.purge_expired('app.mail_outbox', 1000);
reset role;`;
  const OWN_PERIOD = `${NO_EXPIRED_ROWS}
create table public.al_notes (id integer primary key, created_at timestamptz not null default now());
alter table app.retention no force row level security;
insert into app.retention values ('public.al_notes', 'created_at', interval '1 year', 'app', 'probe');
alter table app.retention force row level security;`;
  const purgeRow = (table: string) => `insert into app_purge values ('${table}');`;

  test('kit-app-parts/AC-23: an own table with a period passes with its row; without it the failure names it', async () => {
    const withRow = await run('purge_expired', { setup: OWN_PERIOD, rows: purgeRow('public.al_notes') });
    expect(withRow).toStrictEqual(GREEN);

    expectFailingAssert(await run('purge_expired', { setup: OWN_PERIOD }), 'public.al_notes');
  });

  test('kit-app-parts/AC-23: a row for a table without a period fails with the table name', async () => {
    const setup = `${NO_EXPIRED_ROWS}\ncreate table public.al_plain (id integer primary key);`;

    expectFailingAssert(await run('purge_expired', { setup, rows: purgeRow('public.al_plain') }), 'public.al_plain');
  });

  // An own table with a period, written in another form than format('%I.%I') gives: the refusal names that text.
  test.each(['PUBLIC.al_notes', 'public."al_notes"', ' public.al_notes'])(
    'kit-app-parts/AC-55: a purge row written as %s for an own table is refused',
    async (table) => {
      const outcome = await run('purge_expired', { setup: OWN_PERIOD, rows: purgeRow(table) });

      expect(outcome.error).toBeUndefined();
      expect(outcome.notOk.join('\n')).toContain('db/tests/app/purge.psql names only own tables');
      expect(outcome.notOk.join('\n')).toContain(table.trim().replaceAll('"', ''));
    },
  );

  // The exact comparisons of the file name every kit table; the refusal names only the refused one. So the assert that is
  // looked for names the table and not app.audit_log.
  const refusal = (outcome: Outcome, table: string) =>
    outcome.notOk.filter((line) => line.includes(table) && !line.includes('app.audit_log'));

  const ROLES_WITH_PERIOD = `alter table app.retention no force row level security;
update app.retention set time_column = 'created_at', keep = interval '1 year' where table_name = 'public.user_roles'::regclass;
alter table app.retention force row level security;
grant delete on public.user_roles to app_definer;`;

  test.each([
    ['public.files', ''],
    ['PUBLIC.Files', ''],
    ['public.user_roles', ROLES_WITH_PERIOD],
  ])('kit-app-parts/AC-55: a purge row for the kit table %s fails with its name', async (table, extra) => {
    const setup = `${NO_EXPIRED_ROWS}\n${extra}`;

    const outcome = await run('purge_expired', { setup, rows: purgeRow(table) });

    expect(outcome.error).toBeUndefined();
    expect(refusal(outcome, table), outcome.notOk.join('\n')).not.toStrictEqual([]);
  });
});

const owner = (table: string) => `insert into app_owner_uitzonderingen values ('${table}', 'probe');`;
const predicate = (table: string, policy: string) =>
  `insert into app_predicaat_uitzonderingen values ('${table}', '${policy}', 'probe');`;
const grant = (table: string, privilege: string) =>
  `insert into app_grant_allowlist values ('${table}', 'app_authenticated', '${privilege}', 'probe');`;

describe('security.sql with app rows', () => {
  test.each([
    ['app_owner_uitzonderingen', 'public.user_roles', owner('public.user_roles')],
    ['app_owner_uitzonderingen', 'public.files', owner('public.files')],
    ['app_predicaat_uitzonderingen', 'public.user_roles', predicate('public.user_roles', 'user_roles_select_own')],
    ['app_predicaat_uitzonderingen', 'public.files', predicate('public.files', 'files_select_own')],
    ['app_grant_allowlist', 'public.user_roles', grant('public.user_roles', 'SELECT')],
    ['app_grant_allowlist', 'public.files', grant('public.files', 'SELECT')],
  ])('kit-app-parts/AC-25: a row in %s for the kit table %s fails with the table name', async (_list, table, rows) => {
    expectFailingAssert(await run('security', { rows }), table);
  });

  test('kit-app-parts/AC-25: a refused allowlist row does not let a grant on a kit table through', async () => {
    const outcome = await run('security', {
      setup: 'grant insert on public.user_roles to app_authenticated;',
      rows: grant('public.user_roles', 'INSERT'),
    });

    expectFailingAssert(outcome, 'public.user_roles: app_authenticated has INSERT, not on the allowlist');
  });

  test.each([
    ['app_owner_uitzonderingen', 'tabel', "insert into app_owner_uitzonderingen values (null, 'probe');"],
    [
      'app_predicaat_uitzonderingen',
      'tabel',
      "insert into app_predicaat_uitzonderingen values (null, 'al_open', 'probe');",
    ],
    [
      'app_predicaat_uitzonderingen',
      'policy',
      "insert into app_predicaat_uitzonderingen values ('public.al_own', null, 'probe');",
    ],
    ['app_grant_allowlist', 'tabel', "insert into app_grant_allowlist values (null, 'api_user', 'SELECT', 'probe');"],
    [
      'app_grant_allowlist',
      'rol',
      "insert into app_grant_allowlist values ('public.al_own', null, 'SELECT', 'probe');",
    ],
    [
      'app_grant_allowlist',
      'recht',
      "insert into app_grant_allowlist values ('public.al_own', 'api_user', null, 'probe');",
    ],
  ])('kit-app-parts/AC-50: a null in %s column %s makes security.sql fail', async (_list, column, rows) => {
    const setup = 'create table public.al_own (id integer primary key);';

    const outcome = await run('security', { setup, rows });

    expect(outcome.error).toMatchObject({ code: '23502', column });
  });

  // Per list two violations of the same kind; the row excepts the first one only.
  const rlsTable = (table: string, policy: string) =>
    `create table ${table} (id integer primary key);
alter table ${table} enable row level security;
create policy ${policy} on ${table} for select to app_authenticated using (true);`;

  test.each([
    {
      list: 'app_owner_uitzonderingen',
      first: 'create table app.al_owner_a (id integer primary key, user_id text);',
      second: 'create table app.al_owner_b (id integer primary key, user_id text);',
      rows: owner('app.al_owner_a'),
      excepted: 'app.al_owner_a.user_id: owner-shaped column',
      other: 'app.al_owner_b.user_id: owner-shaped column',
    },
    {
      list: 'app_predicaat_uitzonderingen',
      first: rlsTable('public.al_policy', 'al_open_a'),
      second: 'create policy al_open_b on public.al_policy for select to app_authenticated using (true);',
      rows: predicate('public.al_policy', 'al_open_a'),
      excepted: 'public.al_policy: al_open_a: using (true)',
      other: 'public.al_policy: al_open_b: using (true)',
    },
    {
      list: 'app_grant_allowlist',
      first: `create table public.al_grant (id integer primary key);
grant select on public.al_grant to app_authenticated;`,
      second: 'grant delete on public.al_grant to app_authenticated;',
      rows: grant('public.al_grant', 'SELECT'),
      excepted: 'public.al_grant: app_authenticated has SELECT',
      other: 'public.al_grant: app_authenticated has DELETE',
    },
  ])(
    'kit-app-parts/AC-26: a row in $list for an own table lets exactly that exception through',
    async ({ first, second, rows, excepted, other }) => {
      expectFailingAssert(await run('security', { setup: first }), excepted);
      expect(await run('security', { setup: first, rows })).toStrictEqual(GREEN);

      const outcome = await run('security', { setup: `${first}\n${second}`, rows });
      expectFailingAssert(outcome, other);
      expect(outcome.notOk.join('\n')).not.toContain(excepted);
    },
  );
});
