// check:secdef (R-DB-09 "`security definer` only with `set search_path = ''`, fully qualified names, owner
// `app_definer`", framework §6): reads db/migrations in order, without a database. Every `create function`/
// `create procedure` with `security definer`:
//  1. has in the header `set search_path = ''` (or `to ''`), nothing else;
//  2. has a schema name itself, and names in the body tables (after from, join, insert into, update, merge into,
//     truncate, lock) and functions (`naam(`) only with a schema (`public.x`, `pg_catalog.y`). SQL syntax such as
//     `exists (`, `coalesce(` and type modifiers such as `numeric(` do not count; names from an own `with` neither;
//  3. is owned by `app_definer` at the end of the migration in which it is created or changed
//     (`alter function … owner to app_definer`). `create or replace` keeps the owner of the previous version, like
//     Postgres;
//  4. has no overload (across all migrations), so linking by name holds.
// Fail-closed: `alter function … security definer` fails, and so does `security definer` in a place the check does not
// read as a create (a do block, dynamic SQL).
//
// Views (roadmap part 4): a view without `security_invoker = true` reads with the rights of its owner, just like a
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
// The pgTAP function catalogue (db/tests/functies.sql, in test:db) also checks owner and search_path in the database;
// this check catches it earlier (gate:fast) and checks the names too. Doubt counts as an error: rewrite the SQL or ask
// the owner.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { oneLine, shown } from './kit-card.mjs';

const DIR = 'db/migrations';
const EIGENAAR = 'app_definer';
const ID = String.raw`(?:"(?:[^"]|"")+"|[a-z_][\w$]*)`;
const NAAM = String.raw`${ID}(?:\s*\.\s*${ID})?`;
const CREATE = new RegExp(String.raw`^\s*create\s+(or\s+replace\s+)?(?:function|procedure)\s+(${NAAM})\s*\(`, 'i');
const ALTER = new RegExp(String.raw`^\s*alter\s+(?:function|procedure|routine)\s+(${NAAM})`, 'i');
const DROP = new RegExp(String.raw`^\s*drop\s+(?:function|procedure|routine)\s+(?:if\s+exists\s+)?(${NAAM})`, 'i');
const CREATE_VIEW = new RegExp(
  String.raw`^\s*create\s+(or\s+replace\s+)?(?:(?:temp|temporary|unlogged)\s+)?(recursive\s+)?(materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(${NAAM})`,
  'i',
);
const ALTER_VIEW = new RegExp(
  String.raw`^\s*alter\s+(?:materialized\s+)?(?:view|table)\s+(?:if\s+exists\s+)?(?:only\s+)?(${NAAM})`,
  'i',
);
const DROP_VIEW = new RegExp(
  String.raw`^\s*drop\s+(?:materialized\s+)?view\s+(?:if\s+exists\s+)?(${NAAM}(?:\s*,\s*${NAAM})*)`,
  'i',
);
// Anywhere in a statement, also in a body or string: creating a view, or switching owner or options of a view or table.
const VIEW_OVERAL =
  /\bcreate\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|unlogged)\s+)?(?:recursive\s+)?(?:materialized\s+)?view\b/gi;
