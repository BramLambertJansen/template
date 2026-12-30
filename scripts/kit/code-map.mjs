#!/usr/bin/env node
// The code map (docs/template/specs/code-map.md): `node scripts/kit/code-map.mjs [word...] [--all] [--json]` tells where
// something is in the code, and without a word which areas the app has. Computed from the files at every call, nothing
// is written. Ships to apps, so it imports only `node:` modules, postgres-tokens.mjs and, for a search, typescript.
// With `--components` it searches the components on what they do (docs/template/specs/component-search.md), through
// component-search.mjs. `facts.mjs where` calls `codeMap`.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lexPostgres } from './postgres-tokens.mjs';

export const MAX_FILES_PER_GROUP = 6;
export const MAX_NAMES_PER_FILE = 4;
export const MAX_NAME_CHARS = 80;
export const MAX_USERS_PER_FILE = 2;
export const MAX_ANSWER_BYTES = 6144;
export const MAX_MESSAGE_WORDS = 80;
const MAX_GIT_BYTES = 256 * 1024 * 1024;

const SNAPSHOT = 'db/schema.snapshot.sql';
const CODE = /\.(ts|tsx|mjs|js)$/;
const READABLE = /\.(ts|tsx|mjs|js|md|sql)$/;
const TEST = /\.(test|test-helper)\.|^(test|e2e|db\/tests)\//;
const USAGE = 'node scripts/kit/code-map.mjs';

