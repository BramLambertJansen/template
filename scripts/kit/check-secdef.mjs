// check:secdef (R-DB-09 "`security definer` only with `set search_path = ''`, fully qualified names, owner
// `app_definer`", framework §6): reads db/migrations in order, without a database. Every `create function`/
// `create procedure` with `security definer`:
//  1. has in the header `set search_path = ''` (or `to ''`), nothing else;
//  2. has a schema name itself, and names in the body tables (after from, join, insert into, update, merge into,
//     truncate, lock) and functions (`name(`) only with a schema (`public.x`, `pg_catalog.y`). SQL syntax such as
//     `exists (`, `coalesce(` and type modifiers such as `numeric(` do not count; names from an own `with` neither;
//  3. is owned by `app_definer` at the end of the migration in which it is created or changed
//     (`alter function … owner to app_definer`). `create or replace` keeps the owner of the previous version, like
//     Postgres;
//  4. has no overload (across all migrations), so linking by name holds.
// Fail-closed: `alter function … security definer` fails, and so does `security definer` in a place the check does not
// read as a create (a do block, dynamic SQL).
//
// Views: a view without `security_invoker = true` reads with the rights of its owner, just like a
// security definer function (such as app.accounts, ADR 0043). Such a view:
//  5. has a schema name and `security_barrier` (the filter goes before filters of the caller);
//  6. names tables and functions only with a schema (rule 2);
//  7. filters on the actor: the `where` calls a function from schema app (e.g. `(select app.is_mfa_admin())`);
//  8. is owned by `app_definer` at the end of its migration (`alter view … owner to app_definer`).
// A view with `security_invoker` on (a value Postgres reads as true) falls under the RLS of the caller and needs
// nothing. Fail-closed: a materialized view (also unlogged), changing view options, renaming or moving through alter,
// switching a view or owner in a do block or dynamic SQL, and a definer view with union, except or intersect fail (so
// also a recursive definer view: make it security_invoker).
// The actor filter (7) is a heuristic: it sees an `app.` function after `where`, not whether it is the real filter.
// The pgTAP function catalogue (db/tests/functions.sql, in test:db) also checks owner and search_path in the database;
// this check catches it earlier (gate:fast) and checks the names too. Doubt counts as an error: rewrite the SQL or ask
// the owner.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { oneLine, shown } from './kit-card.mjs';

const DIR = 'db/migrations';
const OWNER = 'app_definer';
const ID = String.raw`(?:"(?:[^"]|"")+"|[a-z_][\w$]*)`;
const NAME = String.raw`${ID}(?:\s*\.\s*${ID})?`;
const CREATE = new RegExp(String.raw`^\s*create\s+(or\s+replace\s+)?(?:function|procedure)\s+(${NAME})\s*\(`, 'i');
const ALTER = new RegExp(String.raw`^\s*alter\s+(?:function|procedure|routine)\s+(${NAME})`, 'i');
const DROP = new RegExp(String.raw`^\s*drop\s+(?:function|procedure|routine)\s+(?:if\s+exists\s+)?(${NAME})`, 'i');
const CREATE_VIEW = new RegExp(
  String.raw`^\s*create\s+(or\s+replace\s+)?(?:(?:temp|temporary|unlogged)\s+)?(recursive\s+)?(materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(${NAME})`,
  'i',
);
const ALTER_VIEW = new RegExp(
  String.raw`^\s*alter\s+(?:materialized\s+)?(?:view|table)\s+(?:if\s+exists\s+)?(?:only\s+)?(${NAME})`,
  'i',
);
const DROP_VIEW = new RegExp(
  String.raw`^\s*drop\s+(?:materialized\s+)?view\s+(?:if\s+exists\s+)?(${NAME}(?:\s*,\s*${NAME})*)`,
  'i',
);
// Anywhere in a statement, also in a body or string: creating a view, or switching owner or options of a view or table.
const VIEW_EVERYWHERE =
  /\bcreate\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|unlogged)\s+)?(?:recursive\s+)?(?:materialized\s+)?view\b/gi;
