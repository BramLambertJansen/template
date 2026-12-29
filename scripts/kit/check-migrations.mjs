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
import { vergelijkingsbasis } from './basis.mjs';
import { downDeel, statements, upDeel } from './check-secdef.mjs';
import { isTemplateGates, templateUrl } from './gates-lezen.mjs';
import { CARD, entriesOf, fileValue, objectIn, oneLine, shown } from './kit-card.mjs';
import { reservedLines } from './kit-names.mjs';
import { migrationIdChanges } from './migration-ids.mjs';
import { migrationSafetyLines } from './migration-safety.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

export const DIR = 'db/migrations';
export const BASE = 'refs/remotes/origin/main';
export const NAAM = /^(\d{14})_[a-z0-9_]+\.sql$/;
const TEMPLATE_REF = 'refs/remotes/template/main';
const OPGEHAALDE_REF = 'refs/check-migrations/template';
const GATES = '.claude/gates.json';
const KIT_IDS = 'scripts/db/kit-ids.json';
const APP_IDS = 'db/ids.json';

/** @typedef {{ status: string, pad: string }} Wijziging */
/** @typedef {{ fouten: string[], templateOntbreekt: boolean }} Oordeel `templateOntbreekt`: the template ref was needed and cannot be read. */
/** @typedef {{ bestaand: string, opMain: boolean, templateRef: string }} Vergelijking `bestaand`: the commit with the existing migrations. */

/**
 * @param {readonly Wijziging[]} wijzigingen from `git diff --name-status --no-renames <afsplitsing>` on db/migrations
 * @param {readonly string[]} bestanden the names in db/migrations now
 * @returns {string[]}
 */
export function migratieRegels(wijzigingen, bestanden) {
  const gewijzigd = wijzigingen
    .filter(({ status }) => status !== 'A')
    .map(
      ({ status, pad }) =>
        `${shown(pad)}: ${status === 'D' ? 'deleted' : 'changed'}; make a new migration instead (expand/contract)`,
    );
  const sql = bestanden.filter((naam) => naam.endsWith('.sql'));
  const naamFouten = sql
    .filter((naam) => !NAAM.test(naam))
    .map((naam) => `${shown(`${DIR}/${naam}`)}: name is not <14 digits>_<name>.sql (dbmate new <name>)`);
  const versies = sql.map((naam) => NAAM.exec(naam)?.[1]).filter((versie) => versie !== undefined);
  const dubbel = [...new Set(versies.filter((versie, i) => versies.indexOf(versie) !== i))].map(
    (versie) => `version ${versie} occurs more than once`,
  );
  return [...gewijzigd, ...naamFouten, ...dubbel];
}

// The form of a migration (spec migratiepoorten, deel B): literal messages, in the form
// `db/migrations/<bestand>:<regel>: <wat>; allowed: <vorm> (<R-id>)`.
const DOWN_SQL =
  'SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)';
const DOWN_LIKE =
  'looks like -- migrate:down, but dbmate does not take it for the marker and runs what follows as up; allowed: exactly `-- migrate:down` on its own line (R-DB-07)';
const RLS_UIT =
  'disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)';
const NO_FORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";
const ZONDER_TRANSACTIE =
  'no force row level security in a migration with `transaction:false`; allowed: the exception of R-DB-17 only inside the migration transaction, leave out `transaction:false` (R-DB-17)';
const RETENTION = String.raw`(?:only\s+)?app\.retention`;

/**
 * A statement without strings, with names without quotes, in lower case and with single spaces.
 * @param {string} tekst
 */
