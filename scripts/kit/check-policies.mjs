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
 * The files below `dir` with this extension, as paths relative to it with `/`; none without the directory.
 * @param {string} dir
 * @param {string} extension
 */
function filesBelow(dir, extension) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith(extension))
    .sort();
}

/**
 * The pgTAP files with their name: those of db/tests and every `.sql` file of the app in db/tests/app, also below it
 * (pg_prove runs them through `--recurse`).
 * @param {string} [root]
 * @returns {{ naam: string, tekst: string }[]}
 */
function pgTapBestanden(root = '.') {
  const dir = path.join(root, 'db/tests');
  const own = filesBelow(path.join(dir, 'app'), '.sql').map((file) => `app/${file}`);
  return [...readdirSync(dir).filter((file) => file.endsWith('.sql')), ...own].map((file) => ({
    naam: file,
    tekst: readFileSync(path.join(dir, file), 'utf8'),
  }));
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

// An `\ir` line to a row file of db/tests/app/ or db/tests/kit/ loads no assert (spec kit-and-app-parts).
const ROW_INCLUDE = /^[ \t]*\\ir[ \t]+(?:app|kit)\/[\w-]+\.psql[ \t\r]*$/gm;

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
    onzeker: PSQL_STUURT.test(tekst.replace(ROW_INCLUDE, '')) || statements.some(isOnzeker),
  };
}

/**
 * The pgTAP files whose `plan(n)` differs from the counted assertions; none without that directory.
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

// Row files of an app (spec kit-and-app-parts): the `.psql` files in db/tests/app that a kit file reads with `\ir`. They
// run inside the transaction of that file, so they hold rows only: `insert into … values …;` with literal values. This
// is the early check on the text; the kit file itself refuses a row for a kit table or function.
const KIT_TABLES = 'db/tests/kit/tables.psql';
/** Per row file the lists it may fill; null = sample rows in own tables. @type {ReadonlyMap<string, string[] | null>} */
const ROW_FILES = new Map([
  ['functions.psql', ['app_catalogus']],
  ['security.psql', ['app_owner_uitzonderingen', 'app_predicaat_uitzonderingen', 'app_grant_allowlist']],
  ['writability.psql', ['app_i_registratie', 'app_d_probe', 'app_d_probe_rij']],
  ['writability-rows.psql', null],
  ['purge.psql', ['app_purge']],
]);
const ROW_MESSAGE =
  'a row file in db/tests/app holds only `insert into <list or own table> [(columns)] values …;` with literal values (spec kit-and-app-parts).';
const CAST_TYPES = [
  'text',
  'integer',
  'bigint',
  'numeric',
  'boolean',
  'uuid',
  'date',
  'timestamptz',
  'interval',
  'jsonb',
];
// Only the white space of Postgres: every other character is a token of its own and so has to fit the grammar.
const CODE_TOKEN = /([ \t\n\f\v]+)|::|[A-Za-z_][\w$]*|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+|[^]/g;

/** @typedef {{ kind: 'string' | 'name' | 'word' | 'number' | 'punct' | 'other', text: string }} Token */
/** @typedef {{ tokens: Token[], code: string, quoted: string, status: ScanStatus }} Lexer */

/** Turns the collected code into tokens. @param {Lexer} lexer */
function flushCode(lexer) {
  for (const [text, space] of lexer.code.matchAll(CODE_TOKEN)) {
    if (space !== undefined) continue;
    const kind = /^[A-Za-z_]/.test(text) ? 'word' : /^\.?\d/.test(text) ? 'number' : 'punct';
    lexer.tokens.push({ kind, text });
  }
  lexer.code = '';
}

/**
 * A text or quoted name that closed, or that the end of the file left open.
 * @param {Lexer} lexer
 * @returns {Token}
 */
function quotedToken(lexer) {
  const mark = lexer.status.modus === 'code' ? lexer.quoted.charAt(0) : '';
  const inner = lexer.quoted.slice(1, -1);
  if (mark === "'") return { kind: 'string', text: inner.replaceAll("''", "'") };
  if (mark === '"') return { kind: 'name', text: inner.replaceAll('""', '"') };
  return { kind: 'other', text: lexer.quoted };
}