const ALTER_VIEW_EVERYWHERE =
  /\balter\s+(?:materialized\s+)?(?:view|table)\b[^;]*?\b(?:owner\s+to|set\s*\(|reset\s*\()/gi;
// Values Postgres (parse_bool) reads as true; anything else does not count as on.
const TRUTHY = new Set(['t', 'tr', 'tru', 'true', 'y', 'ye', 'yes', 'on', '1']);
// Postgres ends a comment at \r too, so what follows a lone \r is code.
const TOKEN = /--[^\n\r]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|\$(?:[A-Za-z_]\w*)?\$|[^-/'"$;]+|[\s\S]/y;
const TEXT = /'(?:[^']|'')*'/g;
const BODY = /\uE001[^\uE001\uE002]*\uE002/g;
// Followed by `(` but no function call: SQL and PL/pgSQL syntax, and type modifiers (types fall outside this check).
const SYNTAX = new Set(
  (
    'all and any array as atomic between by case cast check coalesce conflict cube default distinct do else elsif except ' +
    'exists extract filter for from greatest group having if ilike in include intersect into is join key lateral least ' +
    'like limit loop not nullif of offset on only or over overlay partition perform position raise return returns ' +
    'rollup row select set sets similar some substring table then to trim union unique using values when where while ' +
    'with within bit char character decimal float interval numeric time timestamp varbit varchar'
  ).split(' '),
);

// Types of several words: the first word is then no argument name.
const TYPE_BEGIN = new Set(['bit', 'char', 'character', 'double', 'interval', 'national', 'time', 'timestamp']);

/** @typedef {{ name: string, sql: string }} Migration */
/** @typedef {{ text: string, line: number }} Statement */
/** @typedef {{ secdef: boolean, owner: string | null, signatures: Set<string> }} SqlFunction */

/**
 * Removes comments (lines stay) and puts dollar-quoted bodies as code between \uE001 and \uE002.
 * At the top level a `;` becomes a \0, so statements can be split; in a body it stays.
 * @param {string} sql
 * @param {boolean} above
 * @returns {string}
 */
function clean(sql, above) {
  const token = new RegExp(TOKEN.source, 'y');
  let out = '';
  for (let m = token.exec(sql); m !== null; m = token.exec(sql)) {
    const [t] = m;
    if (t.startsWith('--') || t.startsWith('/*')) out += t.replace(/[^\n]/g, ' ');
    else if (t === ';') out += above ? '\0' : ';';
    else if (t.length > 1 && t.startsWith('$') && t.endsWith('$')) {
      const end = sql.indexOf(t, token.lastIndex);
      const until = end === -1 ? sql.length : end;
      out += `\uE001${clean(sql.slice(token.lastIndex, until), false)}\uE002`;
      token.lastIndex = end === -1 ? sql.length : end + t.length;
    } else out += t;
  }
  return out;
}

/**
 * @param {string} sql
 * @returns {Statement[]}
 */
export function statements(sql) {
  let line = 1;
  return clean(sql, true)
    .split('\0')
    .map((text) => {
      const before = /^\s*/.exec(text)?.[0] ?? '';
      const start = line + (before.match(/\n/g)?.length ?? 0);
      line += text.match(/\n/g)?.length ?? 0;
      return { text, line: start };
    })
    .filter(({ text }) => text.trim() !== '');
}

// The down marker as dbmate recognizes it (`downRegExp` in its pkg/dbmate/migration.go), also in a string or body (spec
// migratiepoorten, rule 4). Go: only \n starts a line, and \s is these five characters, so no no-break space.
const DOWN_MARKING = /(?<![^\n])--[\t\n\f\r ]*migrate:down(?=[\t\n\f\r ]|$)/;

/**
 * The number (0-based) of the line with the down marker, or -1.
 * @param {string} sql
 */
export function downLine(sql) {
  const begin = DOWN_MARKING.exec(sql)?.index;
  return begin === undefined ? -1 : sql.slice(0, begin).split('\n').length - 1;
}

/**
 * Only the down section: everything up to and including the marker and its options becomes whitespace, with the same
 * lines; empty without a marker. The options end at \n or \r, because Postgres ends a comment at \r too.
 * @param {string} sql
 */
export function downPart(sql) {
  const marker = DOWN_MARKING.exec(sql);
  if (marker === null) return '';
  const end = marker.index + marker[0].length;
  const rest = sql.slice(end);
  return sql.slice(0, end).replace(/[^\n]/g, '') + rest.replace(/^[^\n\r]*/, '');
}

/**
 * Only the up section: everything from the down marker on becomes whitespace, with the same lines (spec
 * migratiepoorten, rule 6).
 * @param {string} sql
 */
export function upPart(sql) {
  const index = downLine(sql);
  if (index === -1) return sql;
  const lines = sql.split('\n');
  return [...lines.slice(0, index), ...lines.slice(index).map(() => '')].join('\n');
}

/** @param {string} name */
function normal(name) {
  return name
    .split(/\s*\.\s*/)
    .map((part) => (part.startsWith('"') ? part.slice(1, -1).replace(/""/g, '"') : part.toLowerCase()))
    .join('.');
}

/**
 * Without dollar bodies, also nested ones (`execute $q$ … $q$` in a body).
 * @param {string} text
 * @returns {string}
 */
export function withoutBodies(text) {
  const bare = text.replace(BODY, ' ');
  return bare === text ? bare : withoutBodies(bare);
}

/**
 * The header of a create statement: without a dollar body and without an SQL-standard body (`return …`,
 * `begin atomic`).
 * @param {string} text
 */
function heading(text) {
  const withoutBody = withoutBodies(text);
  const standard = /\breturn\b|\bbegin\s+atomic\b/i.exec(withoutBody.replace(TEXT, "''"));
  return standard === null ? withoutBody : withoutBody.slice(0, standard.index);
}

/**
 * @param {string} headingText
 * @returns {string[]}
 */
function searchPathErrors(headingText) {
  // The whole list, also after a '' (spec migratiepoorten, rule 7): `'', public` is not empty.
  const value = String.raw`(?:'(?:[^']|'')*'|[^\s',]+)`;
  const list = new RegExp(String.raw`\bset\s+search_path\s*(?:=|\bto\b)\s*(${value}(?:\s*,\s*${value})*)`, 'gi');
  const values = [...headingText.matchAll(list)].map(([, found = '']) => found);
  if (/\bset\s+search_path\s+from\s+current\b/i.test(headingText)) values.push('from current');
  if (values.length === 0) return ["is security definer without `set search_path = ''`"];
  return values
    .filter((value) => value !== "''")
    .map((value) => `is security definer with search_path ${value}; use \`set search_path = ''\``);
}

/**
 * The code in which names must be qualified: after the function name, without text, with a possible body in quotes.
 * @param {string} text
 * @param {number} from
 */
function code(text, from) {
  const rest = text.slice(from);
  const quoteBody = /\bas\s+'((?:[^']|'')*)'/i.exec(withoutBodies(rest))?.[1];
  const body = quoteBody === undefined ? '' : clean(quoteBody.replace(/''/g, "'"), false);
  return `${rest} ${body}`.replace(TEXT, "''").replace(/[\uE001\uE002]/g, ' ');
}

