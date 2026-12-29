// check:migrations (R-DB-07 "Never change a committed migration", framework §10, spec template-update): against the
// point where the branch forked from origin/main a migration may only be added; changing, deleting or renaming fails.
// Every name is `<14 cijfers>_<naam>.sql` and every version number occurs once (dbmate timestamps).
// Order: an added migration is strictly later than the newest version at the fork point, otherwise it runs in production
// after a newer one and on a fresh database before it. When HEAD is on origin/main with a clean worktree, "bestaand" is
// the first parent of HEAD (check afterwards on every commit on main; without a parent no comparison;
// scripts/kit/basis.mjs). When origin/main cannot be read, the check fails: unreadable counts as an error.
// An added migration that locks or loses data in a filled database gives a reason (spec migration-safety,
// scripts/kit/migration-safety.mjs).
// Exception to the order and to those reasons, only in an app: a migration that came with the template or the kit,
// unchanged. Nothing else is exempt. `.claude/gates.json` says where that is read, one source per repository:
// - there, without `onderhoud.repository`, and no birth card in "bestaand": the template ref, same name and content (locally refs/remotes/template/main;
//   when that is missing, the CLI entry fetches the template from `template.repository` in
//   `origin/main:.claude/gates.json`, spec template-repo). A needed template that cannot be read is an error too;
// - absent, in the worktree and in "bestaand": the birth card `.kit/owned.json` of the worktree, same path and value (spec
//   kit-migrations). Nothing is fetched. This proves only "as the card says"; check:kit proves that the card is that of
//   the release, so the two count together;
// - anything else: no exception. A file that only the worktree lacks counts as the template, otherwise one PR could delete
//   it and add a card of its own. A file beside a card in "bestaand" is one that an app from the starter added itself,
//   and it would name a template of its own choice.
// Names and versions that are kept for the kit (spec kit-names, scripts/kit/kit-names.mjs): `reservedVerdict` judges
// the added migrations, with the same exception in an app. Which side a repository is on says "bestaand" alone.
// New tables need a brand entry for a UUID id without a reference. Other columns ending in _id are checked by check:snapshot.
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './basis.mjs';
import { downPart, statements, upPart } from './check-secdef.mjs';
import { isTemplateGates, templateUrl } from './gates-lezen.mjs';
import { CARD, entriesOf, fileValue, objectIn, oneLine, shown } from './kit-card.mjs';
import { reservedLines } from './kit-names.mjs';
import { migrationIdChanges } from './migration-ids.mjs';
import { migrationSafetyLines } from './migration-safety.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

export const DIR = 'db/migrations';
export const BASE = 'refs/remotes/origin/main';
export const NAME = /^(\d{14})_[a-z0-9_]+\.sql$/;
const TEMPLATE_REF = 'refs/remotes/template/main';
const FETCHED_REF = 'refs/check-migrations/template';
const GATES = '.claude/gates.json';
const KIT_IDS = 'scripts/db/kit-ids.json';
const APP_IDS = 'db/ids.json';

/** @typedef {{ status: string, filePath: string }} Change */
/** @typedef {{ errors: string[], templateMissing: boolean }} Verdict `templateOntbreekt`: the template ref was needed and cannot be read. */
/** @typedef {{ existing: string, opMain: boolean, templateRef: string }} Comparison `bestaand`: the commit with the existing migrations. */

/**
 * @param {readonly Change[]} changes from `git diff --name-status --no-renames <afsplitsing>` on db/migrations
 * @param {readonly string[]} files the names in db/migrations now
 * @returns {string[]}
 */
export function migrationLines(changes, files) {
  const changed = changes
    .filter(({ status }) => status !== 'A')
    .map(
      ({ status, filePath }) =>
        `${shown(filePath)}: ${status === 'D' ? 'deleted' : 'changed'}; make a new migration instead (expand/contract)`,
    );
  const sql = files.filter((name) => name.endsWith('.sql'));
  const nameErrors = sql
    .filter((name) => !NAME.test(name))
    .map((name) => `${shown(`${DIR}/${name}`)}: name is not <14 digits>_<name>.sql (dbmate new <name>)`);
  const versions = sql.map((name) => NAME.exec(name)?.[1]).filter((version) => version !== undefined);
  const double = [...new Set(versions.filter((version, i) => versions.indexOf(version) !== i))].map(
    (version) => `version ${version} occurs more than once`,
  );
  return [...changed, ...nameErrors, ...double];
}

// The form of a migration (spec migratiepoorten, deel B): literal messages, in the form
// `db/migrations/<bestand>:<regel>: <wat>; allowed: <vorm> (<R-id>)`.
const DOWN_SQL =
  'SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)';