// First rule that fits decides the group; `ORDER` is the order in the answer.
/** @type {readonly [string, RegExp][]} */
const RULES = [
  ['tests', TEST],
  ['documents', /\.md$/],
  ['core', /^src\/core\//],
  ['database', /^(db|src\/api\/db)\//],
  ['shared', /^src\/shared\//],
  ['API', /^src\/api\//],
  ['screen', /^src\/web\//],
];
const ORDER = ['documents', 'database', 'shared', 'API', 'screen', 'core', 'other', 'tests'];

/** @typedef {typeof import('typescript')} Ts */
/** @typedef {{ name: string, line: number, reexport?: boolean, unqualified?: string }} Name `unqualified`: without schema */
/** @typedef {{ path: string, text: string | null }} Entry */
/** @typedef {Name & { keys: string[], bare: string[] }} Keyed `bare`: the keys without a database schema */
/** @typedef {{ path: string, names: Keyed[], matched: string[], exact: number, place: number, reexport: number, users: string[] }} Hit */
/** @typedef {{ status: number, stdout: string, stderr: string }} Answer */
/** @typedef {{ cwd?: string, command?: string, allFlag?: string }} Options */
/** @typedef {{ words: string[], all: boolean, json: boolean, command: string, allFlag: string }} Call */

// ---------------------------------------------------------------------------------------------------------------------
// Keys

// Parts of a word, path segment or name: `IDs`, `HTTP` before `Server`, camel humps, other letters and digits.
const PART = /\p{Lu}{2,}s(?!\p{Ll})|\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}+|\p{L}+|\p{N}+/gu;

/** @param {string} token the key that both sides are compared on: singular and plural give the same */
export function keyOf(token) {
  const single = (/** @type {string} */ word) =>
    word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
  let key = token.toLowerCase();
  if (key.length > 2) key = single(key);
  key = key.replace(/ie$/, 'y').replace(/(s|x|z|ch|sh)e$/, '$1');
  return key.length > 3 ? single(key) : key;
}

/** @param {string} text @returns {string[]} the parts in lower case, as typed */
const partsOf = (text) => (text.match(PART) ?? []).map((part) => part.toLowerCase());

/** @param {string} text */
export const keysOf = (text) => (text.match(PART) ?? []).map(keyOf);

// ---------------------------------------------------------------------------------------------------------------------
// Names

/** @typedef {{ node: import('typescript').Node, text: string, reexport?: boolean }} Found a name and where it stands */

/**
 * The identifiers a binding declares, also destructured.
 * @param {Ts} ts @param {import('typescript').BindingName} name
 * @returns {import('typescript').Identifier[]}
 */
function bound(ts, name) {
  if (ts.isIdentifier(name)) return [name];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bound(ts, element.name) : []));
}

/**
 * `export { a, b as c } [from]` and `export * as ns from`; a bare `export *` gives no name.
 * @param {Ts} ts @param {import('typescript').ExportDeclaration} statement @param {Set<string>} imported
 */
function specified(ts, statement, imported) {
  const clause = statement.exportClause;
  if (clause === undefined) return [];
  if (ts.isNamespaceExport(clause)) return [{ node: clause.name, reexport: true }];
  return clause.elements.map((element) => ({
    node: element.name,
    reexport: statement.moduleSpecifier !== undefined || imported.has((element.propertyName ?? element.name).text),
  }));
}

/**
 * The nodes that a statement with the `export` modifier declares.
 * @param {Ts} ts @param {import('typescript').Statement} statement
 * @returns {(import('typescript').Identifier | import('typescript').StringLiteral)[]}
 */
function declared(ts, statement) {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.flatMap((declaration) => bound(ts, declaration.name));
  const name = 'name' in statement ? statement.name : undefined;
  if (name === undefined || typeof name !== 'object' || name === null) return [];
  const node = /** @type {import('typescript').Node} */ (name);
  return ts.isIdentifier(node) || ts.isStringLiteral(node) ? [node] : [];
}

/**
 * @param {Ts} ts @param {import('typescript').Statement} statement
 * @param {Set<string>} imported the names that the file imports
 * @returns {Found[]}
 */
function exportNames(ts, statement, imported) {
  if (ts.isExportDeclaration(statement))
    return specified(ts, statement, imported).map(({ node, reexport }) => ({ node, text: node.text, reexport }));
  if (ts.isExportAssignment(statement)) {
    if (statement.isExportEquals === true) return [];
    const local = ts.isIdentifier(statement.expression) ? [{ node: statement, text: statement.expression.text }] : [];
    return [...local, { node: statement, text: 'default' }];
  }
  const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
  if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
  const names = declared(ts, statement).map((node) => ({ node, text: node.text }));
  const isDefault = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  return isDefault ? [...names, { node: statement, text: 'default' }] : names;
}

/** @param {Ts} ts @param {import('typescript').Expression} expression without `as`, `satisfies`, `await` and parentheses */
function bare(ts, expression) {
  let node = expression;
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAwaitExpression(node)
  )
    node = node.expression;
  return node;
}

/** @param {Ts} ts @param {import('typescript').ObjectLiteralExpression} object */
function properties(ts, object) {
  return new Map(
    object.properties.flatMap((property) => {
      const name = property.name;
      if (name === undefined || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) return [];
      return [[name.text, { name, value: ts.isPropertyAssignment(property) ? property.initializer : undefined }]];
    }),
  );
}

/**
 * `METHOD /path` and the permission of a `defineContract({…})`.
 * @param {Ts} ts @param {import('typescript').ObjectLiteralExpression} object
 */
function contractNames(ts, object) {
  const found = properties(ts, object);
  const literal = (/** @type {string} */ key) => {
    const wrapped = found.get(key)?.value;
    const value = wrapped === undefined ? undefined : bare(ts, wrapped);
    return value !== undefined && ts.isStringLiteralLike(value) ? value : undefined;
  };
  const [method, route, permission] = [literal('method'), literal('path'), literal('permission')];
  const call = method && route ? [{ node: route, text: `${method.text} ${route.text}` }] : [];
  return permission ? [...call, { node: permission, text: permission.text }] : call;
}

/** @param {Ts} ts @param {import('typescript').Expression | undefined} list */
function strings(ts, list) {
  const array = list === undefined ? undefined : bare(ts, list);
  if (array === undefined || !ts.isArrayLiteralExpression(array)) return [];
  return array.elements.filter((element) => ts.isStringLiteralLike(element)).map((node) => ({ node, text: node.text }));
}

/** @param {Ts} ts @param {import('typescript').Expression | undefined} table */
function keys(ts, table) {
  if (table === undefined || !ts.isObjectLiteralExpression(table)) return [];
  return [...properties(ts, table)].map(([text, { name }]) => ({ node: name, text }));
}

// The permission tables that are a constant of their own (src/core/shared/permissions.ts, src/shared/permissions.ts).
const PERMISSION_TABLES = new Set(['kitPermissions', 'ownPermissions']);

/** @param {Ts} ts @param {import('typescript').Expression} expression a top-level value */
function calledNames(ts, expression) {
  const call = bare(ts, expression);
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return [];
  const args = call.arguments.map((argument) => bare(ts, argument));
  const [first] = args;
  if (call.expression.text === 'defineErrorCodes') return strings(ts, first);
  if (call.expression.text === 'defineContract' && first && ts.isObjectLiteralExpression(first))
    return contractNames(ts, first);
  // The second argument, when the table is written inline; the third holds grants, which name no new permission.
  if (call.expression.text === 'definePermissions') return keys(ts, args[1]);
  return [];
}

/**
 * The contracts that a factory makes (src/core/shared/account/contracts.ts): every `defineContract` inside a function.
 * @param {Ts} ts @param {import('typescript').Node} node
 * @returns {Found[]}
 */
function factoryContracts(ts, node) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineContract')
    return calledNames(ts, node);
  /** @type {Found[]} */
  const found = [];
  ts.forEachChild(node, (child) => {
    found.push(...factoryContracts(ts, child));
  });
  return found;
}

