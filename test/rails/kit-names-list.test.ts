import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { isTemplateGates } from '../../scripts/kit/gates-lezen.mjs';
import { definedNames } from '../../scripts/kit/kit-names.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ROOT } from './template-repo-kit';

// Spec kit-names (docs/template/specs/kit-names.md), AC-30 to AC-34: the fixed list against the schema and the
// migrations. The reader of the pg_dump lines is this file's own, never the code under test.

const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

const LIST = unsafeCast<{ names: string[] }>(
  JSON.parse(read('scripts/kit/kit-names.json')),
  'kit-names.json has a list of names',
);

/** AC-31 and AC-34 hold in the template only: an app has names and versions of its own. */
function inTemplateRepository(): boolean {
  try {
    return isTemplateGates(read('.claude/gates.json'), ['onderhoud', 'maintenance']);
  } catch {
    return false;
  }
}

// The 24 migrations of the kit from before the prefix.
const OLD_VERSIONS = [
  '20261009000000',
  '20261009190858',
  '20261009194039',
  '20261009195546',
  '20261009214212',
  '20261011120000',
  '20261012200000',
  '20261013100000',
  '20261019070000',
  '20261019120000',
  '20261021120000',
  '20261103160000',
  '20261104160000',
  '20261114120000',
  '20261126120000',
  '20261126130000',
  '20261127120000',
  '20261129120000',
  '20261201120000',
  '20261201130000',
  '20261202120000',
  '20261209120000',
  '20261210120000',
  '20261223120000',
];

type Found = { names: string[]; table: string };
type Reader = { form: RegExp; name: (match: string[], found: Found) => string | null };

const unquoted = (text: string) => text.replaceAll('"', '');
const inSchemaOf = (table: string, name: string) => `${table.split('.')[0] ?? ''}.${name}`;