const DOWN_LIKE =
  'looks like -- migrate:down, but dbmate does not take it for the marker and runs what follows as up; allowed: exactly `-- migrate:down` on its own line (R-DB-07)';
const RLS_OFF =
  'disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)';
const NO_FORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";
const WITHOUT_TRANSACTION =
  'no force row level security in a migration with `transaction:false`; allowed: the exception of R-DB-17 only inside the migration transaction, leave out `transaction:false` (R-DB-17)';
const RETENTION = String.raw`(?:only\s+)?app\.retention`;

/**
 * A statement without strings, with names without quotes, in lower case and with single spaces.
 * @param {string} text
 */
function surface(text) {
  return text
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"((?:[^"]|"")+)"/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * The search text for the forbidden phrases: without comments but with strings and bodies, so dynamic SQL
 * (`execute '…'`, `format(…)`, a nested dollar quote) and text in a string count too (fail-closed, review B1). Only
 * visible ASCII stays; the body markers become spaces.
 * @param {string} text
 */
function searchText(text) {
  return text
    .replace(/[^ -~]/g, ' ')
    .replace(/"((?:[^"]|"")+)"/g, '$1')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

// Strings and quoted names in one pass, so a `'` inside `"t'"` belongs to the name; without backslashes this is how
// Postgres reads them.
const QUOTES = /'(?:[^']|'')*'|"(?:[^"]|"")*"/g;

/**
 * Can the scanners read this raw statement the way Postgres does? Refused (fail-closed): a backslash anywhere (an
 * escape string such as `E'\''` ends a quote elsewhere); a quoted name other than a simple one such as `"app"`
 * (`"t'"` desynchronises the string scanner of `vlak`, which could blank `on conflict`); and outside strings and names
 * a `$` (`t$a$` opens a dollar quote and merges the next statement), a `;` or body marker (a statement merged that
 * way) or an unmatched `'` or `"`. Inside a string a `;`, `$` or `"` is fine.
 * @param {string} raw
 */
