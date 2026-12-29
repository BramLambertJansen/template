import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { secdefFouten, secdefRegels, viewRegels } from '../../scripts/kit/check-secdef.mjs';

// check:secdef (AGENTS.md, framework §6): per violation a fixture in fixtures/secdef that fails, plus a good one that
// is green; the real migrations are green, and without their `owner to app_definer` the check fails (so it really sees
// the functions).
const FIXTURES = 'test/rails/fixtures/secdef';

function fixture(naam: string): string[] {
  return secdefRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

test('good: search_path empty, names with a schema, owner app_definer (also an SQL-standard body)', () => {
  expect(fixture('goed.sql')).toStrictEqual([]);
});

test.each([
  [
    'geen-search-path.sql',
    ["db/migrations/geen-search-path.sql:2: app.is_owner is security definer without `set search_path = ''`"],
  ],
  [
    'verkeerde-search-path.sql',
    [
      "db/migrations/verkeerde-search-path.sql:2: app.a is security definer with search_path public; use `set search_path = ''`",
      "db/migrations/verkeerde-search-path.sql:5: app.b is security definer with search_path pg_catalog, public; use `set search_path = ''`",
      "db/migrations/verkeerde-search-path.sql:8: app.c is security definer with search_path from current; use `set search_path = ''`",
      "db/migrations/verkeerde-search-path.sql:12: app.d is security definer without `set search_path = ''`",
    ],
  ],
  [
    'ongekwalificeerde-naam.sql',
    ['db/migrations/ongekwalificeerde-naam.sql:2: is_owner has no schema; write <schema>.is_owner'],
  ],
  [
    'ongekwalificeerde-tabel.sql',
    [
      'db/migrations/ongekwalificeerde-tabel.sql:2: app.is_admin names user_roles without a schema; write <schema>.user_roles (e.g. public.user_roles)',
      'db/migrations/ongekwalificeerde-tabel.sql:7: app.set_role names user_roles without a schema; write <schema>.user_roles (e.g. public.user_roles)',
      'db/migrations/ongekwalificeerde-tabel.sql:7: app.set_role names "Roles" without a schema; write <schema>."Roles" (e.g. public.user_roles)',
    ],
  ],
  [
    'ongekwalificeerde-functie.sql',
    [
      'db/migrations/ongekwalificeerde-functie.sql:2: app.is_admin calls current_user_id() without a schema; write <schema>.current_user_id() (e.g. app.current_user_id() or pg_catalog.now())',
      'db/migrations/ongekwalificeerde-functie.sql:2: app.is_admin calls now() without a schema; write <schema>.now() (e.g. app.current_user_id() or pg_catalog.now())',
      'db/migrations/ongekwalificeerde-functie.sql:6: app.oud calls now() without a schema; write <schema>.now() (e.g. app.current_user_id() or pg_catalog.now())',
    ],
  ],
  [
    'geen-eigenaar.sql',
    [
      'db/migrations/geen-eigenaar.sql:2: app.is_owner is security definer without owner app_definer; put `alter function app.is_owner(…) owner to app_definer` in the same migration',
    ],
  ],
  [
    'verkeerde-eigenaar.sql',
    [
      'db/migrations/verkeerde-eigenaar.sql:2: app.is_owner is security definer with owner app_migrator; the owner is app_definer',
    ],
  ],
  [
    'overload.sql',
    [
      'db/migrations/overload.sql:6: app.is_owner has an overload: (integer, boolean) next to (text); a security definer function may not have an overload',
    ],
  ],
  [
    'do-blok.sql',
    [
      'db/migrations/do-blok.sql:3: security definer outside a create function or procedure the check reads (e.g. in a do block or dynamic SQL); write an own create function',
      'db/migrations/do-blok.sql:10: security definer outside a create function or procedure the check reads (e.g. in a do block or dynamic SQL); write an own create function',
    ],
  ],
])('%s faalt', (naam, fouten) => {
  expect(fixture(naam)).toStrictEqual(fouten);
});

test('every fixture except goed.sql fails (a new fixture without a test stands out)', () => {
  const bestanden = readdirSync(FIXTURES).filter((naam) => naam.endsWith('.sql'));

  expect(bestanden.filter((naam) => (naam === 'goed.sql') === fixture(naam).length > 0)).toStrictEqual([]);
});

const CREATE = `create function app.f() returns boolean
  language sql stable security definer set search_path = ''
  as $$ select true $$;
alter function app.f() owner to app_definer;
`;

test('create or replace in a later migration keeps the owner; a later other owner fails', () => {
  const replace =
    "create or replace function app.f() returns boolean\n  language sql security definer set search_path = ''\n  as $$ select false $$;\n";

  expect(
    secdefRegels([
      { naam: '1.sql', sql: CREATE },
      { naam: '2.sql', sql: replace },
    ]),
  ).toStrictEqual([]);
  expect(
    secdefRegels([
      { naam: '1.sql', sql: CREATE },
      { naam: '2.sql', sql: 'alter function app.f() owner to app_migrator;\n' },
    ]),
  ).toStrictEqual([
    'db/migrations/2.sql:1: app.f is security definer with owner app_migrator; the owner is app_definer',
  ]);
});

test('setting security definer through alter function fails', () => {
  expect(
    secdefRegels([
      { naam: '1.sql', sql: CREATE },
      { naam: '2.sql', sql: 'alter function app.f() security definer;\n' },
    ]),
  ).toStrictEqual([
    'db/migrations/2.sql:1: app.f is made security definer via alter; set it in create function with search_path',
  ]);
});

test('an overload of a security definer function fails, in both orders and across migrations; after a drop it does not', () => {
  const plain = 'create function app.f(p text) returns boolean language sql return true;\n';
  const plainInt = 'create function app.f(p integer) returns boolean language sql return true;\n';
  const secdef = `create or replace function app.f(p text) returns boolean
  language sql security definer set search_path = ''
  as $$ select true $$;
alter function app.f(text) owner to app_definer;
`;
  const fout =
    'db/migrations/2.sql:1: app.f has an overload: (integer) next to (text); a security definer function may not have an overload';

  expect(
    secdefRegels([
      { naam: '1.sql', sql: CREATE.replace('app.f()', 'app.f(p text)') },
      { naam: '2.sql', sql: plainInt },
    ]),
  ).toStrictEqual([fout]);
  expect(
    secdefRegels([
      { naam: '1.sql', sql: plain + plainInt },
      { naam: '2.sql', sql: secdef },
    ]),
  ).toStrictEqual([
    'db/migrations/2.sql:1: app.f has an overload: (text) next to (integer); a security definer function may not have an overload',
  ]);
  const drop = 'drop function app.f(integer);\n';
  expect(
    secdefRegels([
      { naam: '1.sql', sql: plain + plainInt + drop },
      { naam: '2.sql', sql: secdef },
    ]),
  ).toStrictEqual([]);
});

test('the migrations in db/migrations are green, and without `owner to app_definer` they are not', () => {
  expect(secdefFouten()).toStrictEqual([]);

  const dir = 'db/migrations';
  const zonderEigenaar = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .sort()
    .map((naam) => ({
      naam,
      sql: readFileSync(path.join(dir, naam), 'utf8').replace(/^alter function .* owner to app_definer;$/gm, ''),
    }));

  expect(secdefRegels(zonderEigenaar).map((fout) => fout.split(' is ')[0])).toStrictEqual([
    'db/migrations/20261009194039_user_roles.sql:18: app.is_mfa_admin',
    'db/migrations/20261009194039_user_roles.sql:26: app.assign_role',
    'db/migrations/20261009194039_user_roles.sql:41: app.user_roles_keep_one_admin',
    'db/migrations/20261009195546_assign_role_actor.sql:4: app.assign_role',
    'db/migrations/20261011120000_rate_limits.sql:24: app.consume_rate_limit',
    'db/migrations/20261012200000_account_blocking.sql:18: app.user_roles_keep_one_admin',
    'db/migrations/20261012200000_account_blocking.sql:40: app.set_account_blocked',
    'db/migrations/20261013100000_audit_log.sql:68: app.audit',
    'db/migrations/20261013100000_audit_log.sql:88: app.audit_account_action',
    'db/migrations/20261013100000_audit_log.sql:111: app.assign_role',
    'db/migrations/20261013100000_audit_log.sql:139: app.set_account_blocked',
    'db/migrations/20261019070000_account_audit_idempotency.sql:3: app.set_account_blocked',
    'db/migrations/20261019120000_retention.sql:27: app.retention_cutoff',
    'db/migrations/20261021120000_account_lifecycle.sql:14: app.user_roles_keep_one_admin',
    'db/migrations/20261021120000_account_lifecycle.sql:36: app.set_account_blocked',
    'db/migrations/20261021120000_account_lifecycle.sql:90: app.set_account_deactivated',
    'db/migrations/20261103160000_one_time_use.sql:28: app.claim_one_time_use',
    'db/migrations/20261104160000_integration_switches.sql:28: app.integration_enabled',
    'db/migrations/20261104160000_integration_switches.sql:52: app.set_integration_enabled',
    'db/migrations/20261114120000_roles_register.sql:43: app.has_counted_beheer',
    'db/migrations/20261114120000_roles_register.sql:65: app.assert_roles_registered',
    'db/migrations/20261114120000_roles_register.sql:87: app.roles_keep_one_beheer',
    'db/migrations/20261114120000_roles_register.sql:120: app.register_role',
    'db/migrations/20261114120000_roles_register.sql:136: app.unregister_role',
    'db/migrations/20261114120000_roles_register.sql:157: app.is_mfa_admin',
    'db/migrations/20261114120000_roles_register.sql:171: app.user_roles_keep_one_admin',
    'db/migrations/20261114120000_roles_register.sql:186: app.set_account_blocked',
    'db/migrations/20261114120000_roles_register.sql:230: app.set_account_deactivated',
    'db/migrations/20261126130000_purge_expired.sql:8: app.retention_targets',
    'db/migrations/20261126130000_purge_expired.sql:23: app.purge_expired',
    'db/migrations/20261127120000_files.sql:73: app.enqueue_file_deletion',
    'db/migrations/20261129120000_mail_outbox.sql:57: app.enqueue_mail',
    'db/migrations/20261129120000_mail_outbox.sql:93: app.claim_mail',
    'db/migrations/20261129120000_mail_outbox.sql:136: app.mark_mail_sent',
    'db/migrations/20261129120000_mail_outbox.sql:154: app.mark_mail_failed',
    // CHANGED (spec privacy, part B): new definer function app.export_me.
    'db/migrations/20261201120000_export_me.sql:10: app.export_me',
    // CHANGED (spec privacy, part C): new definer function app.delete_account.
    'db/migrations/20261201130000_delete_account.sql:12: app.delete_account',
    'db/migrations/20261202120000_file_deletion_jobs.sql:13: app.claim_file_deletions',
    'db/migrations/20261202120000_file_deletion_jobs.sql:43: app.finish_file_deletion',
    // CHANGED (spec privacy, part C step 2, privacy/AC-20): app.delete_account replaced with a second check after the lock.
    'db/migrations/20261209120000_delete_account_recheck.sql:10: app.delete_account',
    // CHANGED (spec accountbeheer, accounts/AC-37): new definer function app.audit_second_factor_reset.
    'db/migrations/20261210120000_audit_second_factor_reset.sql:6: app.audit_second_factor_reset',
    // CHANGED (spec rollenregister, AC-18 to AC-22): four functions replaced, with a second actor check after the lock.
    'db/migrations/20261223120000_admin_recheck.sql:10: app.is_mfa_admin',
    'db/migrations/20261223120000_admin_recheck.sql:24: app.set_account_blocked',
    'db/migrations/20261223120000_admin_recheck.sql:72: app.set_account_deactivated',
    'db/migrations/20261223120000_admin_recheck.sql:120: app.assign_role',
    // CHANGED (spec privacy, part D): new definer function app.kit_export_me.
    'db/migrations/20261229120060_kit_export_me.sql:7: app.kit_export_me',
  ]);
});

// Views: a view without security_invoker reads with the rights of its owner, like a definer function.
const VIEW_FIXTURES = 'test/rails/fixtures/secdef-views';

function viewFixture(naam: string): string[] {
  return viewRegels([{ naam, sql: readFileSync(path.join(VIEW_FIXTURES, naam), 'utf8') }]);
}

test('every view fixture except view-goed.sql fails (a new fixture without a test stands out)', () => {
  const bestanden = readdirSync(VIEW_FIXTURES).filter((naam) => naam.endsWith('.sql'));
  expect(bestanden.filter((naam) => (naam === 'view-goed.sql') === viewFixture(naam).length > 0)).toStrictEqual([]);
});

test('view good: definer view with barrier, actor filter, names with a schema and owner; an invoker view needs nothing', () => {
  expect(viewFixture('view-goed.sql')).toStrictEqual([]);
});

test.each([
  [
    'view-zonder-barrier.sql',
    [
      'db/migrations/view-zonder-barrier.sql:1: app.v reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`',
    ],
  ],
  [
    'view-zonder-filter.sql',
    [
      'db/migrations/view-zonder-filter.sql:1: app.v does not filter on the actor: the where calls no function from schema app (e.g. `(select app.is_mfa_admin())`)',
    ],
  ],
  [
    'view-ongekwalificeerd.sql',
    [
      'db/migrations/view-ongekwalificeerd.sql:1: v has no schema; write <schema>.v',
      'db/migrations/view-ongekwalificeerd.sql:1: v names user_roles without a schema; write <schema>.user_roles (e.g. public.user_roles)',
    ],
  ],
  [
    'view-zonder-eigenaar.sql',
    [
      'db/migrations/view-zonder-eigenaar.sql:1: app.v reads with the rights of its owner, but that is not app_definer; put `alter view app.v owner to app_definer` in the same migration',
    ],
  ],
  [
    'view-materialized.sql',
    [
      'db/migrations/view-materialized.sql:1: app.v is a materialized view: no RLS and no actor; use a plain view or table',
    ],
  ],
  [
    'view-invoker-uit.sql',
    [
      'db/migrations/view-invoker-uit.sql:3: app.v changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner app_definer)',
      'db/migrations/view-invoker-uit.sql:4: app.v changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner app_definer)',
    ],
  ],
  [
    'view-alter-opties.sql',
    [
      'db/migrations/view-alter-opties.sql:4: app.v changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner app_definer)',
      'db/migrations/view-alter-opties.sql:5: app.v changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner app_definer)',
    ],
  ],
  [
    'view-opties-quotes.sql',
    [
      'db/migrations/view-opties-quotes.sql:2: app.a reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`',
      'db/migrations/view-opties-quotes.sql:5: app.b reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`',
    ],
  ],
  [
    'view-hernoemen.sql',
    [
      'db/migrations/view-hernoemen.sql:4: app.v is renamed or moved; drop the view and create it again under the new name',
      'db/migrations/view-hernoemen.sql:5: app.v is renamed or moved; drop the view and create it again under the new name',
    ],
  ],
  [
    'view-onbewaakt.sql',
    [1, 4, 5].map(
      (regel) =>
        `db/migrations/view-onbewaakt.sql:${String(regel)}: creates or changes a view (or owner and options) in a place the check does not read (e.g. in a do block or dynamic SQL); write it as its own statement`,
    ),
  ],
  [
    'view-unlogged-materialized.sql',
    [
      'db/migrations/view-unlogged-materialized.sql:1: app.m is a materialized view: no RLS and no actor; use a plain view or table',
    ],
  ],
  [
    'view-drop-meerdere.sql',
    [
      'db/migrations/view-drop-meerdere.sql:4: app.w reads with the rights of its owner, but that is not app_definer; put `alter view app.w owner to app_definer` in the same migration',
    ],
  ],
  [
    'view-optie-in-string.sql',
    [
      'db/migrations/view-optie-in-string.sql:2: app.v reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`',
      'db/migrations/view-optie-in-string.sql:2: app.v does not filter on the actor: the where calls no function from schema app (e.g. `(select app.is_mfa_admin())`)',
      'db/migrations/view-optie-in-string.sql:2: app.v reads with the rights of its owner, but that is not app_definer; put `alter view app.v owner to app_definer` in the same migration',
    ],
  ],
  [
    'view-union.sql',
    [
      'db/migrations/view-union.sql:1: app.v combines selects (union, except or intersect): the check cannot see whether every branch has an actor filter; split the view or use security_invoker',
    ],
  ],
])('view wrong: %s', (naam, verwacht) => {
  expect(viewFixture(naam)).toStrictEqual(verwacht);
});

test('app.accounts in the real migrations is green, and without `owner to app_definer` it is not', () => {
  const dir = 'db/migrations';
  const migraties = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .sort()
    .map((naam) => ({ naam, sql: readFileSync(path.join(dir, naam), 'utf8') }));
  expect(viewRegels(migraties)).toStrictEqual([]);
  const zonderEigenaar = migraties.map(({ naam, sql }) => ({
    naam,
    sql: sql.replace(/^alter view .* owner to app_definer;$/gm, ''),
  }));
  expect(viewRegels(zonderEigenaar).map((fout) => fout.split(' reads ')[0])).toStrictEqual([
    'db/migrations/20261009214212_accounts_view.sql:12: app.accounts',
    'db/migrations/20261012200000_account_blocking.sql:90: app.accounts',
    'db/migrations/20261021120000_account_lifecycle.sql:148: app.accounts',
    'db/migrations/20261129120000_mail_outbox.sql:189: app.accounts',
  ]);
});