const ALTER_VIEW_OVERAL = /\balter\s+(?:materialized\s+)?(?:view|table)\b[^;]*?\b(?:owner\s+to|set\s*\(|reset\s*\()/gi;
// Values Postgres (parse_bool) reads as true; anything else does not count as on.
const WAAR = new Set(['t', 'tr', 'tru', 'true', 'y', 'ye', 'yes', 'on', '1']);
// Postgres ends a comment at \r too, so what follows a lone \r is code.
const TOKEN = /--[^\n\r]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|\$(?:[A-Za-z_]\w*)?\$|[^-/'"$;]+|[\s\S]/y;
const TEKST = /'(?:[^']|'')*'/g;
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

/** @typedef {{ naam: string, sql: string }} Migratie */
/** @typedef {{ tekst: string, regel: number }} Statement */
/** @typedef {{ secdef: boolean, eigenaar: string | null, signaturen: Set<string> }} Functie */

/**
 * Removes comments (lines stay) and puts dollar-quoted bodies as code between \uE001 and \uE002.
 * At the top level a `;` becomes a \0, so statements can be split; in a body it stays.
 * @param {string} sql
 * @param {boolean} boven
 * @returns {string}
 */
function schoon(sql, boven) {
  const token = new RegExp(TOKEN.source, 'y');
  let uit = '';
  for (let m = token.exec(sql); m !== null; m = token.exec(sql)) {
    const [t] = m;
    if (t.startsWith('--') || t.startsWith('/*')) uit += t.replace(/[^\n]/g, ' ');
    else if (t === ';') uit += boven ? '\0' : ';';
    else if (t.length > 1 && t.startsWith('$') && t.endsWith('$')) {
      const eind = sql.indexOf(t, token.lastIndex);
      const tot = eind === -1 ? sql.length : eind;
      uit += `\uE001${schoon(sql.slice(token.lastIndex, tot), false)}\uE002`;
      token.lastIndex = eind === -1 ? sql.length : eind + t.length;
    } else uit += t;
  }
  return uit;
}

/**
 * @param {string} sql
 * @returns {Statement[]}
 */
export function statements(sql) {
  let regel = 1;
  return schoon(sql, true)
    .split('\0')
    .map((tekst) => {
      const voor = /^\s*/.exec(tekst)?.[0] ?? '';
      const start = regel + (voor.match(/\n/g)?.length ?? 0);
      regel += tekst.match(/\n/g)?.length ?? 0;
      return { tekst, regel: start };
    })
    .filter(({ tekst }) => tekst.trim() !== '');
}

// The down marker as dbmate recognizes it (`downRegExp` in its pkg/dbmate/migration.go), also in a string or body (spec
// migratiepoorten, rule 4). Go: only \n starts a line, and \s is these five characters, so no no-break space.
const DOWN_MARKERING = /(?<![^\n])--[\t\n\f\r ]*migrate:down(?=[\t\n\f\r ]|$)/;

/**
 * The number (0-based) of the line with the down marker, or -1.
 * @param {string} sql
 */
export function downRegel(sql) {
  const begin = DOWN_MARKERING.exec(sql)?.index;
  return begin === undefined ? -1 : sql.slice(0, begin).split('\n').length - 1;
}

/**
 * Only the down section: everything up to and including the marker and its options becomes whitespace, with the same
 * lines; empty without a marker. The options end at \n or \r, because Postgres ends a comment at \r too.
 * @param {string} sql
 */
export function downDeel(sql) {
  const marker = DOWN_MARKERING.exec(sql);
  if (marker === null) return '';
  const eind = marker.index + marker[0].length;
  const rest = sql.slice(eind);
  return sql.slice(0, eind).replace(/[^\n]/g, '') + rest.replace(/^[^\n\r]*/, '');
}

/**
 * Only the up section: everything from the down marker on becomes whitespace, with the same lines (spec
 * migratiepoorten, rule 6).
 * @param {string} sql
 */
export function upDeel(sql) {
  const index = downRegel(sql);
  if (index === -1) return sql;
  const regels = sql.split('\n');
  return [...regels.slice(0, index), ...regels.slice(index).map(() => '')].join('\n');
}

/** @param {string} naam */
function normaal(naam) {
  return naam
    .split(/\s*\.\s*/)
    .map((deel) => (deel.startsWith('"') ? deel.slice(1, -1).replace(/""/g, '"') : deel.toLowerCase()))
    .join('.');
}

/**
 * Without dollar bodies, also nested ones (`execute $q$ … $q$` in a body).
 * @param {string} tekst
 * @returns {string}
 */
export function zonderBodies(tekst) {
  const kaal = tekst.replace(BODY, ' ');
  return kaal === tekst ? kaal : zonderBodies(kaal);
}

/**
 * The header of a create statement: without a dollar body and without an SQL-standard body (`return …`,
 * `begin atomic`).
 * @param {string} tekst
 */
function kop(tekst) {
  const zonderBody = zonderBodies(tekst);
  const standaard = /\breturn\b|\bbegin\s+atomic\b/i.exec(zonderBody.replace(TEKST, "''"));
  return standaard === null ? zonderBody : zonderBody.slice(0, standaard.index);
}

/**
 * @param {string} kopTekst
 * @returns {string[]}
 */
function searchPathFouten(kopTekst) {
  // The whole list, also after a '' (spec migratiepoorten, rule 7): `'', public` is not empty.
  const waarde = String.raw`(?:'(?:[^']|'')*'|[^\s',]+)`;
  const lijst = new RegExp(String.raw`\bset\s+search_path\s*(?:=|\bto\b)\s*(${waarde}(?:\s*,\s*${waarde})*)`, 'gi');
  const waarden = [...kopTekst.matchAll(lijst)].map(([, gevonden = '']) => gevonden);
  if (/\bset\s+search_path\s+from\s+current\b/i.test(kopTekst)) waarden.push('from current');
  if (waarden.length === 0) return ["is security definer without `set search_path = ''`"];
  return waarden
    .filter((waarde) => waarde !== "''")
    .map((waarde) => `is security definer with search_path ${waarde}; use \`set search_path = ''\``);
}

/**
 * The code in which names must be qualified: after the function name, without text, with a possible body in quotes.
 * @param {string} tekst
 * @param {number} vanaf
 */
function code(tekst, vanaf) {
  const rest = tekst.slice(vanaf);
  const quoteBody = /\bas\s+'((?:[^']|'')*)'/i.exec(zonderBodies(rest))?.[1];
  const body = quoteBody === undefined ? '' : schoon(quoteBody.replace(/''/g, "'"), false);
  return `${rest} ${body}`.replace(TEKST, "''").replace(/[\uE001\uE002]/g, ' ');
}