function scannerSafe(raw) {
  if (raw.includes('\\')) return false;
  const names = raw.match(QUOTES)?.filter((q) => q.startsWith('"')) ?? [];
  if (!names.every((name) => /^"[A-Za-z_]\w*"$/.test(name))) return false;
  return !/[$;'"\uE001\uE002]/.test(raw.replace(QUOTES, ' '));
}

/**
 * Is a flattened statement the only insert form allowed in the R-DB-17 window:
 * `insert into app.retention [(…)] values (…)`, without `on conflict` and without `select` anywhere? Strings are
 * already blanked by `vlak`; the same words in a dollar-quoted body are refused (fail-closed). The statement
 * scanner (check-secdef.mjs TOKEN) and `vlak` copy only part of Postgres's lexer, so every raw statement with a
 * character that can desynchronise them is refused (fail-closed): see `scannerVeilig`.
 * @param {{ surface: string, raw: string } | undefined} statement
 */
function retentionInsert(statement) {
  if (!statement || !scannerSafe(statement.raw)) return false;
  const text = statement.surface;
  const form = new RegExp(String.raw`^insert into ${RETENTION}(?: ?\([^)]*\))? ?values ?\(`);
  return form.test(text) && !/\bon conflict\b/.test(text) && !/\bselect\b/.test(text);
}

/**
 * Is `no force` at index `i` the exception of R-DB-17: on app.retention, followed by only plain
 * `insert into app.retention [(…)] values (…)` statements (no `on conflict`, no `select`, nothing `scannerVeilig` refuses) and then
 * `force` on app.retention?
 * @param {readonly { surface: string, raw: string }[]} up
 * @param {number} i
 */
function retentionException(up, i) {
  if (!new RegExp(String.raw`^alter table ${RETENTION} no force row level security$`).test(up[i]?.surface ?? ''))
    return false;
  let j = i + 1;
  while (retentionInsert(up[j])) j += 1;
  return new RegExp(String.raw`^alter table ${RETENTION} force row level security$`).test(up[j]?.surface ?? '');
}

// The window of R-DB-17 on the tokens of postgres-tokens.mjs (spec migratiepoorten, rule 5, issue #1304, option 2).
/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {(tokens: readonly Token[], p: number) => number} Step the position after a match, or -1 */
/** @typedef {{ line: number, message: string }} Fault */

/**
 * @param {Token | undefined} token
 * @param {string} word in lower case
 */
function isWord(token, word) {
  return token?.kind === 'word' && token.text.toLowerCase() === word;
}

/** @param {string} word @returns {Step} a word, case-insensitive */
const w = (word) => (tokens, p) => (isWord(tokens[p], word) ? p + 1 : -1);
/** @param {string} what @returns {Step} the word or the quoted name `"wat"` (exact) */
const nameStep = (what) => (tokens, p) =>
  isWord(tokens[p], what) || (tokens[p]?.kind === 'qname' && tokens[p]?.text === `"${what}"`) ? p + 1 : -1;
/** @param {string} char @returns {Step} */
const t = (char) => (tokens, p) => (tokens[p]?.kind === 'char' && tokens[p]?.text === char ? p + 1 : -1);
/** @param {readonly import('./postgres-tokens.mjs').Kind[]} kinds @returns {Step} one token of these kinds */
const fromKind = (kinds) => (tokens, p) => {
  const token = tokens[p];
  return token !== undefined && kinds.includes(token.kind) ? p + 1 : -1;
};
/** @param {Step[]} steps @returns {Step} all in order */
const series =
  (...steps) =>
  (tokens, p) =>
    steps.reduce((q, step) => (q === -1 ? -1 : step(tokens, q)), p);
/** @param {Step[]} steps @returns {Step} the first that matches */
const of =
  (...steps) =>
  (tokens, p) =>
    steps.map((step) => step(tokens, p)).find((q) => q !== -1) ?? -1;
/** @param {Step} step @returns {Step} */
const optional = (step) => (tokens, p) => {
  const q = step(tokens, p);
  return q === -1 ? p : q;
};
/** @param {Step} step @returns {Step} one or more, separated by commas */
const listOf = (step) => (tokens, p) => {
  const further = series(t(','), step);
  let q = step(tokens, p);
  for (let next = q; next !== -1; next = further(tokens, q)) q = next;
  return q;
};

const RET = series(nameStep('app'), t('.'), nameStep('retention'));
const ALTER = series(w('alter'), w('table'), optional(w('only')), RET);
const RLS = series(w('row'), w('level'), w('security'));
const NO_FORCE_FORM = series(ALTER, w('no'), w('force'), RLS);
const FORCE_FORM = series(ALTER, w('force'), RLS);
const LITERAL = of(fromKind(['string']), w('null'), series(w('interval'), fromKind(['string'])));
const COLUMNS = series(t('('), listOf(fromKind(['word', 'qname'])), t(')'));
const ROW = series(t('('), listOf(LITERAL), t(')'));
const INSERT_FORM = series(w('insert'), w('into'), RET, optional(COLUMNS), w('values'), listOf(ROW));

/**
 * @param {Step} form
 * @param {readonly Token[]} statement
 * @returns {boolean} the code tokens of the statement are exactly this shape, and it has no comment at all
 */
function exact(form, statement) {
  const code = statement.filter(({ kind }) => kind !== 'comment');
  return code.length === statement.length && form(code, 0) === code.length;
}

/**
 * The statements as Postgres splits them: the tokens between two `;`, comments included.
 * @param {readonly Token[]} tokens
 * @returns {Token[][]}
 */
function tokenStatements(tokens) {
  /** @type {Token[][]} */
  const out = [[]];
  for (const token of tokens) {
    if (token.kind === 'char' && token.text === ';') out.push([]);
    else out.at(-1)?.push(token);
  }
  return out;
}

/**
 * Is the `no force` statement at `i` the exact window of R-DB-17: from its first code token up to the `;` of the
 * closing `force`, only the allowed shapes and no comment?
 * @param {readonly Token[][]} all
 * @param {number} i
 */
function windowExact(all, i) {
  const first = all[i] ?? [];
  if (!exact(NO_FORCE_FORM, first.slice(first.findIndex(({ kind }) => kind !== 'comment')))) return false;
  let j = i + 1;
  while (exact(INSERT_FORM, all[j] ?? [])) j += 1;
  return exact(FORCE_FORM, all[j] ?? []);
}

/**
 * @param {readonly Token[]} code
 * @param {readonly string[]} words
 * @returns {boolean} the words follow each other directly somewhere in the code tokens
 */
function containsWords(code, words) {
  return code.some((_, p) => words.every((word, k) => isWord(code[p + k], word)));
}

/**
 * @param {readonly Token[]} code
 * @param {RegExp} sentence
 * @returns {boolean} a string, escape string or dollar body contains the phrase (dynamic SQL, fail-closed)
 */
function inContent(code, sentence) {
  return code.some(({ kind, text }) => ['string', 'estring', 'body'].includes(kind) && sentence.test(searchText(text)));
}

/**
 * The rules of rule 5 on one statement as Postgres reads it.
 * @param {readonly Token[][]} all
 * @param {number} i
 * @returns {Fault[]}
 */
function tokenStatementErrors(all, i) {
  const code = (all[i] ?? []).filter(({ kind }) => kind !== 'comment');
  const line = code[0]?.line;
  if (line === undefined) return [];
  if (containsWords(code, ['disable', 'row', 'level', 'security']) || inContent(code, /\bdisable row level security\b/))
    return [{ line, message: RLS_OFF }];
  const error = containsWords(code, ['no', 'force'])
    ? !windowExact(all, i)
    : inContent(code, /\bno force row level security\b/);
  return error ? [{ line, message: NO_FORCE }] : [];
}

/**
 * Rule 5 on the original up text, read by the lexer that follows Postgres. When it cannot read the text to the end, a
 * migration with `force` in it fails as `no force`, else one with `disable` in it as `disable` (fail-closed).
 * @param {string} sql
 * @returns {Fault[]}
 */
function tokenErrors(sql) {
  const up = upPart(sql);
  const { tokens, error } = lexPostgres(up);
  if (error !== null) {
    if (/force/i.test(up)) return [{ line: error, message: NO_FORCE }];
    return /disable/i.test(up) ? [{ line: error, message: RLS_OFF }] : [];
  }
  const all = tokenStatements(tokens);
  return all.flatMap((_, i) => tokenStatementErrors(all, i));
}

/**
 * The rules for the up section: no `disable` and no `no force` outside the exception of R-DB-17. The scanner-based
 * rules and the token-based window both apply; an identical error counts once.
 * @param {string} sql
 * @returns {Fault[]}
 */
function rlsErrors(sql) {
  const up = statements(upPart(sql));
  const flat = up.map(({ text }) => ({ surface: surface(text), raw: text }));
  const withoutTransaction = /^--\s*migrate:up\b[^\n]*\btransaction:false\b/m.test(sql);
  const scanner = up.flatMap(({ line, text: raw }, i) => {
    const text = searchText(raw);
    if (/\bdisable row level security\b/.test(text)) return [{ line, message: RLS_OFF }];
    if (!/\bno force row level security\b/.test(text)) return [];
    if (!retentionException(flat, i)) return [{ line, message: NO_FORCE }];
    return withoutTransaction ? [{ line, message: WITHOUT_TRANSACTION }] : [];
  });
  const seen = new Set();
  return [...scanner, ...tokenErrors(sql)].filter(({ line, message }) => {
    const key = `${String(line)}\0${message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The lines before the down marker that look like it but are none for dbmate, and the first statement after the marker.
 * @param {string} sql
 * @returns {{ line: number, message: string }[]}
 */
function downErrors(sql) {
  // Wider than the marker on purpose: \s and ^ of JavaScript also know the no-break space, \r and U+2028.
  const up = upPart(sql);
  const looksLike = [...up.matchAll(/^[^\S\n]*--+\s*migrate(?:\s*:\s*down|\s+down[^\S\n]*$)/gim)].map(({ index }) => ({
    line: up.slice(0, index).split('\n').length,
    message: DOWN_LIKE,
  }));
  const first = statements(downPart(sql))[0];
  return first === undefined ? looksLike : [...looksLike, { line: first.line, message: DOWN_SQL }];
}

/**
 * The form of every migration (spec migratiepoorten, rules 4 and 5): no SQL after the down marker, no RLS off, no
 * `no force` outside the exception of R-DB-17, and that exception only inside the migration transaction.
 * @param {readonly { name: string, sql: string }[]} files
 * @returns {string[]}
 */
export function migrationFormLines(files) {
  return files.flatMap(({ name, sql }) =>
    [...downErrors(sql), ...rlsErrors(sql)]
      .toSorted((a, b) => a.line - b.line)
      .map(({ line, message }) => `${shown(`${DIR}/${name}`)}:${String(line)}: ${message}`),
  );
}

/**
 * @param {string} root
 * @returns {string[]} the form errors of all migrations in the worktree
 */
function formErrors(root) {
  const dir = path.join(root, DIR);
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .toSorted()
    .map((name) => ({ name, sql: readFileSync(path.join(dir, name), 'utf8') }));
  return migrationFormLines(files);
}

/**
 * @param {string} root
 * @param {readonly string[]} args
 */
function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Like `git`, but undefined when the command fails (a ref or path that does not exist).
 * @param {string} root
 * @param {readonly string[]} args
 */
function gitOf(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return undefined;
  }
}

/**
 * @param {string} root
 * @param {string} commit
 * @returns {Change[]} the changes in db/migrations from `commit` to the worktree
 */
function changesSince(root, commit) {
  const fields = git(root, ['diff', '--name-status', '-z', '--no-renames', commit, '--', DIR]).split('\0');
  /** @type {Change[]} */
  const changes = [];
  for (let i = 0; i + 1 < fields.length; i += 2)
    changes.push({ status: fields[i] ?? '', filePath: fields[i + 1] ?? '' });
  return changes;
}

/**
 * Does `commit` have a folder `.claude` without `gates.json`? A failed read, no `.claude`, or one that is a file,
 * symlink or submodule there is no proof: false.
 * @param {string} root
 * @param {string} commit
 */
function commitLacksGates(root, commit) {
  const paths = (gitOf(root, ['ls-tree', '-z', '--name-only', commit, '--', '.claude/']) ?? '').split('\0');
  return paths.some((file) => file.startsWith('.claude/')) && !paths.includes(GATES);
}

/**
 * Does `commit` have a birth card? A failed read counts as one.
 * @param {string} root
 * @param {string} commit
 */
function commitHasCard(root, commit) {
  return gitOf(root, ['ls-tree', '-z', '--name-only', commit, '--', CARD]) !== '';
}

/**
 * Where an added migration is recognized as one of the template or the kit (spec kit-migrations): in the template ref, on
 * the birth card, or nowhere. The template itself has `onderhoud.repository` (or `maintenance.repository`) in
 * `.claude/gates.json` (an app from the starter has no such line). An unreadable or invalid file, or one with both names
 * of the maintenance key, counts as the template. Both names of another key do not (see scripts/kit/gates-lezen.mjs). With a
 * birth card in `bestaand` the file is no source either: an app from the starter added it.
 * @param {string} root
 * @param {string} existing
 * @returns {'none' | 'templateRef' | 'card'}
 */
function exemptionSource(root, existing) {
  const gates = path.join(root, GATES);
  try {
    const folder = lstatSync(path.join(root, '.claude')).isDirectory();
    if (folder && lstatSync(gates, { throwIfNoEntry: false }) === undefined)
      return commitLacksGates(root, existing) ? 'card' : 'none';
    if (isTemplateGates(readFileSync(gates, 'utf8'), ['onderhoud', 'maintenance'])) return 'none';
    return commitHasCard(root, existing) ? 'none' : 'templateRef';
  } catch {
    return 'none';
  }
}

/**
 * `kitFiles` of the birth card in the worktree, null when the card cannot be read.
 * @param {string} root
 */
function cardKitFiles(root) {
  try {
    return entriesOf(objectIn(readFileSync(path.join(root, CARD), 'utf8'))?.get('kitFiles'));
  } catch {
    return null;
  }
}

/**
 * Is the file in the worktree a regular file with exactly the value of its entry on the card?
 * @param {string} root
 * @param {ReadonlyMap<string, unknown>} kitFiles
 * @param {string} filePath
 */
function asOnCard(root, kitFiles, filePath) {
  // One open file for the check and the read, so both are about the same file.
  let fd;
  try {
    fd = openSync(path.join(root, filePath), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ELOOP') return false; // a symlink
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    return stat.isFile() && kitFiles.get(filePath) === fileValue(readFileSync(fd), (stat.mode & 0o100) !== 0);
  } finally {
    closeSync(fd);
  }
}

/**
 * @param {string} root
 * @param {string} commit
 * @returns {string | undefined} the newest migration version in `commit`, undefined when there is none
 */
function newestVersion(root, commit) {
  const versions = git(root, ['ls-tree', '-z', '--name-only', commit, '--', `${DIR}/`])
    .split('\0')
    .map((filePath) => NAME.exec(path.posix.basename(filePath))?.[1])
    .filter((version) => version !== undefined);
  return versions.toSorted().at(-1);
}

/**
 * Is the migration with the same name and content in the template ref?
 * @param {string} root
 * @param {string} templateRef
 * @param {string} filePath
 */
function inTemplate(root, templateRef, filePath) {
  const blob = gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}:${filePath}`]);
  return blob !== undefined && blob === gitOf(root, ['hash-object', '--', filePath]);
}

/**
 * The selection of the order rule, without the exception for a template migration: the added migrations that are not
 * later than the newest version in `bestaand`. Also used by migratie-volgorde.mjs (the second build of check:snapshot).
 * @param {string} root
 * @param {string} existing the commit with the existing migrations
 * @returns {{ newest: string | undefined, older: string[], added: string[] }} paths; `toegevoegd` is every added
 *   migration, `ouder` the part that is not later than `nieuwste`; both empty when `bestaand` has no migrations
 */
export function addedOlder(root, existing) {
  const newest = newestVersion(root, existing);
  if (newest === undefined) return { newest, older: [], added: [] };
  const added = changesSince(root, existing)
    .filter(({ status }) => status === 'A')
    .map(({ filePath }) => filePath);
  const older = added.filter(
    (filePath) => (NAME.exec(path.posix.basename(filePath))?.[1] ?? '99999999999999') <= newest,
  );
  return { newest, older, added };
}

/**
 * The order rule in an app from the starter: the lines for the older migrations that the birth card does not exempt.
 * @param {string} root
 * @param {readonly string[]} older at least one
 * @param {{ newest: string, opMain: boolean, remedy: string }} context
 * @returns {string[]}
 */
function cardOrderLines(root, older, { newest, opMain, remedy }) {
  const kitFiles = cardKitFiles(root);
  if (kitFiles === null)
    return [
      `the birth card (${CARD}) cannot be read, so it cannot be seen whether ${older.toSorted().map(shown).join(', ')} (not later than the newest existing version ${newest}) comes from the kit; put the card back as the kit release has it, or: ${remedy}`,
    ];
  const repair = opMain
    ? 'it is on main already, so do not change it or put it back: the owner decides'
    : 'put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp';
  return older
    .filter((filePath) => !asOnCard(root, kitFiles, filePath))
    .map((filePath) => {
      const why = kitFiles.has(filePath)
        ? `and this migration of the kit is not as the birth card (${CARD}) has it; ${repair}`
        : `and the birth card (${CARD}) does not have it as a migration of the kit; ${remedy}`;
      return `${shown(filePath)}: the version is not later than the newest existing version ${newest}, ${why}`;
    });
}

/**
 * The order rule: every added migration is strictly later than the newest version in `bestaand`.
 * @param {string} root
 * @param {Comparison} comparison
 * @returns {Verdict}
 */
function order(root, { existing, opMain, templateRef }) {
  const { newest, older: selected } = addedOlder(root, existing);
  if (newest === undefined) return { errors: [], templateMissing: false };
  const remedy = opMain
    ? 'renaming is no longer possible on main, fix it with a new migration'
    : 'give your own migration, not merged yet, a new timestamp (rename the file)';
  let older = selected;
  const source = older.length > 0 ? exemptionSource(root, existing) : 'none';
  if (source === 'card')
    return { errors: cardOrderLines(root, older, { newest, opMain, remedy }), templateMissing: false };
  if (source === 'templateRef') {
    if (gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}^{commit}`]) === undefined) {
      const error = `${templateRef} cannot be read, so it cannot be seen whether ${older.map(shown).join(', ')} (not later than the newest existing version ${newest}) comes unchanged from the template; fetch the template (git fetch template main), or: ${remedy}`;
      return { errors: [error], templateMissing: true };
    }
    older = older.filter((filePath) => !inTemplate(root, templateRef, filePath));
  }
  const errors = older.map(
    (filePath) => `${shown(filePath)}: the version is not later than the newest existing version ${newest}; ${remedy}`,
  );
  return { errors, templateMissing: false };
}

/**
 * @param {string} root
 * @param {string} existing
 * @param {{ includeFirst?: boolean }} [options] include migrations even when the comparison commit has none
 * @returns {string[]} the paths of the added migrations, sorted
 */
function addedMigrations(root, existing, { includeFirst = false } = {}) {
  if (!includeFirst && newestVersion(root, existing) === undefined) return [];
  return changesSince(root, existing)
    .filter(
      ({ status, filePath }) => status === 'A' && path.posix.dirname(filePath) === DIR && filePath.endsWith('.sql'),
    )
    .map(({ filePath }) => filePath)
    .toSorted();
}

/**
 * What is left of the findings in an app once a migration that is unchanged from the template or the kit is taken out.
 * The template ref or the birth card is read only when there is a finding.
 * @param {string} root
 * @param {Pick<Comparison, 'existing' | 'templateRef'>} comparison
 * @param {readonly { filePath: string, errors: string[] }[]} red the migrations with a finding
 * @returns {{ red: readonly { filePath: string, errors: string[] }[], templateMissing: boolean }}
 */
function ownFindings(root, { existing, templateRef }, red) {
  const source = red.length > 0 ? exemptionSource(root, existing) : 'none';
  if (source === 'none') return { red, templateMissing: false };
  if (source === 'card') {
    const kitFiles = cardKitFiles(root) ?? new Map();
    return { red: red.filter(({ filePath }) => !asOnCard(root, kitFiles, filePath)), templateMissing: false };
  }
  if (gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}^{commit}`]) === undefined)
    return { red, templateMissing: true };
  return { red: red.filter(({ filePath }) => !inTemplate(root, templateRef, filePath)), templateMissing: false };
}