/**
 * Contracts, permission keys and error codes of one top-level statement.
 * @param {Ts} ts @param {import('typescript').Statement} statement
 * @returns {Found[]}
 */
function registered(ts, statement) {
  if (ts.isExpressionStatement(statement) || ts.isExportAssignment(statement))
    return calledNames(ts, statement.expression);
  if (ts.isFunctionDeclaration(statement)) return factoryContracts(ts, statement);
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(
    /** @returns {Found[]} */ ({ name, initializer }) => {
      if (initializer === undefined) return [];
      const constant = ts.isIdentifier(name) ? name.text : '';
      if (constant === 'coreErrorCodes') return strings(ts, initializer);
      if (PERMISSION_TABLES.has(constant)) return keys(ts, bare(ts, initializer));
      return calledNames(ts, initializer);
    },
  );
}

/** @param {Ts} ts @param {import('typescript').SourceFile} source @returns {Set<string>} */
function importedNames(ts, source) {
  return new Set(
    source.statements.filter(ts.isImportDeclaration).flatMap(({ importClause }) => {
      const named = importClause?.namedBindings;
      const own = importClause?.name ? [importClause.name.text] : [];
      if (named === undefined) return own;
      if (ts.isNamespaceImport(named)) return [...own, named.name.text];
      return [...own, ...named.elements.map((element) => element.name.text)];
    }),
  );
}

/** @param {string} file @param {string} text @param {Ts} ts @returns {Name[]} */
function codeNames(file, text, ts) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const imported = importedNames(ts, source);
  const found = source.statements.flatMap((statement) => [
    ...exportNames(ts, statement, imported),
    ...registered(ts, statement),
  ]);
  return found.map(({ node, text: name, reexport = false }) => ({
    name,
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    reexport,
  }));
}

/** @param {import('./postgres-tokens.mjs').Token | undefined} token */
const word = (token) => (token?.kind === 'word' ? token.text.toLowerCase() : undefined);

/** @param {import('./postgres-tokens.mjs').Token} token */
const identifier = (token) =>
  token.kind === 'qname' ? token.text.slice(1, -1).replaceAll('""', '"') : token.text.toLowerCase();

const CREATE_WORDS = new Set(['or', 'replace', 'unlogged', 'global', 'local', 'temp', 'temporary', 'materialized']);

/**
 * The table, view or function that a `CREATE` at `start` makes, or null.
 * @param {import('./postgres-tokens.mjs').Token[]} tokens without comments @param {number} start
 * @returns {Name | null}
 */
function created(tokens, start) {
  let i = start + 1;
  while (CREATE_WORDS.has(word(tokens[i]) ?? '') || word(tokens[i]) === 'recursive') i += 1;
  if (!['table', 'view', 'function'].includes(word(tokens[i]) ?? '')) return null;
  i += 1;
  if (word(tokens[i]) === 'if') i += 3;
  const first = tokens[i];
  if (first === undefined) return null;
  const second = tokens[i + 1]?.text === '.' ? tokens[i + 2] : undefined;
  if (second === undefined) return { name: identifier(first), line: first.line };
  const unqualified = identifier(second);
  return { name: `${identifier(first)}.${unqualified}`, line: first.line, unqualified };
}

/** @typedef {{ names: Name[], stopped: number | null, unread?: boolean }} Names `unread`: not one token */

