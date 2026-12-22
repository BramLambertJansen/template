// check-policies (AGENTS.md "per policy a pgTAP test by name", framework §6): every RLS policy in the database has in
// db/tests/*.sql an assert whose description starts with the policy name ('<naam>: …'). The list of policies comes from
// pg_policies of the migrated test database (test/datapad/policies.int.test.ts, in pnpm test:db).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { statements, zonderBodies } from './check-secdef.mjs';

// Spec migratiepoorten, rule 10: only a string literal in a real assert counts. A statement that calls one of these
// functions does not count (a fixed exclusion list; every other call does count).
const GEEN_ASSERT = /\b(?:pass|skip|todo|diag)\s*\(/i;
/**
 * The statements of a pgTAP source that count as an assert: without comments, without bodies, and not pass/skip/todo/diag.
 * @param {string} bron
 * @returns {string[]}
 */
function assertTekst(bron) {
  return statements(bron)
    .map(({ tekst }) => zonderBodies(tekst))
    .filter((tekst) => !GEEN_ASSERT.test(tekst.replace(/'(?:[^']|'')*'/g, "''")));
}

/**
 * Policies without an assert that names them.
 * @param {readonly string[]} policies
 * @param {readonly string[]} testSources the text of the pgTAP files
 * @returns {string[]}
 */
export function policiesZonderTest(policies, testSources) {
  const asserts = testSources.flatMap(assertTekst);
  return policies.filter((name) => !asserts.some((tekst) => tekst.includes(`'${name}: `)));
}

/**
 * The pgTAP files with their name.
 * @param {string} [root]
 * @returns {{ naam: string, tekst: string }[]}
 */
function pgTapBestanden(root = '.') {
  const dir = path.join(root, 'db/tests');
  return readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => ({ naam: file, tekst: readFileSync(path.join(dir, file), 'utf8') }));
}

/** @param {string} [root] */
export function pgTapBronnen(root = '.') {
  return pgTapBestanden(root).map(({ tekst }) => tekst);
}

// pgTAP form (R-TEST-05, spec proza-checks AC-10 to AC-12): after `begin;` and psql meta lines first the search_path, and
// the plan before the first `set local role`. Only lines that start in code count (not in text, dollar quote or
// comment); a `plan(` or role in the middle of a line (format, execute) does not count. Strict in `pnpm ratchet`: never
// goes into the baseline.
const PGTAP_MELDING =
  'pgTAP form (R-TEST-05): after `begin;` first `set search_path = tap, public;`, and `select plan(<n>);` before the first `set local role`; no no_plan().';
const SEARCH_PATH = /^set\s+search_path\s*=\s*tap\s*,\s*public\s*;/i;
const PLAN = /^select\s+plan\s*\(/i;
const NO_PLAN = /^select\s+no_plan\s*\(/i;
const ROL = /^set\s+local\s+role\b/i;

// A small SQL scanner after the tokenization of Postgres, with state that runs on across lines: `--` comment (rest of
// the line), `/* … */` (nested), text '…' with '', E'…' with \' and \\, a name "…" with "", and dollar quotes
// `$tag$ … $tag$` (tag empty or an identifier; closes only with the same tag). Inside text, name, dollar quote or
// comment everything is text. A `$` or `E` directly after an identifier character belongs to that identifier (`a$$`, `somE'`).
/** @typedef {'code' | 'tekst' | 'etekst' | 'naam' | 'dollar' | 'blok'} ScanModus */
/** @typedef {{ modus: ScanModus, tag: string, diepte: number }} ScanStatus */

const IDENT_TEKEN = /[\p{L}\p{N}_$]/u;
const DOLLAR_TAG = /^\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/u;

/**
 * Whether position `i` stands apart from a preceding identifier.
 * @param {string} regel
 * @param {number} i
 */
function losstaand(regel, i) {
  return i === 0 || !IDENT_TEKEN.test(regel.charAt(i - 1));
}

/**
 * A step in code: opens a comment, text, name or dollar quote, or moves one character on.
 * @param {string} regel
 * @param {number} i
 * @param {ScanStatus} s
 * @returns {number} the next position
 */
function stapCode(regel, i, s) {
  const teken = regel.charAt(i);
  if (regel.startsWith('--', i)) return regel.length;
  if (regel.startsWith('/*', i)) {
    s.modus = 'blok';
    s.diepte = 1;
    return i + 2;
  }
  if (teken === "'") s.modus = 'tekst';
  else if (teken === '"') s.modus = 'naam';
  else if ((teken === 'E' || teken === 'e') && regel.charAt(i + 1) === "'" && losstaand(regel, i)) {
    s.modus = 'etekst';
    return i + 2;
  } else if (teken === '$' && losstaand(regel, i)) return opentDollar(regel, i, s);
  return i + 1;
}

/**
 * Opens a dollar quote when a `$tag$` is at `i`.
 * @param {string} regel
 * @param {number} i
 * @param {ScanStatus} s
 * @returns {number}
 */
function opentDollar(regel, i, s) {
  const tag = DOLLAR_TAG.exec(regel.slice(i));
  if (tag === null) return i + 1;
  s.modus = 'dollar';
  s.tag = tag[0];
  return i + tag[0].length;
}

/**
 * A step in text, E-text or name: a doubled closing character stays in, a single one closes; in E-text `\` skips the
 * next character (also a line break).
 * @param {string} regel
 * @param {number} i
 * @param {ScanStatus} s
 * @returns {number}
 */
function stapQuote(regel, i, s) {
  const sluit = s.modus === 'naam' ? '"' : "'";
  const teken = regel.charAt(i);
  if (s.modus === 'etekst' && teken === '\\') return i + 2;
  if (teken !== sluit) return i + 1;
  if (regel.charAt(i + 1) === sluit) return i + 2;
  s.modus = 'code';
  return i + 1;
}

/**
 * A step in a dollar quote: only the same tag closes.
 * @param {string} regel
 * @param {number} i
 * @param {ScanStatus} s
 * @returns {number}
 */
function stapDollar(regel, i, s) {
  const einde = regel.indexOf(s.tag, i);
  if (einde === -1) return regel.length;
  s.modus = 'code';
  return einde + s.tag.length;
}

/**
 * A step in a `/* … *\/` comment, nested as in Postgres.
 * @param {string} regel
 * @param {number} i
 * @param {ScanStatus} s
 * @returns {number}
 */
function stapBlok(regel, i, s) {
  if (regel.startsWith('/*', i)) s.diepte += 1;
  else if (regel.startsWith('*/', i)) s.diepte -= 1;
  else return i + 1;
  if (s.diepte === 0) s.modus = 'code';
  return i + 2;
}

/** @type {Record<ScanModus, (regel: string, i: number, s: ScanStatus) => number>} */
const STAPPEN = {
  code: stapCode,
  tekst: stapQuote,
  etekst: stapQuote,
  naam: stapQuote,
  dollar: stapDollar,
  blok: stapBlok,
};

/**
 * Scans one line and updates the state.
 * @param {string} regel
 * @param {ScanStatus} s
 */
function scanRegel(regel, s) {
  let i = 0;
  while (i < regel.length) i = STAPPEN[s.modus](regel, i, s);
}

/**
 * Whether a line that starts in code counts as a statement: not empty, no comment, no psql meta line, no `begin;`.
 * @param {string} regel
 */
function isStatementRegel(regel) {
  return (
    regel !== '' &&
    !regel.startsWith('--') &&
    !regel.startsWith('/*') &&
    !regel.startsWith('\\') &&
    !/^begin\s*;/i.test(regel)
  );
}

/**
 * The lines of a pgTAP file that count as a statement: lines that start (after whitespace) in code, so not in text, a
 * name, a dollar quote or a comment, without empty lines, comment lines, psql meta lines and `begin;`.
 * psql itself reads a psql meta line (`\set …`) up to the line end; the scanner skips it.
 * @param {string} tekst
 * @returns {string[]}
 */
function pgTapStatements(tekst) {
  /** @type {string[]} */
  const regels = [];
  /** @type {ScanStatus} */
  const status = { modus: 'code', tag: '', diepte: 0 };
  for (const ruw of tekst.split('\n')) {
    const regel = ruw.trim();
    const inCode = status.modus === 'code';
    if (inCode && isStatementRegel(regel)) regels.push(regel);
    if (!(inCode && regel.startsWith('\\'))) scanRegel(regel, status);
  }
  return regels;
}

/**
 * The first reason why a pgTAP file does not have the form of R-TEST-05, or null.
 * @param {string} tekst
 * @returns {string | null}
 */
function pgTapVormReden(tekst) {
  const regels = pgTapStatements(tekst);
  if (!SEARCH_PATH.test(regels[0] ?? '')) return 'search_path';
  if (regels.some((regel) => NO_PLAN.test(regel))) return 'no_plan';
  const plan = regels.findIndex((regel) => PLAN.test(regel));
  if (plan === -1) return 'plan ontbreekt';
  const rol = regels.findIndex((regel) => ROL.test(regel));
  return rol !== -1 && rol < plan ? 'plan na set local role' : null;
}

/**
 * Violations of the pgTAP form in `<root>/db/tests/*.sql`; none without that directory.
 * @param {string} root
 * @returns {{ key: string, message: string }[]}
 */
export function pgTapVormViolations(root) {
  if (!existsSync(path.join(root, 'db/tests'))) return [];
  return pgTapBestanden(root).flatMap(({ naam, tekst }) => {
    const reden = pgTapVormReden(tekst);
    return reden === null ? [] : [{ key: `db/tests/${naam}: ${reden}`, message: PGTAP_MELDING }];
  });
}

// Plan count (lesson #1100): `select plan(n);` against the pgTAP assertions, counted per `select` of a statement (so both
// halves of a `union all`). A difference fails the ratchet only when the check can read every statement. It is a notice
// when the number of results is uncertain: an assertion that selects from rows (`select ok(...) from ...`), or a statement
// with output that this list does not know, such as `select pg_temp.maak_t(...)`, `select skip(...)` or `with … select …`.
const PLAN_N = /^select\s+plan\s*\(\s*(\d+)\s*\)/i;
// Closed names where a prefix is not pgTAP's alone: Postgres itself has set_config(), col_description() and has_table_privilege(), which are no
// assertions. A pgTAP function that is missing here only makes the file uncertain.
const ASSERTIE_NAAM = `(?:tap\\s*\\.\\s*)?(?:${[
  'ok|is|isnt|matches|imatches|doesnt_match|doesnt_imatch|alike|ialike|unalike|unialike|pass|fail|can|cannot|row_eq',
  'throws_(?:like|ilike|matching|imatching)|performs_within|results_(?:eq|ne)|(?:set|bag)_(?:eq|ne|has|hasnt)',
  'is(?:nt)?_(?:empty|superuser|member_of|definer|strict|aggregate|window|normal_function|procedure|partitioned|partition_of|clustered)',
  'has(?:nt)?_(?![a-z_]*privilege)[a-z_]+|[a-z_]+_(?:are|ok|owner_is)',
  'col_(?:not_null|is_null|has_default|hasnt_default|type_is|default_is|is_pk|isnt_pk|is_fk|isnt_fk|is_unique|has_check)',
  'index_is_(?:unique|primary|partial|type)|function_(?:returns|lang_is)|trigger_is|policy_cmd_is',
].join('|')})\\s*\\(`;
const ASSERTIE = new RegExp(String.raw`^select\s+${ASSERTIE_NAAM}`, 'i');
const ASSERTIE_OVERAL = new RegExp(String.raw`\bselect\s+${ASSERTIE_NAAM}`, 'gi');
/** A clause outside parentheses that changes how many rows, and so how many results, an assertion gives. */
const RIJ_CLAUSULE = /\s(?:from|where|limit|offset|except|intersect|union(?!\s+all\b))\s/i;
const GEEFT_UITVOER = /^(?:select|with|values|table|execute|call|\()/i;
const PLAN_OF_FINISH = /^select\s+(?:plan\s*\(|\*\s+from\s+(?:tap\s*\.\s*)?finish\s*\()/i;

/**
 * The statements of a pgTAP file without text, names, dollar quotes, comments and everything between parentheses.
 * @param {string} tekst
 * @returns {string[]}
 */
function kaleStatements(tekst) {
  /** @type {ScanStatus} */
  const status = { modus: 'code', tag: '', diepte: 0 };
  let kaal = '';
  let haakjes = 0;
  for (const regel of tekst.split('\n')) {
    if (status.modus === 'code' && regel.trim().startsWith('\\')) continue;
    let i = 0;
    while (i < regel.length) {
      const teken = regel.charAt(i);
      const inCode = status.modus === 'code';
      const volgende = STAPPEN[status.modus](regel, i, status);
      // A step of one character that starts and ends in code is code; an opening quote or a `--` comment is not.
      const isCode = inCode && status.modus === 'code' && volgende === i + 1;
      if (isCode && teken === ')') haakjes -= 1;
      if (isCode && haakjes === 0) kaal += teken;
      if (isCode && teken === '(') haakjes += 1;
      i = volgende;
    }
    kaal += '\n';
  }
  return kaal.split(';').map((statement) => statement.trim());
}

/** psql lines that load or skip statements, so that the text does not show which assertions run. */
const PSQL_STUURT = /^\s*\\(?:i|ir|include|include_relative|if)\b/m;

/** Whether the number of results of a statement cannot be read from its text. @param {string} statement */
function isOnzeker(statement) {
  if (!GEEFT_UITVOER.test(statement) || PLAN_OF_FINISH.test(statement)) return false;
  return !ASSERTIE.test(statement) || RIJ_CLAUSULE.test(statement);
}

/**
 * The difference between the plan and the assertion count of a pgTAP file, or null.
 * @param {string} tekst
 * @returns {{ verschil: string, onzeker: boolean } | null}
 */
function pgTapPlanVerschil(tekst) {
  const plan = pgTapStatements(tekst)
    .map((regel) => PLAN_N.exec(regel))
    .find((m) => m !== null);
  if (plan === undefined || plan === null) return null;
  const statements = kaleStatements(tekst);
  const gepland = Number(plan[1]);
  const geteld = statements.reduce((som, statement) => som + (statement.match(ASSERTIE_OVERAL) ?? []).length, 0);
  if (gepland === geteld) return null;
  return {
    verschil: `plan(${gepland}) but ${geteld} assertions counted`,
    onzeker: PSQL_STUURT.test(tekst) || statements.some(isOnzeker),
  };
}

/**
 * The `<root>/db/tests/*.sql` files whose `plan(n)` differs from the counted assertions; none without that directory.
 * @param {string} root
 * @returns {{ naam: string, verschil: string, onzeker: boolean }[]}
 */
function pgTapPlanVerschillen(root) {
  if (!existsSync(path.join(root, 'db/tests'))) return [];
  return pgTapBestanden(root).flatMap(({ naam, tekst }) => {
    const verschil = pgTapPlanVerschil(tekst);
    return verschil === null ? [] : [{ naam, ...verschil }];
  });
}

/**
 * Violations: a plan that differs in a file where the check can read every statement.
 * @param {string} root
 * @returns {{ key: string, message: string }[]}
 */
export function pgTapPlanViolations(root) {
  return pgTapPlanVerschillen(root)
    .filter(({ onzeker }) => !onzeker)
    .map(({ naam, verschil }) => ({
      key: `db/tests/${naam}: ${verschil}`,
      message: 'set the number in `select plan(n);` to the number of assertions (lesson #1100)',
    }));
}

/**
 * Notices: a plan that differs in a file where the number of results is uncertain.
 * @param {string} root
 * @returns {string[]}
 */
export function pgTapPlanMeldingen(root) {
  return pgTapPlanVerschillen(root)
    .filter(({ onzeker }) => onzeker)
    .map(
      ({ naam, verschil }) =>
        `db/tests/${naam}: ${verschil}; not every statement can be counted, check the number by hand`,
    );
}