/**
 * The safety rules on the added migrations (spec migration-safety). In an app a migration that is unchanged from the
 * template or the kit is exempt.
 * @param {string} root
 * @param {Pick<Comparison, 'existing' | 'templateRef'>} comparison
 * @returns {Verdict}
 */
function safety(root, comparison) {
  const red = addedMigrations(root, comparison.existing)
    .map((filePath) => {
      const file = { name: path.posix.basename(filePath), sql: readFileSync(path.join(root, filePath), 'utf8') };
      return { filePath, errors: migrationSafetyLines([file]) };
    })
    .filter(({ errors }) => errors.length > 0);
  const own = ownFindings(root, comparison, red);
  return { errors: own.red.flatMap(({ errors }) => errors), templateMissing: own.templateMissing };
}

/**
 * The side that the comparison commit puts the repository on (spec kit-names), so no branch chooses it: a birth card,
 * or one that cannot be seen to be absent, makes an app.
 * @param {string} root
 * @param {string} existing
 * @returns {import('./kit-names.mjs').Side}
 */
function sideOf(root, existing) {
  const gates = gitOf(root, ['show', `${existing}:${GATES}`]);
  if (commitHasCard(root, existing) || gates === undefined) return 'app';
  return isTemplateGates(gates, ['onderhoud', 'maintenance']) ? 'kit' : 'app';
}