/** @param {string} text @returns {Names} */
function sqlNames(text) {
  // pg_dump writes this default and lexPostgres refuses every mention; blanking it keeps the line numbers.
  const lexed = lexPostgres(text.replace(/^SET standard_conforming_strings = on;(?=\r?$)/m, ''));
  const tokens = lexed.tokens.filter((token) => token.kind !== 'comment');
  const names = tokens.flatMap((token, i) => {
    const starts = word(token) === 'create' && (i === 0 || tokens[i - 1]?.text === ';');
    const name = starts ? created(tokens, i) : null;
    return name === null ? [] : [name];
  });
  return { names, stopped: lexed.error, unread: lexed.tokens.length === 0 };
}

/** @param {string} text @returns {Name[]} the first `# ` heading outside a code fence */
function heading(text) {
  let fenced = false;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && line.startsWith('# ')) return [{ name: line.slice(2).trim(), line: index + 1 }];
  }
  return [];
}

/**
 * The names of one file with their line; `stopped` is the line where reading the snapshot stopped.
 * @param {string} file repo-relative @param {string} text @param {Ts} ts
 * @returns {Names}
 */
export function namesOf(file, text, ts) {
  if (file === SNAPSHOT) return sqlNames(text);
  if (file.endsWith('.md')) return { names: heading(text), stopped: null };
  return { names: CODE.test(file) ? codeNames(file, text, ts) : [], stopped: null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Files

/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_BYTES,
    stdio: ['ignore', 'pipe', 'pipe'],
    // English, so that "not a git repository" is recognised.
    env: { ...process.env, LC_ALL: 'C' },
  });

/** @param {unknown} error of a git call @returns {string} the message of the map */
function gitFailure(error) {
  const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr ?? '') : '';
  if (stderr.includes('not a git repository')) return '✗ not a git repository';
  const [first] = stderr.split('\n');
  return `✗ ${first || (error instanceof Error ? error.message : String(error))}`;
}

/** @param {string} file absolute */
function exists(file) {
  try {
    lstatSync(file);
    return true;
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}

/**
 * The repo around `cwd` and its files that exist and are not ignored, without generated ones.
 * @param {string} cwd @returns {{ root: string, files: string[] } | { failure: string }}
 */
function listing(cwd) {
  try {
    const root = realpathSync(git(cwd, ['rev-parse', '--show-toplevel']).replace(/\r?\n$/, ''));
    const listed = new Set(git(root, ['ls-files', '-co', '--exclude-standard', '-z']).split('\0'));
    const files = [...listed].filter(
      (file) => file !== '' && !file.endsWith('.gen.ts') && exists(path.join(root, file)),
    );
    return { root, files };
  } catch (error) {
    return { failure: gitFailure(error) };
  }
}

/**
 * The text of a plain file of a readable kind; null for another kind, a symlink (also on the way) or an unreadable one.
 * @param {string} root @param {string} file
 */
function textOf(root, file) {
  if (!READABLE.test(file)) return null;
  const absolute = path.join(root, file);
  let fd = -1;
  try {
    // One descriptor for the check and the reading, so the file cannot be swapped in between.
    fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (realpathSync(absolute) !== absolute || !fstatSync(fd).isFile()) return null;
    return readFileSync(fd, 'utf8');
  } catch {
    return null;
  } finally {
    if (fd !== -1) closeSync(fd);
  }
}

/** @param {string} root @returns {[string, string][]} the `imports` of the root package.json with a text target */
function aliases(root) {
  try {
    const { imports = {} } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    return Object.entries(imports).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : []));
  } catch {
    return [];
  }
}

/**
 * The order of Node for `imports`: an exact key, then the longest part before the `*`, then the longest key.
 * @param {[string, string]} a @param {[string, string]} b
 */
function specificFirst([a], [b]) {
  const prefix = (/** @type {string} */ key) => (key.includes('*') ? key.indexOf('*') : Infinity);
  if (prefix(a) !== prefix(b)) return prefix(a) > prefix(b) ? -1 : 1;
  return b.length - a.length;
}