/**
 * One step of the scanner from position `i`, collected as code, quoted text or comment.
 * @param {Lexer} lexer
 * @param {string} line
 * @param {number} i
 * @returns {number} the next position
 */
function lexStep(lexer, line, i) {
  const before = lexer.status.modus;
  if (before === 'code' && line.startsWith('--', i)) return line.length;
  const next = STAPPEN[before](line, i, lexer.status);
  const after = lexer.status.modus;
  if (before === 'blok') return next;
  if (before === 'code' && after === 'code') lexer.code += line.slice(i, next);
  else if (before === 'code' && after === 'blok') lexer.code += ' ';
  else {
    if (before === 'code') flushCode(lexer);
    lexer.quoted += line.slice(i, next);
    if (after !== 'code') return next;
    lexer.tokens.push(quotedToken(lexer));
    lexer.quoted = '';
  }
  return next;
}

/**
 * The tokens of a psql file without comments, split into statements at `;`. A `\` in code is a token, also the one of a
 * psql command. psql ends a line, and so a `--` comment, at `\r` too.
 * @param {string} text
 * @returns {{ statements: Token[][], rest: Token[] }} `rest` = what follows the last `;`
 */
function sqlStatements(text) {
  /** @type {Lexer} */
  const lexer = { tokens: [], code: '', quoted: '', status: { modus: 'code', tag: '', diepte: 0 } };
  for (const line of text.split(/\r\n|\r|\n/)) {
    let i = 0;
    while (i < line.length) i = lexStep(lexer, line, i);
    if (lexer.status.modus === 'code') lexer.code += '\n';
    else if (lexer.status.modus !== 'blok') lexer.quoted += '\n';
  }
  flushCode(lexer);
  if (lexer.status.modus !== 'code') lexer.tokens.push({ kind: 'other', text: lexer.quoted });
  /** @type {Token[][]} */
  const statements = [];
  let rest = lexer.tokens;
  for (let end = rest.findIndex(isEnd); end !== -1; end = rest.findIndex(isEnd)) {
    statements.push(rest.slice(0, end));
    rest = rest.slice(end + 1);
  }
  return { statements, rest };
}

/** @param {Token} token */
const isEnd = (token) => token.kind === 'punct' && token.text === ';';

/**
 * Takes the next token when it is this keyword or sign.
 * @param {Token[]} rest
 * @param {string} text lower case
 */
function eat(rest, text) {
  const token = rest[0];
  if (token === undefined || (token.kind !== 'word' && token.kind !== 'punct')) return false;
  if (token.text.toLowerCase() !== text) return false;
  rest.shift();
  return true;
}

/** A type of the list, or an array of it. @param {Token[]} rest */
function readType(rest) {
  if (!CAST_TYPES.some((type) => eat(rest, type))) return false;
  while (eat(rest, '[')) if (!eat(rest, ']')) return false;
  return true;
}

/** A plain text, a number with an optional sign, null, true or false. @param {Token[]} rest */
function readLiteral(rest) {
  if (rest[0]?.kind === 'string') return rest.shift() !== undefined;
  const signed = eat(rest, '+') || eat(rest, '-');
  if (rest[0]?.kind === 'number') return rest.shift() !== undefined;
  return !signed && ['null', 'true', 'false'].some((word) => eat(rest, word));
}

/** A literal or an `array[…]` of values, with an optional cast. @param {Token[]} rest @returns {boolean} */
function readValue(rest) {
  const read = eat(rest, 'array') ? readArray(rest) : readLiteral(rest);
  return read && (!eat(rest, '::') || readType(rest));
}

/** What follows `array`. @param {Token[]} rest @returns {boolean} */
function readArray(rest) {
  if (!eat(rest, '[')) return false;
  if (eat(rest, ']')) return true;
  do if (!readValue(rest)) return false;
  while (eat(rest, ','));
  return eat(rest, ']');
}

/** One row `(value, …)`: the tokens per value, or null. @param {Token[]} rest */
function readRow(rest) {
  if (!eat(rest, '(')) return null;
  /** @type {Token[][]} */
  const values = [];
  do {
    const from = [...rest];
    if (!readValue(rest)) return null;
    values.push(from.slice(0, from.length - rest.length));
  } while (eat(rest, ','));
  return eat(rest, ')') ? values : null;
}