/**
 * Tables the first-name rule does not see (spec migratiepoorten, rule 9): every next name in a comma list after
 * `from`, and the source after `using` in `delete from … using` and `merge into … using`. A name followed by `(` is a
 * function call; the call rule checks it.
 * @param {string} body
 * @returns {string[]}
 */
function extraTables(body) {
  const alias = String.raw`(?:\s+(?:as\s+)?(?!(?:using|where|on|join|set|returning)\b)${ID})?`;
  const source = String.raw`(?:only\s+)?${NAME}${alias}`;
  const lists = [...body.matchAll(new RegExp(String.raw`\bfrom\s+${source}((?:\s*,\s*${source})+)`, 'gi'))];
  const inList = lists.flatMap(([, rest = '']) =>
    [...rest.matchAll(new RegExp(String.raw`,\s*(?:only\s+)?(${NAME})(?!\s*\()`, 'gi'))].map(([, name = '']) => name),
  );
  const using = new RegExp(
    String.raw`\b(?:delete\s+from|merge\s+into)\s+${source}\s+using\s+(?:only\s+)?(${NAME})(?!\s*\()`,
    'gi',
  );
  const afterUsing = [...body.matchAll(using)].map(([, name = '']) => name);
  return [...inList, ...afterUsing].filter((name) => name.toLowerCase() !== 'lateral');
}