/**
 * Tables the first-name rule does not see (spec migratiepoorten, rule 9): every next name in a comma list after
 * `from`, and the source after `using` in `delete from … using` and `merge into … using`. A name followed by `(` is a
 * function call; the call rule checks it.
 * @param {string} body
 * @returns {string[]}
 */
function extraTabellen(body) {
  const alias = String.raw`(?:\s+(?:as\s+)?(?!(?:using|where|on|join|set|returning)\b)${ID})?`;
  const bron = String.raw`(?:only\s+)?${NAAM}${alias}`;
  const lijsten = [...body.matchAll(new RegExp(String.raw`\bfrom\s+${bron}((?:\s*,\s*${bron})+)`, 'gi'))];
  const inLijst = lijsten.flatMap(([, rest = '']) =>
    [...rest.matchAll(new RegExp(String.raw`,\s*(?:only\s+)?(${NAAM})(?!\s*\()`, 'gi'))].map(([, naam = '']) => naam),
  );
  const using = new RegExp(
    String.raw`\b(?:delete\s+from|merge\s+into)\s+${bron}\s+using\s+(?:only\s+)?(${NAAM})(?!\s*\()`,
    'gi',
  );
  const naUsing = [...body.matchAll(using)].map(([, naam = '']) => naam);
  return [...inLijst, ...naUsing].filter((naam) => naam.toLowerCase() !== 'lateral');
}

/**
 * Names without a schema in the body: tables after from/join/insert into/… and function calls.
 * @param {string} body
 * @returns {string[]}
 */