function vlak(tekst) {
  return tekst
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
 * @param {string} tekst
 */
function zoektekst(tekst) {
  return tekst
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
 * @param {string} ruw
 */
function scannerVeilig(ruw) {
  if (ruw.includes('\\')) return false;
  const namen = ruw.match(QUOTES)?.filter((q) => q.startsWith('"')) ?? [];
  if (!namen.every((naam) => /^"[A-Za-z_]\w*"$/.test(naam))) return false;
  return !/[$;'"\uE001\uE002]/.test(ruw.replace(QUOTES, ' '));
}

/**
 * Is a flattened statement the only insert form allowed in the R-DB-17 window:
 * `insert into app.retention [(…)] values (…)`, without `on conflict` and without `select` anywhere? Strings are
 * already blanked by `vlak`; the same words in a dollar-quoted body are refused (fail-closed). The statement
 * scanner (check-secdef.mjs TOKEN) and `vlak` copy only part of Postgres's lexer, so every raw statement with a
 * character that can desynchronise them is refused (fail-closed): see `scannerVeilig`.
 * @param {{ vlak: string, ruw: string } | undefined} statement
 */
function retentionInsert(statement) {
  if (!statement || !scannerVeilig(statement.ruw)) return false;
  const tekst = statement.vlak;
  const vorm = new RegExp(String.raw`^insert into ${RETENTION}(?: ?\([^)]*\))? ?values ?\(`);
  return vorm.test(tekst) && !/\bon conflict\b/.test(tekst) && !/\bselect\b/.test(tekst);
}

/**
 * Is `no force` at index `i` the exception of R-DB-17: on app.retention, followed by only plain
 * `insert into app.retention [(…)] values (…)` statements (no `on conflict`, no `select`, nothing `scannerVeilig` refuses) and then
 * `force` on app.retention?
 * @param {readonly { vlak: string, ruw: string }[]} up
 * @param {number} i
 */
function retentionUitzondering(up, i) {
  if (!new RegExp(String.raw`^alter table ${RETENTION} no force row level security$`).test(up[i]?.vlak ?? ''))
    return false;
  let j = i + 1;
  while (retentionInsert(up[j])) j += 1;
  return new RegExp(String.raw`^alter table ${RETENTION} force row level security$`).test(up[j]?.vlak ?? '');
}

// The window of R-DB-17 on the tokens of postgres-tokens.mjs (spec migratiepoorten, rule 5, issue #1304, option 2).
/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {(tokens: readonly Token[], p: number) => number} Stap the position after a match, or -1 */
/** @typedef {{ regel: number, melding: string }} Fout */

/**
 * @param {Token | undefined} token
 * @param {string} woord in lower case
 */
function isWoord(token, woord) {
  return token?.soort === 'word' && token.tekst.toLowerCase() === woord;
}

/** @param {string} woord @returns {Stap} a word, case-insensitive */
const w = (woord) => (tokens, p) => (isWoord(tokens[p], woord) ? p + 1 : -1);
/** @param {string} wat @returns {Stap} the word or the quoted name `"wat"` (exact) */
const naamStap = (wat) => (tokens, p) =>
  isWoord(tokens[p], wat) || (tokens[p]?.soort === 'qname' && tokens[p]?.tekst === `"${wat}"`) ? p + 1 : -1;
/** @param {string} teken @returns {Stap} */
const t = (teken) => (tokens, p) => (tokens[p]?.soort === 'char' && tokens[p]?.tekst === teken ? p + 1 : -1);
/** @param {readonly import('./postgres-tokens.mjs').Soort[]} soorten @returns {Stap} one token of these kinds */
const vanSoort = (soorten) => (tokens, p) => {
  const token = tokens[p];
  return token !== undefined && soorten.includes(token.soort) ? p + 1 : -1;
};
/** @param {Stap[]} stappen @returns {Stap} all in order */
const reeks =
  (...stappen) =>
  (tokens, p) =>
    stappen.reduce((q, stap) => (q === -1 ? -1 : stap(tokens, q)), p);
/** @param {Stap[]} stappen @returns {Stap} the first that matches */
const of =
  (...stappen) =>
  (tokens, p) =>
    stappen.map((stap) => stap(tokens, p)).find((q) => q !== -1) ?? -1;
/** @param {Stap} stap @returns {Stap} */
const optioneel = (stap) => (tokens, p) => {
  const q = stap(tokens, p);
  return q === -1 ? p : q;
};
/** @param {Stap} stap @returns {Stap} one or more, separated by commas */
const lijstVan = (stap) => (tokens, p) => {
  const verder = reeks(t(','), stap);
  let q = stap(tokens, p);
  for (let volgende = q; volgende !== -1; volgende = verder(tokens, q)) q = volgende;
  return q;
};

const RET = reeks(naamStap('app'), t('.'), naamStap('retention'));
const ALTER = reeks(w('alter'), w('table'), optioneel(w('only')), RET);
const RLS = reeks(w('row'), w('level'), w('security'));
const NO_FORCE_VORM = reeks(ALTER, w('no'), w('force'), RLS);
const FORCE_VORM = reeks(ALTER, w('force'), RLS);
const LETTERLIJK = of(vanSoort(['string']), w('null'), reeks(w('interval'), vanSoort(['string'])));
const KOLOMMEN = reeks(t('('), lijstVan(vanSoort(['word', 'qname'])), t(')'));
const RIJ = reeks(t('('), lijstVan(LETTERLIJK), t(')'));
const INSERT_VORM = reeks(w('insert'), w('into'), RET, optioneel(KOLOMMEN), w('values'), lijstVan(RIJ));

/**
 * @param {Stap} vorm
 * @param {readonly Token[]} statement
 * @returns {boolean} the code tokens of the statement are exactly this shape, and it has no comment at all
 */
function precies(vorm, statement) {
  const code = statement.filter(({ soort }) => soort !== 'comment');
  return code.length === statement.length && vorm(code, 0) === code.length;
}

/**
 * The statements as Postgres splits them: the tokens between two `;`, comments included.
 * @param {readonly Token[]} tokens
 * @returns {Token[][]}
 */
function tokenStatements(tokens) {
  /** @type {Token[][]} */
  const uit = [[]];
  for (const token of tokens) {
    if (token.soort === 'char' && token.tekst === ';') uit.push([]);
    else uit.at(-1)?.push(token);
  }
  return uit;
}

/**
 * Is the `no force` statement at `i` the exact window of R-DB-17: from its first code token up to the `;` of the
 * closing `force`, only the allowed shapes and no comment?
 * @param {readonly Token[][]} alle
 * @param {number} i
 */
function vensterExact(alle, i) {
  const eerste = alle[i] ?? [];
  if (!precies(NO_FORCE_VORM, eerste.slice(eerste.findIndex(({ soort }) => soort !== 'comment')))) return false;
  let j = i + 1;
  while (precies(INSERT_VORM, alle[j] ?? [])) j += 1;
  return precies(FORCE_VORM, alle[j] ?? []);
}

/**
 * @param {readonly Token[]} code
 * @param {readonly string[]} woorden
 * @returns {boolean} the words follow each other directly somewhere in the code tokens
 */
function bevatWoorden(code, woorden) {
  return code.some((_, p) => woorden.every((woord, k) => isWoord(code[p + k], woord)));
}

/**
 * @param {readonly Token[]} code
 * @param {RegExp} zin
 * @returns {boolean} a string, escape string or dollar body contains the phrase (dynamic SQL, fail-closed)
 */
function inInhoud(code, zin) {
  return code.some(({ soort, tekst }) => ['string', 'estring', 'body'].includes(soort) && zin.test(zoektekst(tekst)));
}

/**
 * The rules of rule 5 on one statement as Postgres reads it.
 * @param {readonly Token[][]} alle
 * @param {number} i
 * @returns {Fout[]}
 */
function tokenStatementFouten(alle, i) {
  const code = (alle[i] ?? []).filter(({ soort }) => soort !== 'comment');
  const regel = code[0]?.regel;
  if (regel === undefined) return [];
  if (bevatWoorden(code, ['disable', 'row', 'level', 'security']) || inInhoud(code, /\bdisable row level security\b/))
    return [{ regel, melding: RLS_UIT }];
  const fout = bevatWoorden(code, ['no', 'force'])
    ? !vensterExact(alle, i)
    : inInhoud(code, /\bno force row level security\b/);
  return fout ? [{ regel, melding: NO_FORCE }] : [];
}

/**
 * Rule 5 on the original up text, read by the lexer that follows Postgres. When it cannot read the text to the end, a
 * migration with `force` in it fails as `no force`, else one with `disable` in it as `disable` (fail-closed).
 * @param {string} sql
 * @returns {Fout[]}
 */
function tokenFouten(sql) {
  const up = upDeel(sql);
  const { tokens, fout } = lexPostgres(up);
  if (fout !== null) {
    if (/force/i.test(up)) return [{ regel: fout, melding: NO_FORCE }];
    return /disable/i.test(up) ? [{ regel: fout, melding: RLS_UIT }] : [];
  }
  const alle = tokenStatements(tokens);
  return alle.flatMap((_, i) => tokenStatementFouten(alle, i));
}

/**
 * The rules for the up section: no `disable` and no `no force` outside the exception of R-DB-17. The scanner-based
 * rules and the token-based window both apply; an identical error counts once.
 * @param {string} sql
 * @returns {Fout[]}
 */
function rlsFouten(sql) {
  const up = statements(upDeel(sql));
  const vlakke = up.map(({ tekst }) => ({ vlak: vlak(tekst), ruw: tekst }));
  const zonderTransactie = /^--\s*migrate:up\b[^\n]*\btransaction:false\b/m.test(sql);
  const scanner = up.flatMap(({ regel, tekst: ruw }, i) => {
    const tekst = zoektekst(ruw);
    if (/\bdisable row level security\b/.test(tekst)) return [{ regel, melding: RLS_UIT }];
    if (!/\bno force row level security\b/.test(tekst)) return [];
    if (!retentionUitzondering(vlakke, i)) return [{ regel, melding: NO_FORCE }];
    return zonderTransactie ? [{ regel, melding: ZONDER_TRANSACTIE }] : [];
  });
  const gezien = new Set();
  return [...scanner, ...tokenFouten(sql)].filter(({ regel, melding }) => {
    const sleutel = `${String(regel)}\0${melding}`;
    if (gezien.has(sleutel)) return false;
    gezien.add(sleutel);
    return true;
  });
}

/**
 * The lines before the down marker that look like it but are none for dbmate, and the first statement after the marker.
 * @param {string} sql
 * @returns {{ regel: number, melding: string }[]}
 */
function downFouten(sql) {
  // Wider than the marker on purpose: \s and ^ of JavaScript also know the no-break space, \r and U+2028.
  const up = upDeel(sql);
  const lijkt = [...up.matchAll(/^[^\S\n]*--+\s*migrate(?:\s*:\s*down|\s+down[^\S\n]*$)/gim)].map(({ index }) => ({
    regel: up.slice(0, index).split('\n').length,
    melding: DOWN_LIKE,
  }));
  const eerste = statements(downDeel(sql))[0];
  return eerste === undefined ? lijkt : [...lijkt, { regel: eerste.regel, melding: DOWN_SQL }];
}

/**
 * The form of every migration (spec migratiepoorten, rules 4 and 5): no SQL after the down marker, no RLS off, no
 * `no force` outside the exception of R-DB-17, and that exception only inside the migration transaction.
 * @param {readonly { naam: string, sql: string }[]} bestanden
 * @returns {string[]}
 */
export function migratieVormRegels(bestanden) {
  return bestanden.flatMap(({ naam, sql }) =>
    [...downFouten(sql), ...rlsFouten(sql)]
      .toSorted((a, b) => a.regel - b.regel)
      .map(({ regel, melding }) => `${shown(`${DIR}/${naam}`)}:${String(regel)}: ${melding}`),
  );
}

/**
 * @param {string} root
 * @returns {string[]} the form errors of all migrations in the worktree
 */
function vormFouten(root) {
  const dir = path.join(root, DIR);
  const bestanden = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .toSorted()
    .map((naam) => ({ naam, sql: readFileSync(path.join(dir, naam), 'utf8') }));
  return migratieVormRegels(bestanden);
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
 * @returns {Wijziging[]} the changes in db/migrations from `commit` to the worktree
 */
function wijzigingenSinds(root, commit) {
  const velden = git(root, ['diff', '--name-status', '-z', '--no-renames', commit, '--', DIR]).split('\0');
  /** @type {Wijziging[]} */
  const wijzigingen = [];
  for (let i = 0; i + 1 < velden.length; i += 2)
    wijzigingen.push({ status: velden[i] ?? '', pad: velden[i + 1] ?? '' });
  return wijzigingen;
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
 * @param {string} bestaand
 * @returns {'none' | 'templateRef' | 'card'}
 */
function exemptionSource(root, bestaand) {
  const gates = path.join(root, GATES);
  try {
    const folder = lstatSync(path.join(root, '.claude')).isDirectory();
    if (folder && lstatSync(gates, { throwIfNoEntry: false }) === undefined)
      return commitLacksGates(root, bestaand) ? 'card' : 'none';
    if (isTemplateGates(readFileSync(gates, 'utf8'), ['onderhoud', 'maintenance'])) return 'none';
    return commitHasCard(root, bestaand) ? 'none' : 'templateRef';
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
 * @param {string} pad
 */
function asOnCard(root, kitFiles, pad) {
  // One open file for the check and the read, so both are about the same file.
  let fd;
  try {
    fd = openSync(path.join(root, pad), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ELOOP') return false; // a symlink
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    return stat.isFile() && kitFiles.get(pad) === fileValue(readFileSync(fd), (stat.mode & 0o100) !== 0);
  } finally {
    closeSync(fd);
  }
}

/**
 * @param {string} root
 * @param {string} commit
 * @returns {string | undefined} the newest migration version in `commit`, undefined when there is none
 */
function nieuwsteVersie(root, commit) {
  const versies = git(root, ['ls-tree', '-z', '--name-only', commit, '--', `${DIR}/`])
    .split('\0')
    .map((pad) => NAAM.exec(path.posix.basename(pad))?.[1])
    .filter((versie) => versie !== undefined);
  return versies.toSorted().at(-1);
}

/**
 * Is the migration with the same name and content in the template ref?
 * @param {string} root
 * @param {string} templateRef
 * @param {string} pad
 */
function inTemplate(root, templateRef, pad) {
  const blob = gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}:${pad}`]);
  return blob !== undefined && blob === gitOf(root, ['hash-object', '--', pad]);
}

/**
 * The selection of the order rule, without the exception for a template migration: the added migrations that are not
 * later than the newest version in `bestaand`. Also used by migratie-volgorde.mjs (the second build of check:snapshot).
 * @param {string} root
 * @param {string} bestaand the commit with the existing migrations
 * @returns {{ nieuwste: string | undefined, ouder: string[], toegevoegd: string[] }} paths; `toegevoegd` is every added
 *   migration, `ouder` the part that is not later than `nieuwste`; both empty when `bestaand` has no migrations
 */
export function ouderToegevoegd(root, bestaand) {
  const nieuwste = nieuwsteVersie(root, bestaand);
  if (nieuwste === undefined) return { nieuwste, ouder: [], toegevoegd: [] };
  const toegevoegd = wijzigingenSinds(root, bestaand)
    .filter(({ status }) => status === 'A')
    .map(({ pad }) => pad);
  const ouder = toegevoegd.filter((pad) => (NAAM.exec(path.posix.basename(pad))?.[1] ?? '99999999999999') <= nieuwste);
  return { nieuwste, ouder, toegevoegd };
}

/**
 * The order rule in an app from the starter: the lines for the older migrations that the birth card does not exempt.
 * @param {string} root
 * @param {readonly string[]} ouder at least one
 * @param {{ nieuwste: string, opMain: boolean, herstel: string }} context
 * @returns {string[]}
 */
function cardOrderLines(root, ouder, { nieuwste, opMain, herstel }) {
  const kitFiles = cardKitFiles(root);
  if (kitFiles === null)
    return [
      `the birth card (${CARD}) cannot be read, so it cannot be seen whether ${ouder.toSorted().map(shown).join(', ')} (not later than the newest existing version ${nieuwste}) comes from the kit; put the card back as the kit release has it, or: ${herstel}`,
    ];
  const repair = opMain
    ? 'it is on main already, so do not change it or put it back: the owner decides'
    : 'put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp';
  return ouder
    .filter((pad) => !asOnCard(root, kitFiles, pad))
    .map((pad) => {
      const why = kitFiles.has(pad)
        ? `and this migration of the kit is not as the birth card (${CARD}) has it; ${repair}`
        : `and the birth card (${CARD}) does not have it as a migration of the kit; ${herstel}`;
      return `${shown(pad)}: the version is not later than the newest existing version ${nieuwste}, ${why}`;
    });
}

/**
 * The order rule: every added migration is strictly later than the newest version in `bestaand`.
 * @param {string} root
 * @param {Vergelijking} vergelijking
 * @returns {Oordeel}
 */
function volgorde(root, { bestaand, opMain, templateRef }) {
  const { nieuwste, ouder: geselecteerd } = ouderToegevoegd(root, bestaand);
  if (nieuwste === undefined) return { fouten: [], templateOntbreekt: false };
  const herstel = opMain
    ? 'renaming is no longer possible on main, fix it with a new migration'
    : 'give your own migration, not merged yet, a new timestamp (rename the file)';
  let ouder = geselecteerd;
  const source = ouder.length > 0 ? exemptionSource(root, bestaand) : 'none';
  if (source === 'card')
    return { fouten: cardOrderLines(root, ouder, { nieuwste, opMain, herstel }), templateOntbreekt: false };
  if (source === 'templateRef') {
    if (gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}^{commit}`]) === undefined) {
      const fout = `${templateRef} cannot be read, so it cannot be seen whether ${ouder.map(shown).join(', ')} (not later than the newest existing version ${nieuwste}) comes unchanged from the template; fetch the template (git fetch template main), or: ${herstel}`;
      return { fouten: [fout], templateOntbreekt: true };
    }
    ouder = ouder.filter((pad) => !inTemplate(root, templateRef, pad));
  }
  const fouten = ouder.map(
    (pad) => `${shown(pad)}: the version is not later than the newest existing version ${nieuwste}; ${herstel}`,
  );
  return { fouten, templateOntbreekt: false };
}

/**
 * @param {string} root
 * @param {string} bestaand
 * @param {{ includeFirst?: boolean }} [options] include migrations even when the comparison commit has none
 * @returns {string[]} the paths of the added migrations, sorted
 */
function addedMigrations(root, bestaand, { includeFirst = false } = {}) {
  if (!includeFirst && nieuwsteVersie(root, bestaand) === undefined) return [];
  return wijzigingenSinds(root, bestaand)
    .filter(({ status, pad }) => status === 'A' && path.posix.dirname(pad) === DIR && pad.endsWith('.sql'))
    .map(({ pad }) => pad)
    .toSorted();
}

/**
 * What is left of the findings in an app once a migration that is unchanged from the template or the kit is taken out.
 * The template ref or the birth card is read only when there is a finding.
 * @param {string} root
 * @param {Pick<Vergelijking, 'bestaand' | 'templateRef'>} vergelijking
 * @param {readonly { pad: string, fouten: string[] }[]} rood the migrations with a finding
 * @returns {{ rood: readonly { pad: string, fouten: string[] }[], templateOntbreekt: boolean }}
 */
function ownFindings(root, { bestaand, templateRef }, rood) {
  const source = rood.length > 0 ? exemptionSource(root, bestaand) : 'none';
  if (source === 'none') return { rood, templateOntbreekt: false };
  if (source === 'card') {
    const kitFiles = cardKitFiles(root) ?? new Map();
    return { rood: rood.filter(({ pad }) => !asOnCard(root, kitFiles, pad)), templateOntbreekt: false };
  }
  if (gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}^{commit}`]) === undefined)
    return { rood, templateOntbreekt: true };
  return { rood: rood.filter(({ pad }) => !inTemplate(root, templateRef, pad)), templateOntbreekt: false };
}

/**
 * The safety rules on the added migrations (spec migration-safety). In an app a migration that is unchanged from the
 * template or the kit is exempt.
 * @param {string} root
 * @param {Pick<Vergelijking, 'bestaand' | 'templateRef'>} vergelijking
 * @returns {Oordeel}
 */
function veiligheid(root, vergelijking) {
  const rood = addedMigrations(root, vergelijking.bestaand)
    .map((pad) => {
      const bestand = { naam: path.posix.basename(pad), sql: readFileSync(path.join(root, pad), 'utf8') };
      return { pad, fouten: migrationSafetyLines([bestand]) };
    })
    .filter(({ fouten }) => fouten.length > 0);
  const own = ownFindings(root, vergelijking, rood);
  return { fouten: own.rood.flatMap(({ fouten }) => fouten), templateOntbreekt: own.templateOntbreekt };
}

/**
 * The side that the comparison commit puts the repository on (spec kit-names), so no branch chooses it: a birth card,
 * or one that cannot be seen to be absent, makes an app.
 * @param {string} root
 * @param {string} bestaand
 * @returns {import('./kit-names.mjs').Side}
 */
function sideOf(root, bestaand) {
  const gates = gitOf(root, ['show', `${bestaand}:${GATES}`]);
  if (commitHasCard(root, bestaand) || gates === undefined) return 'app';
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

/** @param {string} root @param {string | undefined} bestaand */
function idFindings(root, bestaand) {
  const brands = new Set([...brandKeys(root, KIT_IDS), ...brandKeys(root, APP_IDS)]);
  if (bestaand === undefined) return [];
  const added = addedMigrations(root, bestaand, { includeFirst: true });
  const missing = [...addedIds(root, added)].filter(({ key }) => !brands.has(key));
  if (missing.length === 0) return [];
  const fileForBrand = sideOf(root, bestaand) === 'kit' ? KIT_IDS : APP_IDS;
  return missing.map(
    ({ key, file, line }) =>
      `${shown(file)}:${String(line)}: missing brand entry for ${shown(key)}. Add ${shown(JSON.stringify(key))}: "NaamId" to ${fileForBrand}, or use null and give a reason in the PR`,
  );
}

/**
 * The line that closes the findings of a migration in an app: it may be one of the kit that was changed.
 * @param {string} pad
 * @param {boolean} opMain
 */
function closingLine(pad, opMain) {
  const advice = opMain
    ? 'do not change it or put it back: the owner decides'
    : 'put the file and the card back as the kit release has them';
  return `${shown(pad)}: did a kit release bring this migration? Then ${advice}`;
}

/**
 * What the worktree is compared with. Also used by migratie-volgorde.mjs.
 * @param {string} root
 * @param {string} base
 * @returns {{ afsplitsing: string, bestaand: string | undefined, opMain: boolean } | undefined} undefined: no base
 *   (`base` unreadable, no merge-base or a shallow clone). `bestaand`: the commit with the existing migrations and the
 *   point against which changed and deleted are checked; undefined on main for a first commit without a parent.
 */
export function vergelijkingspunt(root, base) {
  // The shared base (spec gate-basis): the merge-base, or on main with a clean worktree the first parent of HEAD, also
  // on a repeated run of an older main push (lesson #809). That way a commit on main afterwards also checks changed
  // migrations against its parent.
  const { basis, opMain, fout } = vergelijkingsbasis(root, base);
  if (fout !== null) return undefined;
  if (basis !== null) return { afsplitsing: basis, bestaand: basis, opMain };
  const head = gitOf(root, ['rev-parse', 'HEAD']);
  return head === undefined ? undefined : { afsplitsing: head, bestaand: undefined, opMain };
}

/** @param {string} base */
export function baseOnleesbaar(base) {
  return `${base.replace(/^refs\/remotes\//, '')} cannot be read; fetch it (git fetch origin main) or use fetch-depth: 0 in CI`;
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef] the ref of the template; only read in an app with an older added migration or one
 *   with a safety error
 * @returns {Oordeel}
 */
export function migratieOordeel(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  const punt = vergelijkingspunt(root, base);
  if (punt === undefined) return { fouten: [baseOnleesbaar(base)], templateOntbreekt: false };
  const { afsplitsing, bestaand, opMain } = punt;
  const regels = migratieRegels(wijzigingenSinds(root, afsplitsing), readdirSync(path.join(root, DIR)));
  const ids = idFindings(root, bestaand);
  if (bestaand === undefined) return { fouten: [...regels, ...ids], templateOntbreekt: false };
  const orde = volgorde(root, { bestaand, opMain, templateRef });
  const veilig = veiligheid(root, { bestaand, templateRef });
  return {
    fouten: [...regels, ...orde.fouten, ...veilig.fouten, ...ids],
    templateOntbreekt: orde.templateOntbreekt || veilig.templateOntbreekt,
  };
}

/**
 * The names and versions that are kept for the kit (spec kit-names), judged on the added migrations.
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef]
 * @returns {Oordeel}
 */
export function reservedVerdict(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  const { bestaand, opMain = false } = vergelijkingspunt(root, base) ?? {};
  const added = bestaand === undefined ? [] : addedMigrations(root, bestaand);
  if (bestaand === undefined || added.length === 0) return { fouten: [], templateOntbreekt: false };
  const side = sideOf(root, bestaand);
  const migrations = added.map((pad) => ({
    naam: path.posix.basename(pad),
    sql: readFileSync(path.join(root, pad), 'utf8'),
  }));
  const versions = readdirSync(path.join(root, DIR)).flatMap((naam) => NAAM.exec(naam)?.[1] ?? []);
  const rood = reservedLines(side, migrations, { onMain: opMain, versions }).map(({ naam, lines }) => ({
    pad: `${DIR}/${naam}`,
    fouten: lines,
  }));
  if (side === 'kit') return { fouten: rood.flatMap(({ fouten }) => fouten), templateOntbreekt: false };
  const own = ownFindings(root, { bestaand, templateRef }, rood);
  const fouten = own.rood.flatMap(({ pad, fouten: eigen }) => [...eigen, closingLine(pad, opMain)]);
  return { fouten, templateOntbreekt: own.templateOntbreekt };
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef]
 * @returns {string[]}
 */
export function migratieFouten(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  return migratieOordeel(root, base, templateRef).fouten;
}

/**
 * The template URL from `origin/main:.claude/gates.json` (spec template-repo AC-8), not from the worktree: that comes
 * from the PR. Missing, unreadable or invalid: undefined.
 */
function vertrouwdeTemplateUrl() {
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
 * @returns {Oordeel}
 */
function cliVerdict(templateRef) {
  const order = migratieOordeel('.', BASE, templateRef);
  const names = reservedVerdict('.', BASE, templateRef);
  return {
    fouten: [...order.fouten, ...names.fouten],
    templateOntbreekt: order.templateOntbreekt || names.templateOntbreekt,
  };
}

/**
 * The verdicts again with the template fetched from `url`; `fouten` with one line more when it cannot be fetched.
 * @param {string} url
 * @param {readonly string[]} fouten those without the template
 * @returns {string[]}
 */
function judgeWithFetched(url, fouten) {
  try {
    git('.', ['fetch', '--no-tags', '--quiet', url, `+refs/heads/main:${OPGEHAALDE_REF}`]);
  } catch {
    return [...fouten, `${url} cannot be fetched (private or unreachable)`];
  }
  return cliVerdict(OPGEHAALDE_REF).fouten;
}

/** The CLI entry: only when the local template ref is needed and missing (as in CI), fetch the template itself. */
function main() {
  let { fouten, templateOntbreekt } = cliVerdict();
  if (templateOntbreekt) {
    const url = vertrouwdeTemplateUrl();
    if (url === undefined)
      fouten = [...fouten, `template.repository is missing or invalid in origin/main:.claude/gates.json`];
    else fouten = judgeWithFetched(url, fouten);
  }
  fouten = [...fouten, ...vormFouten('.')];
  if (fouten.length > 0) {
    console.error(`✗ check:migrations\n${fouten.map((fout) => `  - ${fout}`).join('\n')}`);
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
