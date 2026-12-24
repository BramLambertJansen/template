// Shared set-up for the tests of spec migration-safety (docs/template/specs/migration-safety.md); not a test itself.
// The messages are copied once from "Reuse and UX" of the spec.

export const WHAT_AND_FORM = {
  index: [
    'create index without concurrently blocks every write to an existing table until the index is built',
    'create index concurrently as the only statement of its own migration, which starts with -- migrate:up transaction:false (Postgres refuses it with 25001 in any other form)',
  ],
  constraint: [
    'this constraint makes Postgres check every row of an existing table while writes wait',
    'check or foreign key: add constraint … not valid, and validate constraint in a later migration; unique or primary key: create unique index concurrently in its own migration, then add constraint … using index; exclude has no safe form and needs a reason; on a new column: add the column first, without the constraint',
  ],
  'drop-or-rename': [
    'dropping or renaming a column or table, also through cascade, loses data or breaks the version that still runs',
    'add the new one, move code and rows, and drop the old one in a later release with a reason',
  ],
  backfill: [
    'changing existing rows in the same migration as a schema change, also a policy, trigger or RLS action, holds its locks until the last row is done',
    'the row change in a migration of its own, with the policy it needs in an earlier one (R-DB-08)',
  ],
  'column-type': [
    'changing a column type can rewrite the whole table while nobody can read it',
    'add a new column, copy the rows in a migration of its own, and drop the old column in a later release with a reason',
  ],
  'not-null': [
    'set not null reads the whole table while nobody can use it',
    'add constraint … check (<column> is not null) not valid, validate constraint in a later migration, then set not null with a reason that names that constraint',
  ],
  'empty-table': [
    'truncate, or delete without where, removes every row',
    'delete with a where, in a migration of its own',
  ],
  'dynamic-sql': [
    'do, prepare, execute, or a call of a function made here that runs create, alter, drop, truncate or execute, hides SQL from this check',
    'the statements written out in the migration',
  ],
  'column-rewrite': [
    'this new column makes Postgres rewrite the whole table while nobody can read it, or this check cannot tell',
    'add the column without a default, then alter column … set default, and fill the existing rows in a migration of its own; free defaults are a literal, now() and current_timestamp; serial and generated need a reason',
  ],
} as const;

export type Rule = keyof typeof WHAT_AND_FORM;

const BAD_REASON =
  'this unsafe-ok covers nothing; allowed: -- unsafe-ok(<rule>): <reason> directly above a statement that breaks that rule, with <rule> one of index, constraint, drop-or-rename, backfill, column-type, not-null, empty-table, dynamic-sql, column-rewrite (R-DB-07)';
const UNREADABLE =
  'the check cannot read this migration; allowed: every quote and comment closed, and no mention of standard_conforming_strings or backslash_quote (R-DB-07)';

/** What an expected error is about: a rule, a bad reason or an unreadable file. */
export type Kind = Rule | 'bad-reason' | 'unreadable';
/** Kind and line number. */
export type Expected = readonly [Kind, number];

function message(kind: Kind): string {
  if (kind === 'bad-reason') return BAD_REASON;
  if (kind === 'unreadable') return UNREADABLE;
  const [what, form] = WHAT_AND_FORM[kind];
  return `${what}; allowed: ${form}, or a reason directly above the statement: -- unsafe-ok(${kind}): <reason> (R-DB-07)`;
}

export function errorLine(file: string, [kind, line]: Expected): string {
  return `db/migrations/${file}:${String(line)}: ${message(kind)}`;
}

export const FILE = '20300101000000_m.sql';

/** The expected error lines of one file, sorted: the spec fixes no order. */
export function expected(errors: readonly Expected[], file = FILE): string[] {
  return errors.map((error) => errorLine(file, error)).toSorted();
}

/** An up section with three leading lines, so the first line of `body` is line 4 (`FIRST`). */
export function up(...body: string[]): string {
  return ['-- migrate:up', '-- a leading comment', '', ...body].join('\n');
}

export const FIRST = 4;