function ongekwalificeerd(body) {
  const eigen = new Set(
    [
      ...body.matchAll(
        new RegExp(
          String.raw`(?:\bwith|,)\s+(?:recursive\s+)?(${ID})\s*(?:\([^()]*\)\s*)?as\s*(?:not\s+)?(?:materialized\s+)?\(`,
          'gi',
        ),
      ),
    ].map(([, naam = '']) => normaal(naam)),
  );
  // extract(epoch from x) and the like: `from` in it names no table.
  const zonderSyntax = body.replace(/\b(?:extract|substring|trim|position|overlay)\s*\([^()]*\)/gi, ' x ');
  const tabel = new RegExp(
    String.raw`(\w+\s+)?\b(?:from|join|insert\s+into|merge\s+into|update|truncate(?:\s+table)?|lock(?:\s+table)?)\s+(?:only\s+)?(${NAAM}|\()`,
    'gi',
  );
  const eersten = [...zonderSyntax.matchAll(tabel)]
    .filter(([, voor = '', naam = '']) => !/^(?:distinct|do|for|key|search_path)\s+$/i.test(voor) && naam !== '(')
    .map(([, , naam = '']) => naam);
  const tabellen = [...eersten, ...extraTabellen(zonderSyntax)]
    .filter((naam) => !naam.includes('.') && !eigen.has(normaal(naam)) && !SYNTAX.has(naam.toLowerCase()))
    .map((naam) => `names ${naam} without a schema; write <schema>.${naam} (e.g. public.user_roles)`);
  const aanroepen = [
    ...body.matchAll(
      new RegExp(String.raw`(?<![\w$."])(?<!\b(?:into|from|join|update|table|only|references)\s+)(${ID})\s*\(`, 'gi'),
    ),
  ]
    .map(([, naam = '']) => naam)
    .filter((naam) => !SYNTAX.has(naam.toLowerCase()) && !eigen.has(normaal(naam)))
    .map(
      (naam) =>
        `calls ${naam}() without a schema; write <schema>.${naam}() (e.g. app.current_user_id() or pg_catalog.now())`,
    );
  return [...new Set([...tabellen, ...aanroepen])];
}

/**
 * @param {Statement} statement
 * @param {RegExpExecArray} m the match of CREATE
 * @returns {string[]}
 */
function definitieFouten({ tekst }, m) {
  const naam = m[2] ?? '';
  const fouten = searchPathFouten(kop(tekst));
  if (!naam.includes('.')) fouten.push(`has no schema; write <schema>.${naam}`);
  return [...fouten, ...ongekwalificeerd(code(tekst, m.index + m[0].length - 1))];
}

/**
 * The argument types between the parentheses from `open`, as Postgres identifies a function (without names, defaults
 * and OUT).
 * @param {string} tekst
 * @param {number} open the index of `(`
 * @returns {string}
 */
function signatuur(tekst, open) {
  const delen = [''];
  let diepte = 0;
  for (const teken of tekst.slice(open).replace(TEKST, "''")) {
    if (teken === '(') diepte += 1;
    if (teken === ')') diepte -= 1;
    if (diepte === 0) break;
    if (teken === ',' && diepte === 1) delen.push('');
    else delen[delen.length - 1] += teken;
  }
  return delen
    .map((deel, i) => (i === 0 ? deel.slice(1) : deel))
    .map((deel) =>
      deel
        .replace(/(?:\s+default\b|\s*=)[\s\S]*$/i, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' '),
    )
    .filter((deel) => deel !== '' && !/^out\s/.test(deel))
    .map((deel) => deel.replace(/^(?:in|inout|variadic)\s+/, '').split(' '))
    .map((woorden) => (woorden.length > 1 && !TYPE_BEGIN.has(woorden[0] ?? '') ? woorden.slice(1) : woorden).join(' '))
    .join(', ');
}

/**
 * @param {Statement} statement
 * @param {RegExpExecArray} create the match of CREATE
 * @param {Map<string, Functie>} functies
 * @returns {{ naam: string, fouten: string[] }}
 */
function verwerkCreate(statement, create, functies) {
  const naam = normaal(create[2] ?? '');
  const secdef = /\bsecurity\s+definer\b/i.test(kop(statement.tekst).replace(TEKST, "''"));
  const sig = signatuur(statement.tekst, create.index + create[0].length - 1);
  const vorige = functies.get(naam);
  const signaturen = new Set([...(vorige?.signaturen ?? []), sig]);
  const andere = [...signaturen].filter((andere) => andere !== sig);
  functies.set(naam, { secdef: secdef || (vorige?.secdef ?? false), eigenaar: vorige?.eigenaar ?? null, signaturen });
  const fouten = secdef ? definitieFouten(statement, create) : [];
  if (andere.length > 0 && (secdef || vorige?.secdef === true))
    fouten.push(
      `has an overload: (${sig}) next to ${andere.map((oud) => `(${oud})`).join(', ')}; a security definer function may not have an overload`,
    );
  return { naam, fouten };
}

/**
 * @param {string} tekst
 * @param {Map<string, Functie>} functies
 */