/**
 * Names without a schema in the body: tables after from/join/insert into/… and function calls.
 * @param {string} body
 * @returns {string[]}
 */
function unqualified(body) {
  const own = new Set(
    [
      ...body.matchAll(
        new RegExp(
          String.raw`(?:\bwith|,)\s+(?:recursive\s+)?(${ID})\s*(?:\([^()]*\)\s*)?as\s*(?:not\s+)?(?:materialized\s+)?\(`,
          'gi',
        ),
      ),
    ].map(([, name = '']) => normal(name)),
  );
  // extract(epoch from x) and the like: `from` in it names no table.
  const withoutSyntax = body.replace(/\b(?:extract|substring|trim|position|overlay)\s*\([^()]*\)/gi, ' x ');
  const table = new RegExp(
    String.raw`(\w+\s+)?\b(?:from|join|insert\s+into|merge\s+into|update|truncate(?:\s+table)?|lock(?:\s+table)?)\s+(?:only\s+)?(${NAME}|\()`,
    'gi',
  );
  const firstOnes = [...withoutSyntax.matchAll(table)]
    .filter(([, before = '', name = '']) => !/^(?:distinct|do|for|key|search_path)\s+$/i.test(before) && name !== '(')
    .map(([, , name = '']) => name);
  const tables = [...firstOnes, ...extraTables(withoutSyntax)]
    .filter((name) => !name.includes('.') && !own.has(normal(name)) && !SYNTAX.has(name.toLowerCase()))
    .map((name) => `names ${name} without a schema; write <schema>.${name} (e.g. public.user_roles)`);
  const calls = [
    ...body.matchAll(
      new RegExp(String.raw`(?<![\w$."])(?<!\b(?:into|from|join|update|table|only|references)\s+)(${ID})\s*\(`, 'gi'),
    ),
  ]
    .map(([, name = '']) => name)
    .filter((name) => !SYNTAX.has(name.toLowerCase()) && !own.has(normal(name)))
    .map(
      (name) =>
        `calls ${name}() without a schema; write <schema>.${name}() (e.g. app.current_user_id() or pg_catalog.now())`,
    );
  return [...new Set([...tables, ...calls])];
}

/**
 * @param {Statement} statement
 * @param {RegExpExecArray} m the match of CREATE
 * @returns {string[]}
 */
function definitionErrors({ text }, m) {
  const name = m[2] ?? '';
  const errors = searchPathErrors(heading(text));
  if (!name.includes('.')) errors.push(`has no schema; write <schema>.${name}`);
  return [...errors, ...unqualified(code(text, m.index + m[0].length - 1))];
}

/**
 * The argument types between the parentheses from `open`, as Postgres identifies a function (without names, defaults
 * and OUT).
 * @param {string} text
 * @param {number} open the index of `(`
 * @returns {string}
 */
function signature(text, open) {
  const parts = [''];
  let depth = 0;
  for (const char of text.slice(open).replace(TEXT, "''")) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0) break;
    if (char === ',' && depth === 1) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts
    .map((part, i) => (i === 0 ? part.slice(1) : part))
    .map((part) =>
      part
        .replace(/(?:\s+default\b|\s*=)[\s\S]*$/i, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' '),
    )
    .filter((part) => part !== '' && !/^out\s/.test(part))
    .map((part) => part.replace(/^(?:in|inout|variadic)\s+/, '').split(' '))
    .map((words) => (words.length > 1 && !TYPE_BEGIN.has(words[0] ?? '') ? words.slice(1) : words).join(' '))
    .join(', ');
}

/**
 * @param {Statement} statement
 * @param {RegExpExecArray} create the match of CREATE
 * @param {Map<string, SqlFunction>} functions
 * @returns {{ name: string, errors: string[] }}
 */