/**
 * @param {string} root
 * @param {string} file
 * @returns {string[]} the keys of the brand entries, including entries set to null
 */
function brandKeys(root, file) {
  let fd;
  try {
    fd = openSync(path.join(root, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw new Error(`${file}: cannot read ID file`, { cause: error });
  }
  let text;
  try {
    if (!fstatSync(fd).isFile()) throw new Error('expected a regular file');
    text = readFileSync(fd, 'utf8');
  } catch (error) {
    throw new Error(`${file}: cannot read ID file`, { cause: error });
  } finally {
    closeSync(fd);
  }
  const brands = entriesOf(objectIn(text)?.get('brands'));
  if (brands === null || [...brands.values()].some((value) => value !== null && typeof value !== 'string'))
    throw new Error(`${file}: expected a JSON object with a "brands" object of strings or null`);
  return [...brands.keys()];
}

/**
 * Track IDs from added migrations by their current table names and keep the original column locations.
 * @param {string} root
 * @param {readonly string[]} added
 */
function addedIds(root, added) {
  /** @type {Map<string, { key: string, file: string, line: number }>} */
  const ids = new Map();
  for (const file of added) {
    for (const change of migrationIdChanges(readFileSync(path.join(root, file), 'utf8'))) {
      const table = JSON.stringify(change.table);
      const id = ids.get(table);
      ids.delete(table);
      if (change.kind === 'create') {
        ids.set(table, { key: `${change.table.join('.')}.id`, file, line: change.line });
      } else if (change.kind === 'rename' && id !== undefined) {
        ids.set(JSON.stringify(change.to), { ...id, key: `${change.to.join('.')}.id` });
      }
    }
  }
  return ids.values();
}

/** @param {string} root @param {string | undefined} existing */
function idFindings(root, existing) {
  const brands = new Set([...brandKeys(root, KIT_IDS), ...brandKeys(root, APP_IDS)]);
  if (existing === undefined) return [];
  const added = addedMigrations(root, existing, { includeFirst: true });
  const missing = [...addedIds(root, added)].filter(({ key }) => !brands.has(key));
  if (missing.length === 0) return [];
  const fileForBrand = sideOf(root, existing) === 'kit' ? KIT_IDS : APP_IDS;
  return missing.map(
    ({ key, file, line }) =>
      `${shown(file)}:${String(line)}: missing brand entry for ${shown(key)}. Add ${shown(JSON.stringify(key))}: "NaamId" to ${fileForBrand}, or use null and give a reason in the PR`,
  );
}

/**
 * The line that closes the findings of a migration in an app: it may be one of the kit that was changed.
 * @param {string} filePath
 * @param {boolean} opMain
 */
function closingLine(filePath, opMain) {
  const advice = opMain
    ? 'do not change it or put it back: the owner decides'
    : 'put the file and the card back as the kit release has them';
  return `${shown(filePath)}: did a kit release bring this migration? Then ${advice}`;
}

/**
 * What the worktree is compared with. Also used by migratie-volgorde.mjs.
 * @param {string} root
 * @param {string} base
 * @returns {{ split: string, existing: string | undefined, opMain: boolean } | undefined} undefined: no base
 *   (`base` unreadable, no merge-base or a shallow clone). `bestaand`: the commit with the existing migrations and the
 *   point against which changed and deleted are checked; undefined on main for a first commit without a parent.
 */
export function comparisonPoint(root, base) {
  // The shared base (spec gate-basis): the merge-base, or on main with a clean worktree the first parent of HEAD, also
  // on a repeated run of an older main push (lesson #809). That way a commit on main afterwards also checks changed
  // migrations against its parent.
  const { baseRef, opMain, error } = comparisonBase(root, base);
  if (error !== null) return undefined;
  if (baseRef !== null) return { split: baseRef, existing: baseRef, opMain };
  const head = gitOf(root, ['rev-parse', 'HEAD']);
  return head === undefined ? undefined : { split: head, existing: undefined, opMain };
}

/** @param {string} base */
export function baseUnreadable(base) {
  return `${base.replace(/^refs\/remotes\//, '')} cannot be read; fetch it (git fetch origin main) or use fetch-depth: 0 in CI`;
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef] the ref of the template; only read in an app with an older added migration or one
 *   with a safety error
 * @returns {Verdict}
 */
export function migrationVerdict(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  const point = comparisonPoint(root, base);
  if (point === undefined) return { errors: [baseUnreadable(base)], templateMissing: false };
  const { split, existing, opMain } = point;
  const lines = migrationLines(changesSince(root, split), readdirSync(path.join(root, DIR)));
  const ids = idFindings(root, existing);
  if (existing === undefined) return { errors: [...lines, ...ids], templateMissing: false };
  const ordering = order(root, { existing, opMain, templateRef });
  const safe = safety(root, { existing, templateRef });
  return {
    errors: [...lines, ...ordering.errors, ...safe.errors, ...ids],
    templateMissing: ordering.templateMissing || safe.templateMissing,
  };
}

/**
 * The names and versions that are kept for the kit (spec kit-names), judged on the added migrations.
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef]
 * @returns {Verdict}
 */
export function reservedVerdict(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  const { existing, opMain = false } = comparisonPoint(root, base) ?? {};
  const added = existing === undefined ? [] : addedMigrations(root, existing);
  if (existing === undefined || added.length === 0) return { errors: [], templateMissing: false };
  const side = sideOf(root, existing);
  const migrations = added.map((filePath) => ({
    fileName: path.posix.basename(filePath),
    sql: readFileSync(path.join(root, filePath), 'utf8'),
  }));
  const versions = readdirSync(path.join(root, DIR)).flatMap((name) => NAME.exec(name)?.[1] ?? []);
  const red = reservedLines(side, migrations, { onMain: opMain, versions }).map(({ fileName: name, lines }) => ({
    filePath: `${DIR}/${name}`,
    errors: lines,
  }));
  if (side === 'kit') return { errors: red.flatMap(({ errors }) => errors), templateMissing: false };
  const own = ownFindings(root, { existing, templateRef }, red);
  const errors = own.red.flatMap(({ filePath, errors: own }) => [...own, closingLine(filePath, opMain)]);
  return { errors, templateMissing: own.templateMissing };
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef]
 * @returns {string[]}
 */
export function migrationErrors(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  return migrationVerdict(root, base, templateRef).errors;
}

/**
 * The template URL from `origin/main:.claude/gates.json` (spec template-repo AC-8), not from the worktree: that comes
 * from the PR. Missing, unreadable or invalid: undefined.
 */
function trustedTemplateUrl() {
  const gates = gitOf('.', ['show', `${BASE}:.claude/gates.json`]);
  if (gates === undefined) return undefined;
  try {
    return templateUrl(gates);
  } catch {
    return undefined;
  }
}

/**
 * Both verdicts on the repository in the working directory.
 * @param {string} [templateRef]
 * @returns {Verdict}
 */
function cliVerdict(templateRef) {
  const order = migrationVerdict('.', BASE, templateRef);
  const names = reservedVerdict('.', BASE, templateRef);
  return {
    errors: [...order.errors, ...names.errors],
    templateMissing: order.templateMissing || names.templateMissing,
  };
}

/**
 * The verdicts again with the template fetched from `url`; `fouten` with one line more when it cannot be fetched.
 * @param {string} url
 * @param {readonly string[]} errors those without the template
 * @returns {string[]}
 */
function judgeWithFetched(url, errors) {
  try {
    git('.', ['fetch', '--no-tags', '--quiet', url, `+refs/heads/main:${FETCHED_REF}`]);
  } catch {
    return [...errors, `${url} cannot be fetched (private or unreachable)`];
  }
  return cliVerdict(FETCHED_REF).errors;
}

/** The CLI entry: only when the local template ref is needed and missing (as in CI), fetch the template itself. */
function main() {
  let { errors, templateMissing } = cliVerdict();
  if (templateMissing) {
    const url = trustedTemplateUrl();
    if (url === undefined)
      errors = [...errors, `template.repository is missing or invalid in origin/main:.claude/gates.json`];
    else errors = judgeWithFetched(url, errors);
  }
  errors = [...errors, ...formErrors('.')];
  if (errors.length > 0) {
    console.error(`✗ check:migrations\n${errors.map((error) => `  - ${error}`).join('\n')}`);
    process.exit(1);
  }
  console.info(
    `✓ check:migrations: no changed or deleted migrations against origin/main, versions unique, new migrations later than the existing ones, no SQL after migrate:down, RLS nowhere off or unforced outside the form of R-DB-17, no added migration that locks or loses data without a reason (in an app an unchanged migration of the template or the kit is exempt from the order and the reason)`,
  );
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`✗ check:migrations\n  - ${oneLine(error instanceof Error ? error.message : String(error))}`);
    process.exit(1);
  }
}