function verwerkDrop(tekst, functies) {
  const drop = DROP.exec(tekst);
  if (drop === null) return;
  const naam = normaal(drop[1] ?? '');
  const functie = functies.get(naam);
  const open = drop.index + drop[0].length;
  if (functie !== undefined && /^\s*\(/.test(tekst.slice(open))) {
    functie.signaturen.delete(signatuur(tekst, tekst.indexOf('(', open)));
    if (functie.signaturen.size > 0) return;
  }
  functies.delete(naam);
}

/**
 * Processes one statement: definitions, owners and drops in `functies`; returns errors in the definition.
 * @param {Statement} statement
 * @param {Map<string, Functie>} functies
 * @returns {{ naam: string | null, fouten: string[] }}
 */
function verwerk(statement, functies) {
  const { tekst } = statement;
  const create = CREATE.exec(tekst);
  if (create !== null) return verwerkCreate(statement, create, functies);
  const alter = ALTER.exec(tekst);
  const naam = normaal(alter?.[1] ?? '');
  const functie = functies.get(naam);
  if (alter === null || functie === undefined) {
    verwerkDrop(tekst, functies);
    return { naam: null, fouten: [] };
  }
  const eigenaar = /\bowner\s+to\s+("?[\w$]+"?)/i.exec(tekst)?.[1];
  if (eigenaar !== undefined) functie.eigenaar = normaal(eigenaar);
  if (/\bsecurity\s+definer\b/i.test(tekst))
    return { naam, fouten: ['is made security definer via alter; set it in create function with search_path'] };
  // Spec migratiepoorten, rule 8: the search_path of a security definer function is only in the definition.
  // Also with the name between quotes (`set "search_path" = …`, review K2).
  if (functie.secdef && /\b(?:set\s+"?search_path\b|reset\s+(?:"?search_path\b|all\b))/i.test(tekst))
    return {
      naam,
      fouten: [
        "changes search_path through alter; the value belongs in create function (`set search_path = ''`), not in alter (R-DB-09)",
      ],
    };
  return { naam, fouten: [] };
}

/**
 * Fail-closed: `security definer` in a place the check does not read as a create (do block, dynamic SQL, text).
 * @param {string} tekst
 */
function onbewaakt(tekst) {
  const aantal = tekst.match(/\bsecurity\s+definer\b/gi)?.length ?? 0;
  const create = CREATE.test(tekst) && /\bsecurity\s+definer\b/i.test(kop(tekst).replace(TEKST, "''"));
  return aantal > (create ? 1 : 0);
}

/** @typedef {{ definer: boolean, eigenaar: string | null }} View */

/**
 * Whether a view option is on: without a value, or with a value Postgres reads as true (also between quotes).
 * @param {string} tekst the create statement
 * @param {RegExpExecArray} m the match of CREATE_VIEW
 * @param {string} sleutel e.g. security_invoker
 */