function processCreate(statement, create, functions) {
  const name = normal(create[2] ?? '');
  const secdef = /\bsecurity\s+definer\b/i.test(heading(statement.text).replace(TEXT, "''"));
  const sig = signature(statement.text, create.index + create[0].length - 1);
  const previous = functions.get(name);
  const signatures = new Set([...(previous?.signatures ?? []), sig]);
  const other = [...signatures].filter((other) => other !== sig);
  functions.set(name, { secdef: secdef || (previous?.secdef ?? false), owner: previous?.owner ?? null, signatures });
  const errors = secdef ? definitionErrors(statement, create) : [];
  if (other.length > 0 && (secdef || previous?.secdef === true))
    errors.push(
      `has an overload: (${sig}) next to ${other.map((old) => `(${old})`).join(', ')}; a security definer function may not have an overload`,
    );
  return { name, errors };
}

/**
 * @param {string} text
 * @param {Map<string, SqlFunction>} functions
 */
function processDrop(text, functions) {
  const drop = DROP.exec(text);
  if (drop === null) return;
  const name = normal(drop[1] ?? '');
  const fn = functions.get(name);
  const open = drop.index + drop[0].length;
  if (fn !== undefined && /^\s*\(/.test(text.slice(open))) {
    fn.signatures.delete(signature(text, text.indexOf('(', open)));
    if (fn.signatures.size > 0) return;
  }
  functions.delete(name);
}

/**
 * Processes one statement: definitions, owners and drops in `functions`; returns errors in the definition.
 * @param {Statement} statement
 * @param {Map<string, SqlFunction>} functions
 * @returns {{ name: string | null, errors: string[] }}
 */
function applyStatement(statement, functions) {
  const { text } = statement;
  const create = CREATE.exec(text);
  if (create !== null) return processCreate(statement, create, functions);
  const alter = ALTER.exec(text);
  const name = normal(alter?.[1] ?? '');
  const fn = functions.get(name);
  if (alter === null || fn === undefined) {
    processDrop(text, functions);
    return { name: null, errors: [] };
  }
  const owner = /\bowner\s+to\s+("?[\w$]+"?)/i.exec(text)?.[1];
  if (owner !== undefined) fn.owner = normal(owner);
  if (/\bsecurity\s+definer\b/i.test(text))
    return { name, errors: ['is made security definer via alter; set it in create function with search_path'] };
  // Spec migratiepoorten, rule 8: the search_path of a security definer function is only in the definition.
  // Also with the name between quotes (`set "search_path" = …`, review K2).
  if (fn.secdef && /\b(?:set\s+"?search_path\b|reset\s+(?:"?search_path\b|all\b))/i.test(text))
    return {
      name,
      errors: [
        "changes search_path through alter; the value belongs in create function (`set search_path = ''`), not in alter (R-DB-09)",
      ],
    };
  return { name, errors: [] };
}

/**
 * Fail-closed: `security definer` in a place the check does not read as a create (do block, dynamic SQL, text).
 * @param {string} text
 */
function unguarded(text) {
  const count = text.match(/\bsecurity\s+definer\b/gi)?.length ?? 0;
  const create = CREATE.test(text) && /\bsecurity\s+definer\b/i.test(heading(text).replace(TEXT, "''"));
  return count > (create ? 1 : 0);
}

/** @typedef {{ definer: boolean, owner: string | null }} View */

/**
 * Whether a view option is on: without a value, or with a value Postgres reads as true (also between quotes).
 * @param {string} text the create statement
 * @param {RegExpExecArray} m the match of CREATE_VIEW
 * @param {string} key e.g. security_invoker
 */
function optionOn(text, m, key) {
  // Only directly after the name (and a possible column list), so a string in the select never passes for options.
  const rest = withoutBodies(text.slice(m.index + m[0].length));
  const options = /^\s*(?:\([^)]*\)\s*)?with\s*\(([^)]*)\)\s*as\b/i.exec(rest)?.[1] ?? '';
  return options.split(',').some((option) => {
    const [name = '', ...value] = option.split('=');
    if (name.trim().toLowerCase() !== key) return false;
    if (value.length === 0) return true;
    return TRUTHY.has(
      value
        .join('=')
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
        .toLowerCase(),
    );
  });
}