/** The column list after `(`, or null. A quoted column keeps its case. @param {Token[]} rest */
function readColumns(rest) {
  /** @type {string[]} */
  const columns = [];
  do {
    const token = rest.shift();
    if (token?.kind !== 'word' && token?.kind !== 'name') return null;
    columns.push(token.kind === 'word' ? token.text.toLowerCase() : token.text);
  } while (eat(rest, ','));
  return eat(rest, ')') ? columns : null;
}

/** The unquoted target `name` or `schema.name`, as written, or null. @param {Token[]} rest */
function readTarget(rest) {
  const first = rest.shift();
  if (first?.kind !== 'word') return null;
  if (!eat(rest, '.')) return first.text;
  const second = rest.shift();
  return second?.kind === 'word' ? `${first.text}.${second.text}` : null;
}

/** The parts of `insert into target [(columns)] values (…), …`, or null for everything else. @param {Token[]} tokens */
function readInsert(tokens) {
  const rest = [...tokens];
  if (!eat(rest, 'insert') || !eat(rest, 'into')) return null;
  const target = readTarget(rest);
  const columns = eat(rest, '(') ? readColumns(rest) : undefined;
  if (target === null || columns === null || !eat(rest, 'values')) return null;
  /** @type {Token[][][]} */
  const rows = [];
  do {
    const row = readRow(rest);
    if (row === null) return null;
    rows.push(row);
  } while (eat(rest, ','));
  return rest.length === 0 ? { target, columns, rows } : null;
}

/** @typedef {NonNullable<ReturnType<typeof readInsert>>} Insert */

/**
 * The first reason why the target of an insert does not belong in this row file, or null.
 * @param {string} target
 * @param {string[] | null} lists
 * @param {ReadonlySet<string>} kit
 */
function targetReason(target, lists, kit) {
  const name = target.toLowerCase();
  if (lists !== null) return lists.includes(name) ? null : `insert into ${target}, which is no list of this file`;
  if (!/^(?:public|app)\./.test(name)) return `sample row into ${target}: only an own table of public or app`;
  return kit.has(name) ? `sample row into the kit table ${target}` : null;
}

/** In writability.psql the column `tabel` is a plain text that names no kit table. @param {Insert} insert @param {ReadonlySet<string>} kit */
function tableNameReason({ target, columns, rows }, kit) {
  const at = columns === undefined ? 0 : columns.indexOf('tabel');
  for (const row of rows) {
    const value = row[at];
    const name = value?.length === 1 && value[0]?.kind === 'string' ? value[0].text : null;
    if (name === null) return `${target}: the table name must be a plain '…' without a cast`;
    if (kit.has(name.toLowerCase())) return `${target} names the kit table ${name}`;
  }
  return null;
}

/**
 * The reasons why a row file is refused.
 * @param {string} name the path below db/tests/app
 * @param {string} text
 * @param {ReadonlySet<string>} kit
 */
function rowFileReasons(name, text, kit) {
  const lists = ROW_FILES.get(name);
  if (lists === undefined) return [`not one of the row files ${[...ROW_FILES.keys()].join(', ')}`];
  const { statements, rest } = sqlStatements(text);
  const reasons = statements.map((tokens) => {
    const insert = readInsert(tokens);
    if (insert === null) return 'a statement that is no plain insert of literal values';
    const reason = targetReason(insert.target, lists, kit);
    return reason ?? (name === 'writability.psql' ? tableNameReason(insert, kit) : null);
  });
  if (rest.length > 0) reasons.push('something after the last `;`');
  return reasons.filter((reason) => reason !== null);
}

const KIT_FILE_MESSAGE =
  'a .psql file in db/tests/kit holds only `create temp table name (columns)` and inserts of literal values into a table it creates (spec kit-and-app-parts).';

/** A column `name type`, optionally `primary key` or `not null`. @param {Token[]} rest */
function readColumn(rest) {
  const name = rest.shift();
  if (name?.kind !== 'word' || !readType(rest)) return false;
  if (eat(rest, 'primary')) return eat(rest, 'key');
  return !eat(rest, 'not') || eat(rest, 'null');
}