// One form of a line of pg_dump each. A name of null only remembers the table for the lines below it.
const READERS: Reader[] = [
  { form: /^CREATE SCHEMA (\S+);$/, name: ([schema = '']) => schema },
  { form: /^CREATE (?:FUNCTION|PROCEDURE|AGGREGATE) ([\w."]+)\(/, name: ([name = '']) => name },
  {
    form: /^CREATE (?:UNLOGGED |FOREIGN )?(?:TABLE|DOMAIN) ([\w."]+)/,
    name: ([name = ''], found) => {
      found.table = name;
      return name;
    },
  },
  { form: /^CREATE (?:MATERIALIZED )?(?:VIEW|SEQUENCE|TYPE|STATISTICS) ([\w."]+)/, name: ([name = '']) => name },
  {
    form: /^CREATE (?:UNIQUE )?INDEX ([\w"]+) ON (?:ONLY )?([\w."]+) /,
    name: ([name = '', table = '']) => inSchemaOf(table, name),
  },
  {
    form: /^CREATE (?:CONSTRAINT )?TRIGGER ([\w"]+) .*? ON ([\w."]+) /,
    name: ([name = '', table = '']) => `${table}.${name}`,
  },
  { form: /^CREATE POLICY ([\w"]+) ON ([\w."]+) /, name: ([name = '', table = '']) => `${table}.${name}` },
  {
    form: /^ALTER TABLE (?:ONLY )?([\w."]+)$/,
    name: ([table = ''], found) => {
      found.table = table;
      return null;
    },
  },
  { form: /^ALTER TABLE [\w."]+ ALTER COLUMN \w+ ADD GENERATED ALWAYS AS IDENTITY \($/, name: () => null },
  { form: /^ +SEQUENCE NAME ([\w."]+)$/, name: ([name = '']) => name },
  { form: /^ +(?:ADD )?CONSTRAINT ([\w"]+) /, name: ([name = ''], found) => `${found.table}.${name}` },
];

const MAKES = /\b(?:CREATE|CONSTRAINT|SEQUENCE NAME|RENAME)\b|^\s*ADD\b/;
const RIGHTS = /^(?:GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)\b/;

/** The lines of a dump outside comments and dollar-quoted bodies. */
function statementLines(dump: string): string[] {
  const lines: string[] = [];
  let quote: string | null = null;
  for (const line of dump.split('\n')) {
    const marks = line.match(/\$\w*\$/g) ?? [];
    if (quote === null && !line.startsWith('--')) lines.push(line);
    else if (quote === null) continue;
    for (const mark of marks) {
      if (quote === null) quote = mark;
      else if (mark === quote) quote = null;
    }
  }
  return lines;
}

/** Every name a pg_dump makes, without better_auth.* and the table of dbmate; throws on a line it cannot read. */
function dumpNames(dump: string): string[] {
  const found: Found = { names: [], table: '' };
  for (const line of statementLines(dump)) {
    const reader = READERS.find(({ form }) => form.test(line));
    if (reader === undefined) {
      if (MAKES.test(line) && !RIGHTS.test(line)) throw new Error(`cannot read this line of the dump: ${line}`);
      continue;
    }
    const name = reader.name((reader.form.exec(line) ?? []).slice(1), found);
    if (name !== null) found.names.push(unquoted(name));
  }
  return found.names
    .filter((name) => !name.startsWith('better_auth.'))
    .filter((name) => !/^public\.schema_migrations(?:\.schema_migrations_pkey)?$/.test(name))
    .sort();
}

test('kit-names/AC-30: the fixed list equals the names in the dump of commit 61bd5668f', () => {
  expect(() => dumpNames('CREATE EXTENSION pgcrypto;')).toThrow(/cannot read/);
  const names = dumpNames(read('test/rails/fixtures/kit-names/schema-61bd5668f.sql'));
  // The number of the spec, so that a reader that misses a form is seen.
  expect(names).toHaveLength(129);

  expect(LIST.names).toStrictEqual(names);
});

test.runIf(inTemplateRepository())(
  'kit-names/AC-31: every name in the schema of now is on the list or has kit_',
  () => {
    const names = dumpNames(read('db/schema.snapshot.sql'));
    const listed = new Set(LIST.names);

    expect(names.length).toBeGreaterThanOrEqual(129);
    expect(names.filter((name) => !listed.has(name) && !name.split('.').at(-1)?.startsWith('kit_'))).toStrictEqual([]);
  },
);

/** What definedNames finds in the 24 migrations. */
function foundInOldMigrations(): Set<string> {
  const files = readdirSync(path.join(ROOT, 'db/migrations')).filter((file) =>
    OLD_VERSIONS.includes(file.slice(0, 14)),
  );
  expect(files).toHaveLength(24);
  return new Set(files.flatMap((file) => definedNames(read(`db/migrations/${file}`)).map(({ name }) => name)));
}

// The names that Postgres made itself: no statement of a migration has them.
const MADE_BY_POSTGRES = [
  // Sequences of an identity column.
  'app.audit_log_id_seq',
  'app.mail_outbox_id_seq',
  // Checks without a name.
  'app.audit_log.audit_log_action_check',
  'app.audit_log.audit_log_details_check',
  'app.audit_log.audit_log_target_id_check',
  'app.audit_log.audit_log_target_type_check',
  'app.integration_switches.integration_switches_name_check',
  'app.mail_outbox.mail_outbox_attempts_check',
  'app.mail_outbox.mail_outbox_check',
  'app.mail_outbox.mail_outbox_check1',
  'app.mail_outbox.mail_outbox_kind_check',
  'app.mail_outbox.mail_outbox_last_error_check',
  'app.rate_limits.rate_limits_hits_check',
  'app.retention.retention_check',
  'app.retention.retention_keep_check',
  'app.retention.retention_purger_check',
  'app.retention.retention_reason_check',
  'app.roles.roles_check',
  'app.roles.roles_name_check',
  // Primary keys, the unique key and foreign keys without a name.
  'app.audit_log.audit_log_pkey',
  'app.file_deletions.file_deletions_pkey',
  'app.integration_switches.integration_switches_pkey',
  'app.mail_outbox.mail_outbox_pkey',
  'app.mail_outbox.mail_outbox_user_id_fkey',
  'app.one_time_use.one_time_use_pkey',
  'app.rate_limits.rate_limits_pkey',
  'app.retention.retention_pkey',
  'app.roles.roles_pkey',
  'public.files.files_owner_id_fkey',
  'public.files.files_pkey',
  'public.files.files_storage_key_key',
  'public.user_roles.user_roles_pkey',
  'public.user_roles.user_roles_user_id_fkey',
];

describe('the reader of the migrations against the list', () => {
  test('kit-names/AC-32: definedNames finds every listed name except the 33 that Postgres made', () => {
    const found = foundInOldMigrations();

    expect(MADE_BY_POSTGRES).toHaveLength(33);
    expect(dumpNames(read('test/rails/fixtures/kit-names/schema-61bd5668f.sql'))).toStrictEqual(
      expect.arrayContaining(MADE_BY_POSTGRES),
    );
    expect(LIST.names.filter((name) => !found.has(name))).toStrictEqual(MADE_BY_POSTGRES.toSorted());
  });

  test('kit-names/AC-33: definedNames finds nothing outside the list but better_auth and one dropped trigger', () => {
    const listed = new Set(LIST.names);
    const outside = [...foundInOldMigrations()].filter((name) => !listed.has(name));

    expect(outside.filter((name) => !name.startsWith('better_auth.'))).toStrictEqual([
      'app.audit_log.audit_log_no_delete',
    ]);
  });
});

test.runIf(inTemplateRepository())('kit-names/AC-34: only the 24 old migrations end below 60', () => {
  const below = readdirSync(path.join(ROOT, 'db/migrations'))
    .filter((file) => file.endsWith('.sql') && !/^\d{12}[6-9]\d_/.test(file))
    .map((file) => file.slice(0, 14))
    .sort();

  expect(below).toStrictEqual(OLD_VERSIONS);
});