/**
 * Errors in the definition of a view that reads with the rights of its owner (rules 5–7). The actor filter is a
 * heuristic (an `app.` function after `where`); the review and pgTAP stay the real boundary.
 * @param {string} text
 * @param {RegExpExecArray} m the match of CREATE_VIEW
 * @returns {string[]}
 */
function definerViewErrors(text, m) {
  const name = m[4] ?? '';
  const body = withoutBodies(text.slice(m.index + m[0].length)).replace(TEXT, "''");
  const select = body.slice(/\bas\b/i.exec(body)?.index ?? 0);
  const errors = [];
  if (!name.includes('.')) errors.push(`has no schema; write <schema>.${name}`);
  if (!optionOn(text, m, 'security_barrier')) {
    errors.push('reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`');
  }
  if (/\b(?:union|except|intersect)\b/i.test(select)) {
    errors.push(
      'combines selects (union, except or intersect): the check cannot see whether every branch has an actor filter; split the view or use security_invoker',
    );
  }
  if (!/\bapp\s*\.\s*[a-z_]\w*\s*\(/i.test(/\bwhere\b([\s\S]*)$/i.exec(select)?.[1] ?? '')) {
    errors.push(
      'does not filter on the actor: the where calls no function from schema app (e.g. `(select app.is_mfa_admin())`)',
    );
  }
  return [...errors, ...unqualified(select)];
}

/**
 * Fail-closed: creating a view, or switching owner and options of a view or table, in a place the check does not read.
 * @param {string} text
 * @param {boolean} create the statement itself is a create view that the check reads
 */
function viewUnguarded(text, create) {
  const views = text.match(VIEW_EVERYWHERE)?.length ?? 0;
  const alters = text.match(ALTER_VIEW_EVERYWHERE)?.length ?? 0;
  return views > (create ? 1 : 0) || alters > (ALTER_VIEW.test(text) ? 1 : 0);
}

/**
 * @param {string} text
 * @param {RegExpExecArray} create
 * @param {Map<string, View>} views
 */
function createView(text, create, views) {
  const name = normal(create[4] ?? '');
  if (create[3] !== undefined) {
    return {
      name: null,
      errors: [`${name} is a materialized view: no RLS and no actor; use a plain view or table`],
    };
  }
  const invoker = optionOn(text, create, 'security_invoker');
  const previous = views.get(name);
  views.set(name, { definer: !invoker, owner: create[1] === undefined ? null : (previous?.owner ?? null) });
  return { name, errors: invoker ? [] : definerViewErrors(text, create).map((error) => `${name} ${error}`) };
}

/**
 * @param {string} text
 * @param {Map<string, View>} views
 * @returns {{ name: string | null, errors: string[] }}
 */
function processView(text, views) {
  const create = CREATE_VIEW.exec(text);
  if (viewUnguarded(text, create !== null)) {
    return {
      name: null,
      errors: [
        'creates or changes a view (or owner and options) in a place the check does not read (e.g. in a do block or dynamic SQL); write it as its own statement',
      ],
    };
  }
  if (create !== null) return createView(text, create, views);
  const drop = DROP_VIEW.exec(text);
  if (drop !== null) {
    for (const [name] of (drop[1] ?? '').matchAll(new RegExp(NAME, 'gi'))) views.delete(normal(name));
    return { name: null, errors: [] };
  }
  return alterView(text, views);
}

/**
 * Switching the owner is allowed; options, name and schema of a tracked view only through drop and create (or replace).
 * @param {string} text
 * @param {Map<string, View>} views
 * @returns {{ name: string | null, errors: string[] }}
 */
function alterView(text, views) {
  const alter = ALTER_VIEW.exec(text);
  const name = normal(alter?.[1] ?? '');
  const view = views.get(name);
  if (alter === null || view === undefined) return { name: null, errors: [] };
  const owner = /\bowner\s+to\s+("?[\w$]+"?)/i.exec(text)?.[1];
  if (owner !== undefined) view.owner = normal(owner);
  if (/\b(?:set|reset)\s*\(/i.test(text)) {
    return {
      name,
      errors: [
        `${name} changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner ${OWNER})`,
      ],
    };
  }
  if (/\brename\s+to\b|\bset\s+schema\b/i.test(text)) {
    return {
      name,
      errors: [`${name} is renamed or moved; drop the view and create it again under the new name`],
    };
  }
  return { name, errors: [] };
}

/**
 * Views (rules 5–8), per migration; the owner counts at the end of the migration.
 * @param {readonly Migration[]} migrations in order (version)
 * @returns {string[]}
 */
export function viewLines(migrations) {
  /** @type {Map<string, View>} */
  const views = new Map();
  return migrations.flatMap(({ name: file, sql }) => {
    const path = shown(`${DIR}/${file}`);
    /** @type {Map<string, string>} */
    const touched = new Map();
    const errors = statements(upPart(sql)).flatMap((statement) => {
      const where = `${path}:${statement.line}`;
      const { name, errors: own } = processView(statement.text, views);
      if (name !== null && !touched.has(name)) touched.set(name, where);
      return own.map((error) => `${where}: ${oneLine(error)}`);
    });
    const ownerErrors = [...touched]
      .filter(([name]) => views.get(name)?.definer === true && views.get(name)?.owner !== OWNER)
      .map(
        ([name, where]) =>
          `${where}: ${oneLine(`${name} reads with the rights of its owner, but that is not ${OWNER}; put \`alter view ${name} owner to ${OWNER}\` in the same migration`)}`,
      );
    return [...errors, ...ownerErrors];
  });
}

/**
 * What is wrong with the owner of a security definer function that does not belong to app_definer.
 * @param {string} name
 * @param {string | null} owner
 */
function ownerFault(name, owner) {
  return owner === null
    ? `${name} is security definer without owner ${OWNER}; put \`alter function ${name}(…) owner to ${OWNER}\` in the same migration`
    : `${name} is security definer with owner ${owner}; the owner is ${OWNER}`;
}

/**
 * @param {readonly Migration[]} migrations in order (version)
 * @returns {string[]}
 */
export function secdefLines(migrations) {
  /** @type {Map<string, SqlFunction>} */
  const functions = new Map();
  return migrations.flatMap(({ name: file, sql }) => {
    const path = shown(`${DIR}/${file}`);
    /** @type {Map<string, string>} */
    const touched = new Map();
    const errors = statements(upPart(sql)).flatMap((statement) => {
      const where = `${path}:${statement.line}`;
      const { name, errors: own } = applyStatement(statement, functions);
      if (name !== null && !touched.has(name)) touched.set(name, where);
      if (own.length === 0 && unguarded(statement.text))
        return [
          `${where}: security definer outside a create function or procedure the check reads (e.g. in a do block or dynamic SQL); write an own create function`,
        ];
      return own.map((error) => `${where}: ${oneLine(`${name ?? '?'} ${error}`)}`);
    });
    const ownerErrors = [...touched]
      .map(([name, where]) => ({ name, where, fn: functions.get(name) }))
      .filter(({ fn }) => fn !== undefined && fn.secdef && fn.owner !== OWNER)
      .map(({ name, where, fn }) => `${where}: ${oneLine(ownerFault(name, fn?.owner ?? null))}`);
    return [...errors, ...ownerErrors];
  });
}

/**
 * @param {string} [root]
 * @returns {string[]}
 */
export function secdefErrors(root = '.') {
  const dir = path.join(root, DIR);
  const migrations = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(path.join(dir, name), 'utf8') }));
  return [...secdefLines(migrations), ...viewLines(migrations)];
}

if (import.meta.main) {
  try {
    const errors = secdefErrors();
    if (errors.length > 0) {
      console.error(`✗ check:secdef\n${errors.map((error) => `  - ${error}`).join('\n')}`);
      process.exit(1);
    }
    console.info(
      `✓ check:secdef: every security definer function in ${DIR} has search_path '', and every security definer function and definer view has names with a schema and owner ${OWNER}`,
    );
  } catch (error) {
    console.error(`✗ check:secdef\n  - ${oneLine(error instanceof Error ? error.message : String(error))}`);
    process.exit(1);
  }
}