/** The table of a plain `create temp table name (columns)` in lower case, or null. @param {Token[]} tokens */
function readCreateTemp(tokens) {
  const rest = [...tokens];
  if (!['create', 'temp', 'table'].every((word) => eat(rest, word))) return null;
  const name = rest.shift();
  if (name?.kind !== 'word' || !eat(rest, '(')) return null;
  do if (!readColumn(rest)) return null;
  while (eat(rest, ','));
  return eat(rest, ')') && rest.length === 0 ? name.text.toLowerCase() : null;
}

/** Whether a row is one plain '…', the form of a kit table name. @param {Token[][]} row */
const isName = (row) => row.length === 1 && row[0]?.length === 1 && row[0][0]?.kind === 'string';

/**
 * The reason why an insert does not belong in a kit file, or null.
 * @param {Insert | null} insert
 * @param {ReadonlySet<string>} created
 */
function kitInsertReason(insert, created) {
  if (insert === null) return 'a statement that is no create temp table and no plain insert';
  const target = insert.target.toLowerCase();
  if (!created.has(target)) return `insert into ${insert.target}, which this file does not create first`;
  return target === 'kit_tables' && !insert.rows.every(isName) ? "a kit table that is no plain '…'" : null;
}

/** The reasons why a kit file is refused. @param {string} text */
function kitFileReasons(text) {
  const { statements, rest } = sqlStatements(text);
  /** @type {Set<string>} */
  const created = new Set();
  const reasons = statements.map((tokens) => {
    const table = readCreateTemp(tokens);
    if (table === null) return kitInsertReason(readInsert(tokens), created);
    created.add(table);
    return null;
  });
  if (rest.length > 0) reasons.push('something after the last `;`');
  return reasons.filter((reason) => reason !== null);
}

/**
 * The violations of the `.psql` files below `<root>/<below>`.
 * @param {string} root
 * @param {string} below
 * @param {{ reasons: (name: string, text: string) => string[], message: string }} check
 */
function psqlViolations(root, below, { reasons, message }) {
  const dir = path.join(root, below);
  return filesBelow(dir, '.psql').flatMap((name) =>
    reasons(name, readFileSync(path.join(dir, name), 'utf8')).map((reason) => ({
      key: `${below}/${name}: ${reason}`,
      message,
    })),
  );
}

/** The kit table names from the `insert into kit_tables … values` of the kit file, in lower case. @param {string} root */
function kitTableNames(root) {
  const file = path.join(root, KIT_TABLES);
  if (!existsSync(file)) return new Set();
  const names = sqlStatements(readFileSync(file, 'utf8')).statements.flatMap((tokens) => {
    const insert = readInsert(tokens);
    if (insert?.target.toLowerCase() !== 'kit_tables') return [];
    return insert.rows.flatMap((row) => (row[0]?.[0]?.kind === 'string' ? [row[0][0].text.toLowerCase()] : []));
  });
  return new Set(names);
}

/**
 * Violations in the `.psql` files that a kit file reads with `\ir`. db/tests/app: a file that is none of the row files, or
 * a row file with anything but rows for its own lists or tables. db/tests/kit: anything but temp tables and their rows.
 * @param {string} root
 * @returns {{ key: string, message: string }[]}
 */
export function pgTapRowFileViolations(root) {
  const kit = kitTableNames(root);
  const app = 'db/tests/app';
  const violations = [
    ...psqlViolations(root, app, { reasons: (name, text) => rowFileReasons(name, text, kit), message: ROW_MESSAGE }),
    ...psqlViolations(root, 'db/tests/kit', {
      reasons: (_name, text) => kitFileReasons(text),
      message: KIT_FILE_MESSAGE,
    }),
  ];
  if (kit.size === 0 && filesBelow(path.join(root, app), '.psql').some((name) => name.startsWith('writability')))
    violations.unshift({
      key: `${KIT_TABLES}: no kit table name can be read`,
      message: 'the kit table list is needed to check the writability row files (spec kit-and-app-parts).',
    });
  return violations;
}