/** @param {string} from @param {string} spec @param {[string, string][]} imports sorted @returns {string | null} */
function specPath(from, spec, imports) {
  if (spec.startsWith('.')) return path.posix.join(path.posix.dirname(from), spec);
  for (const [key, target] of imports) {
    const [head = '', tail] = key.split('*');
    if (tail === undefined ? spec !== key : !(spec.startsWith(head) && spec.endsWith(tail))) continue;
    const rest = tail === undefined ? '' : spec.slice(head.length, spec.length - tail.length);
    return path.posix.normalize(target.replaceAll('*', () => rest));
  }
  return null;
}

const ENDINGS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx', '/index.mjs', '/index.js'];

/** @param {string} target @param {Set<string>} files */
function resolved(target, files) {
  const candidates = ENDINGS.map((ending) => `${target.replace(/\/$/, '')}${ending}`);
  if (target.endsWith('.js')) candidates.push(`${target.slice(0, -3)}.ts`, `${target.slice(0, -3)}.tsx`);
  return candidates.find((candidate) => files.has(candidate));
}

/**
 * For every file the code files that import it, files that are no test first.
 * @param {string} root @param {Entry[]} entries @param {Ts} ts
 */
function importers(root, entries, ts) {
  const files = new Set(entries.map((entry) => entry.path));
  const imports = aliases(root).sort(specificFirst);
  /** @type {Map<string, Set<string>>} */
  const users = new Map();
  for (const { path: from, text } of entries) {
    if (text === null || !CODE.test(from)) continue;
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
      const target = specPath(from, fileName, imports);
      const file = target === null ? undefined : resolved(target, files);
      if (file === undefined || file === from) continue;
      users.set(file, (users.get(file) ?? new Set()).add(from));
    }
  }
  const rank = (/** @type {string} */ file) => (TEST.test(file) ? 1 : 0);
  return new Map([...users].map(([file, set]) => [file, [...set].sort((a, b) => rank(a) - rank(b) || compare(a, b))]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Search

/** @param {string} a @param {string} b */
function compare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** @param {string} file the path parts of a file as keys */
function pathKeys(file) {
  const parts = file.split('/');
  const base = parts.pop() ?? '';
  // The base name ends at the first dot; a leading dot belongs to it.
  const dot = base.indexOf('.', 1);
  const stem = dot === -1 ? base : base.slice(0, dot);
  return { stem: keysOf(stem), ext: keysOf(base.slice(stem.length)), folders: parts.flatMap(keysOf) };
}

/**
 * How one word fits the path: whole base name, part of it, folder, or (3) a name only.
 * @param {string} key @param {ReturnType<typeof pathKeys>} parts @param {string[]} words
 */
function placeOf(key, parts, words) {
  if (parts.stem.includes(key)) return parts.stem.every((part) => words.includes(part)) ? 0 : 1;
  if (parts.ext.includes(key)) return 1;
  return parts.folders.includes(key) ? 2 : 3;
}

/** @typedef {{ words: string[], typed: string[] }} Query `words`: unique keys; `typed`: the parts as typed */

/**
 * @param {string} file @param {Name[]} names @param {Query} query
 * @returns {Hit | null}
 */
function match(file, names, { words, typed }) {
  const parts = pathKeys(file);
  const all = names.map((name) => ({ ...name, keys: keysOf(name.name), bare: keysOf(name.unqualified ?? name.name) }));
  const found = all.filter((name) => words.some((key) => name.keys.includes(key)));
  const inPath = new Set([...parts.stem, ...parts.ext, ...parts.folders]);
  const matched = words.filter((key) => inPath.has(key) || found.some((name) => name.keys.includes(key)));
  if (matched.length === 0) return null;
  const same = (/** @type {string[]} */ keys) =>
    words.every((key) => keys.includes(key)) && keys.every((key) => words.includes(key));
  const exact = (/** @type {Keyed} */ name) => same(name.keys) || same(name.bare);
  const count = (/** @type {Keyed} */ name) => words.filter((key) => name.keys.includes(key)).length;
  // Singular and plural share a key, so among equals the name written as typed goes first.
  const asTyped = (/** @type {Keyed} */ name) =>
    partsOf(name.unqualified ?? name.name).join(' ') === typed.join(' ') ? 1 : 0;
  found.sort(
    (a, b) => Number(exact(b)) - Number(exact(a)) || asTyped(b) - asTyped(a) || count(b) - count(a) || a.line - b.line,
  );
  return {
    path: file,
    names: found,
    matched,
    exact: found.some(exact) ? 0 : 1,
    place: Math.max(...matched.map((key) => placeOf(key, parts, words))),
    reexport: found.length > 0 && found.every((name) => name.reexport === true) ? 1 : 0,
    users: [],
  };
}

/** @param {Hit} a @param {Hit} b the order inside a group */
function better(a, b) {
  return (
    b.matched.length - a.matched.length ||
    a.exact - b.exact ||
    a.place - b.place ||
    a.reexport - b.reexport ||
    b.users.length - a.users.length ||
    compare(a.path, b.path)
  );
}

/** @param {string} file @param {Names} read */
function stoppedWarning(file, read) {
  const missing = read.unread === true ? 'all database names are missing' : 'names from there on are missing';
  return `⚠ ${file}: reading stopped at line ${read.stopped}; ${missing}\n`;
}

/**
 * The files that match a word; a file is parsed only when its text holds one.
 * @param {Entry[]} entries @param {Query} query @param {Ts} ts
 */
function matches(entries, query, ts) {
  // Without the final y after a consonant, so that `category` also finds `categories`.
  const needles = query.words.map((key) => (/[^aeiou\d]y$/.test(key) ? key.slice(0, -1) : key));
  let parsed = 0;
  let warning = '';
  const hits = entries.flatMap(({ path: file, text }) => {
    const lower = text?.toLowerCase() ?? '';
    /** @type {Name[]} */
    let names = [];
    if (text !== null && needles.some((needle) => lower.includes(needle))) {
      const read = namesOf(file, text, ts);
      names = read.names;
      parsed += 1;
      if (read.stopped !== null) warning = stoppedWarning(file, read);
    }
    const hit = match(file, names, query);
    return hit === null ? [] : [hit];
  });
  return { hits, parsed, warning };
}

/** @param {string} file */
const groupOf = (file) => RULES.find(([, rule]) => rule.test(file))?.[0] ?? 'other';

/** @param {Hit} hit @param {boolean} all the entry of one file, with the limits unless `all` */
function fileEntry(hit, all) {
  const names = all ? hit.names : hit.names.slice(0, MAX_NAMES_PER_FILE);
  const entry = {
    path: hit.path,
    line: names[0]?.line ?? 1,
    names: names.map(({ name, line }) => ({ name, line })),
    moreNames: hit.names.length - names.length,
  };
  if (!CODE.test(hit.path)) return entry;
  const users = all ? hit.users : hit.users.slice(0, MAX_USERS_PER_FILE);
  return { ...entry, usedBy: hit.users.length, users };
}

/** @typedef {ReturnType<typeof fileEntry>} FileEntry */
/** @typedef {{ name: string, total: number, files: FileEntry[] }} Group */

/** @param {Hit[]} hits @param {boolean} all @returns {Group[]} */
function grouped(hits, all) {
  return ORDER.flatMap((name) => {
    const own = hits.filter((hit) => groupOf(hit.path) === name).sort(better);
    if (own.length === 0) return [];
    const shown = all ? own : own.slice(0, MAX_FILES_PER_GROUP);
    return [{ name, total: own.length, files: shown.map((hit) => fileEntry(hit, all)) }];
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Rendering

/** @param {FileEntry} entry @param {boolean} all with `--all` a name stays whole */
function fileLine(entry, all) {
  const names = entry.names.map(({ name }) => (all ? name : [...name].slice(0, MAX_NAME_CHARS).join('')));
  if (entry.moreNames > 0) names.push(`+${entry.moreNames}`);
  let line = `- ${entry.path}:${entry.line}${names.length > 0 ? ` · ${names.join(', ')}` : ''}`;
  if (!('usedBy' in entry)) return line;
  const users = [...entry.users];
  if (entry.usedBy > users.length) users.push(`+${entry.usedBy - users.length}`);
  line += ` · used by ${entry.usedBy}`;
  return users.length > 0 ? `${line} (${users.join(', ')})` : line;
}

/** @param {string[]} lines */
const joined = (lines) => `${lines.join('\n')}\n`;

/**
 * The text answer within the byte limit: the last line of the group with the most lines goes first.
 * @param {Group[]} groups @param {string | null} intro @param {Call} call
 */
function answerText(groups, intro, call) {
  const blocks = groups.map((group) => ({ ...group, lines: group.files.map((entry) => fileLine(entry, call.all)) }));
  for (;;) {
    const text = joined([
      ...(intro === null ? [] : [intro]),
      ...blocks.flatMap(({ name, total, lines }) => {
        const left = total - lines.length;
        return [`${name} (${total})`, ...lines, ...(left > 0 ? [`… ${left} more in ${name}: ${call.allFlag}`] : [])];
      }),
    ]);
    const most = Math.max(...blocks.map((block) => block.lines.length));
    if (call.all || most === 0 || Buffer.byteLength(text) <= MAX_ANSWER_BYTES) return text;
    blocks.findLast((block) => block.lines.length === most)?.lines.pop();
  }
}

/** @param {object} where */
const asJson = (where) => `${JSON.stringify({ where }, null, 2)}\n`;

/** @param {Call} call @param {{ root: string, entries: Entry[] }} repo @param {Ts} ts @returns {Answer} */
function search(call, { root, entries }, ts) {
  const words = [...new Set(call.words.flatMap(keysOf))];
  const found = matches(entries, { words, typed: call.words.flatMap(partsOf) }, ts);
  const full = found.hits.filter((hit) => hit.matched.length === words.length);
  const step = full.length > 0 ? 1 : 2;
  const hits = step === 1 ? full : found.hits;
  if (hits.length > 0) {
    const users = importers(root, entries, ts);
    for (const hit of hits) hit.users = users.get(hit.path) ?? [];
  }
  const groups = grouped(hits, call.all);
  const status = groups.length > 0 ? 0 : 1;
  const given = call.words.flatMap((arg) => arg.split(/[\s-]+/)).filter(Boolean);
  const read = entries.filter((entry) => entry.text !== null).length;
  if (call.json) {
    const stdout = asJson({ words: given, step, read, parsed: found.parsed, groups });
    return { status, stdout, stderr: found.warning };
  }
  if (groups.length === 0) return nothing(call, found.warning);
  const intro = step === 2 ? 'No file matches all words; these match at least one:' : null;
  return { status, stdout: answerText(groups, intro, call), stderr: found.warning };
}

/** @param {Call} call @param {string} [warning] @returns {Answer} */
function nothing(call, warning = '') {
  const words = call.words.join(' ').slice(0, MAX_MESSAGE_WORDS);
  const message = `No path or name matches "${words}"; search the text with Grep, or leave out the word for the areas\n`;
  return { status: 1, stdout: '', stderr: `${warning}${message}` };
}

// ---------------------------------------------------------------------------------------------------------------------
// Areas

const FOLDER_AREAS = /^src\/web\/features\/([^/]+)\//;
const ENTRY_AREAS = /^src\/(?:shared\/contracts|api\/(?:routes|domain|jobs|integrations))\/([^/]+)/;
const CORE_AREAS = /^src\/core\/(?:api|web)\/([^/]+)\//;
const NO_AREA = new Set(['', 'index', 'kit']);

/** @typedef {{ name: string, size: number }} Area */

/**
 * The areas among `files` and their size: files with a folder of that name, or a base name that is it or starts with
 * it and a `-`.
 * @param {string[]} files @param {RegExp[]} patterns @returns {Area[]}
 */
function areasOf(files, patterns) {
  const sizes = new Map(
    files.flatMap((file) =>
      patterns.flatMap((pattern) => {
        const name = TEST.test(file) ? '' : (pattern.exec(file)?.[1]?.split('.')[0] ?? '');
        return NO_AREA.has(name) ? [] : [[name, 0]];
      }),
    ),
  );
  for (const file of files) {
    const parts = file.split('/');
    const stem = (parts.pop() ?? '').split('.')[0] ?? '';
    const words = stem.split('-');
    const prefixes = words.map((_, i) => words.slice(0, i + 1).join('-'));
    for (const name of new Set([...parts, ...prefixes])) {
      const size = sizes.get(name);
      if (size !== undefined) sizes.set(name, size + 1);
    }
  }
  return [...sizes].sort(([a], [b]) => compare(a, b)).map(([name, size]) => ({ name, size }));
}

/**
 * Two lines and a usage line within the byte limit; the smallest areas go first, on a tie the last by name.
 * @param {{ app: Area[], core: Area[] }} areas @param {Call} call
 */
function areasText(areas, call) {
  const smallest = [...areas.app, ...areas.core].sort((a, b) => a.size - b.size || compare(b.name, a.name));
  /** @type {Set<Area>} */
  const gone = new Set();
  for (;;) {
    const line = (/** @type {string} */ title, /** @type {Area[]} */ list) => {
      const shown = list.filter((area) => !gone.has(area)).map((area) => `${area.name} ${area.size}`);
      return `${title} areas (${list.length}): ${shown.join(', ')}`;
    };
    const text = joined([
      line('App', areas.app),
      line('Core', areas.core),
      ...(gone.size > 0 ? [`… ${gone.size} smaller areas: ${call.allFlag}`] : []),
      `Usage: ${call.command} <word...> [${call.allFlag}]`,
    ]);
    const next = smallest[gone.size];
    if (call.all || next === undefined || Buffer.byteLength(text) <= MAX_ANSWER_BYTES) return text;
    gone.add(next);
  }
}

/** @param {Call} call @param {string[]} files @returns {Answer} */
function overview(call, files) {
  const app = areasOf(
    files.filter((file) => !file.startsWith('src/core/')),
    [FOLDER_AREAS, ENTRY_AREAS],
  );
  const core = areasOf(
    files.filter((file) => file.startsWith('src/core/')),
    [CORE_AREAS],
  );
  const areas = { app, core };
  const stdout = call.json ? asJson({ read: 0, parsed: 0, areas }) : areasText(areas, call);
  return { status: 0, stdout, stderr: '' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Command

/** @returns {Promise<Ts | null>} */
async function typescript() {
  try {
    return (await import('typescript')).default;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw error;
  }
}

/** @param {number} status @param {string} message @returns {Answer} */
const failure = (status, message) => ({ status, stdout: '', stderr: `${message}\n` });

const NO_TYPESCRIPT = '✗ typescript is missing: run scripts/bootstrap.sh';

/** The component search; its module is loaded only here, after typescript is known to be there. */
async function components(/** @type {Call} */ call, /** @type {string} */ root) {
  if ((await typescript()) === null) return failure(1, NO_TYPESCRIPT);
  const { componentSearch } = await import('./component-search.mjs');
  const limits = { maxBytes: MAX_ANSWER_BYTES, maxMessage: MAX_MESSAGE_WORDS };
  return componentSearch(call, { root, keyOf, partsOf, test: TEST, ...limits });
}

/**
 * Answers one call without printing or exiting.
 * @param {readonly string[]} args
 * @param {Options} [options] `command` and `allFlag` are the names the messages use
 * @returns {Promise<Answer>}
 */
export async function codeMap(args, { cwd = process.cwd(), command = USAGE, allFlag = '--all' } = {}) {
  const isOption = (/** @type {string} */ arg) => /^--?[A-Za-z]/.test(arg);
  const options = args.filter(isOption);
  if (options.some((option) => !['--all', '--json', '--components'].includes(option)))
    return failure(2, `Usage: ${command} [--components] [word...] [${allFlag}] [--json]`);
  const words = args.filter((arg) => !isOption(arg));
  const call = { words, all: options.includes('--all'), json: options.includes('--json'), command, allFlag };
  const repo = listing(cwd);
  if ('failure' in repo) return failure(1, repo.failure);
  if (options.includes('--components')) return components(call, repo.root);
  if (words.length === 0) return overview(call, repo.files);
  if (words.flatMap(keysOf).length === 0 && !call.json) return nothing(call);
  const ts = await typescript();
  if (ts === null) return failure(1, NO_TYPESCRIPT);
  const entries = repo.files.map((file) => ({ path: file, text: textOf(repo.root, file) }));
  return search(call, { root: repo.root, entries }, ts);
}

/** A reader that stops early (`| head`) is no error. @param {Error} error */
function ignoreClosedPipe(error) {
  if (!('code' in error) || error.code !== 'EPIPE') throw error;
}

/** Writes an answer and sets the exit code; the output is flushed when this resolves. @param {Answer} answer */
export async function write({ status, stdout, stderr }) {
  process.exitCode = status;
  process.stdout.on('error', ignoreClosedPipe);
  if (stderr !== '') await new Promise((done) => process.stderr.write(stderr, done));
  if (stdout !== '') await new Promise((done) => process.stdout.write(stdout, done));
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  await write(await codeMap(process.argv.slice(2)));