function optieAan(tekst, m, sleutel) {
  // Only directly after the name (and a possible column list), so a string in the select never passes for options.
  const rest = zonderBodies(tekst.slice(m.index + m[0].length));
  const opties = /^\s*(?:\([^)]*\)\s*)?with\s*\(([^)]*)\)\s*as\b/i.exec(rest)?.[1] ?? '';
  return opties.split(',').some((optie) => {
    const [naam = '', ...waarde] = optie.split('=');
    if (naam.trim().toLowerCase() !== sleutel) return false;
    if (waarde.length === 0) return true;
    return WAAR.has(
      waarde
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
 * @param {string} tekst
 * @param {RegExpExecArray} m the match of CREATE_VIEW
 * @returns {string[]}
 */
function definerViewFouten(tekst, m) {
  const naam = m[4] ?? '';
  const body = zonderBodies(tekst.slice(m.index + m[0].length)).replace(TEKST, "''");
  const select = body.slice(/\bas\b/i.exec(body)?.index ?? 0);
  const fouten = [];
  if (!naam.includes('.')) fouten.push(`has no schema; write <schema>.${naam}`);
  if (!optieAan(tekst, m, 'security_barrier')) {
    fouten.push('reads with the rights of its owner without `security_barrier`; write `with (security_barrier)`');
  }
  if (/\b(?:union|except|intersect)\b/i.test(select)) {
    fouten.push(
      'combines selects (union, except or intersect): the check cannot see whether every branch has an actor filter; split the view or use security_invoker',
    );
  }
  if (!/\bapp\s*\.\s*[a-z_]\w*\s*\(/i.test(/\bwhere\b([\s\S]*)$/i.exec(select)?.[1] ?? '')) {
    fouten.push(
      'does not filter on the actor: the where calls no function from schema app (e.g. `(select app.is_mfa_admin())`)',
    );
  }
  return [...fouten, ...ongekwalificeerd(select)];
}

/**
 * Fail-closed: creating a view, or switching owner and options of a view or table, in a place the check does not read.
 * @param {string} tekst
 * @param {boolean} create the statement itself is a create view that the check reads
 */
function viewOnbewaakt(tekst, create) {
  const views = tekst.match(VIEW_OVERAL)?.length ?? 0;
  const alters = tekst.match(ALTER_VIEW_OVERAL)?.length ?? 0;
  return views > (create ? 1 : 0) || alters > (ALTER_VIEW.test(tekst) ? 1 : 0);
}

/**
 * @param {string} tekst
 * @param {RegExpExecArray} create
 * @param {Map<string, View>} views
 */
function createView(tekst, create, views) {
  const naam = normaal(create[4] ?? '');
  if (create[3] !== undefined) {
    return {
      naam: null,
      fouten: [`${naam} is a materialized view: no RLS and no actor; use a plain view or table`],
    };
  }
  const invoker = optieAan(tekst, create, 'security_invoker');
  const vorige = views.get(naam);
  views.set(naam, { definer: !invoker, eigenaar: create[1] === undefined ? null : (vorige?.eigenaar ?? null) });
  return { naam, fouten: invoker ? [] : definerViewFouten(tekst, create).map((fout) => `${naam} ${fout}`) };
}

/**
 * @param {string} tekst
 * @param {Map<string, View>} views
 * @returns {{ naam: string | null, fouten: string[] }}
 */
function verwerkView(tekst, views) {
  const create = CREATE_VIEW.exec(tekst);
  if (viewOnbewaakt(tekst, create !== null)) {
    return {
      naam: null,
      fouten: [
        'creates or changes a view (or owner and options) in a place the check does not read (e.g. in a do block or dynamic SQL); write it as its own statement',
      ],
    };
  }
  if (create !== null) return createView(tekst, create, views);
  const drop = DROP_VIEW.exec(tekst);
  if (drop !== null) {
    for (const [naam] of (drop[1] ?? '').matchAll(new RegExp(NAAM, 'gi'))) views.delete(normaal(naam));
    return { naam: null, fouten: [] };
  }
  return alterView(tekst, views);
}

/**
 * Switching the owner is allowed; options, name and schema of a tracked view only through drop and create (or replace).
 * @param {string} tekst
 * @param {Map<string, View>} views
 * @returns {{ naam: string | null, fouten: string[] }}
 */
function alterView(tekst, views) {
  const alter = ALTER_VIEW.exec(tekst);
  const naam = normaal(alter?.[1] ?? '');
  const view = views.get(naam);
  if (alter === null || view === undefined) return { naam: null, fouten: [] };
  const eigenaar = /\bowner\s+to\s+("?[\w$]+"?)/i.exec(tekst)?.[1];
  if (eigenaar !== undefined) view.eigenaar = normaal(eigenaar);
  if (/\b(?:set|reset)\s*\(/i.test(tekst)) {
    return {
      naam,
      fouten: [
        `${naam} changes view options through alter; do it with create or replace view (security_invoker on, or a definer view with barrier, actor filter and owner ${EIGENAAR})`,
      ],
    };
  }
  if (/\brename\s+to\b|\bset\s+schema\b/i.test(tekst)) {
    return {
      naam,
      fouten: [`${naam} is renamed or moved; drop the view and create it again under the new name`],
    };
  }
  return { naam, fouten: [] };
}

/**
 * Views (rules 5–8), per migration; the owner counts at the end of the migration.
 * @param {readonly Migratie[]} migraties in order (version)
 * @returns {string[]}
 */
export function viewRegels(migraties) {
  /** @type {Map<string, View>} */
  const views = new Map();
  return migraties.flatMap(({ naam: bestand, sql }) => {
    const pad = shown(`${DIR}/${bestand}`);
    /** @type {Map<string, string>} */
    const geraakt = new Map();
    const fouten = statements(upDeel(sql)).flatMap((statement) => {
      const waar = `${pad}:${statement.regel}`;
      const { naam, fouten: eigen } = verwerkView(statement.tekst, views);
      if (naam !== null && !geraakt.has(naam)) geraakt.set(naam, waar);
      return eigen.map((fout) => `${waar}: ${oneLine(fout)}`);
    });
    const eigenaarFouten = [...geraakt]
      .filter(([naam]) => views.get(naam)?.definer === true && views.get(naam)?.eigenaar !== EIGENAAR)
      .map(
        ([naam, waar]) =>
          `${waar}: ${oneLine(`${naam} reads with the rights of its owner, but that is not ${EIGENAAR}; put \`alter view ${naam} owner to ${EIGENAAR}\` in the same migration`)}`,
      );
    return [...fouten, ...eigenaarFouten];
  });
}

/**
 * What is wrong with the owner of a security definer function that does not belong to app_definer.
 * @param {string} naam
 * @param {string | null} eigenaar
 */
function ownerFault(naam, eigenaar) {
  return eigenaar === null
    ? `${naam} is security definer without owner ${EIGENAAR}; put \`alter function ${naam}(…) owner to ${EIGENAAR}\` in the same migration`
    : `${naam} is security definer with owner ${eigenaar}; the owner is ${EIGENAAR}`;
}

/**
 * @param {readonly Migratie[]} migraties in order (version)
 * @returns {string[]}
 */
export function secdefRegels(migraties) {
  /** @type {Map<string, Functie>} */
  const functies = new Map();
  return migraties.flatMap(({ naam: bestand, sql }) => {
    const pad = shown(`${DIR}/${bestand}`);
    /** @type {Map<string, string>} */
    const geraakt = new Map();
    const fouten = statements(upDeel(sql)).flatMap((statement) => {
      const waar = `${pad}:${statement.regel}`;
      const { naam, fouten: eigen } = verwerk(statement, functies);
      if (naam !== null && !geraakt.has(naam)) geraakt.set(naam, waar);
      if (eigen.length === 0 && onbewaakt(statement.tekst))
        return [
          `${waar}: security definer outside a create function or procedure the check reads (e.g. in a do block or dynamic SQL); write an own create function`,
        ];
      return eigen.map((fout) => `${waar}: ${oneLine(`${naam ?? '?'} ${fout}`)}`);
    });
    const eigenaarFouten = [...geraakt]
      .map(([naam, waar]) => ({ naam, waar, functie: functies.get(naam) }))
      .filter(({ functie }) => functie !== undefined && functie.secdef && functie.eigenaar !== EIGENAAR)
      .map(({ naam, waar, functie }) => `${waar}: ${oneLine(ownerFault(naam, functie?.eigenaar ?? null))}`);
    return [...fouten, ...eigenaarFouten];
  });
}

/**
 * @param {string} [root]
 * @returns {string[]}
 */
export function secdefFouten(root = '.') {
  const dir = path.join(root, DIR);
  const migraties = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .sort()
    .map((naam) => ({ naam, sql: readFileSync(path.join(dir, naam), 'utf8') }));
  return [...secdefRegels(migraties), ...viewRegels(migraties)];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const fouten = secdefFouten();
    if (fouten.length > 0) {
      console.error(`✗ check:secdef\n${fouten.map((fout) => `  - ${fout}`).join('\n')}`);
      process.exit(1);
    }
    console.info(
      `✓ check:secdef: every security definer function in ${DIR} has search_path '', and every security definer function and definer view has names with a schema and owner ${EIGENAAR}`,
    );
  } catch (error) {
    console.error(`✗ check:secdef\n  - ${oneLine(error instanceof Error ? error.message : String(error))}`);
    process.exit(1);
  }
}
