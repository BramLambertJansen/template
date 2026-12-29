// check-storage-adapters (spec bestandsopslag, deel A, files/AC-30; ADR 0060 point 2; R-STOR-01): every storage adapter
// created through defineFileStorage( has a test file that runs fileStorageContract (or fileStorageContractCases) from
// src/core/api/storage/testing.ts on exactly that adapter. Static: the TypeScript parser reads the sources, nothing is
// loaded or run. Followed are named imports (also as alias), re-exports (also `export *`), namespace imports
// (`ns.defineFileStorage(…)`), destructuring from a namespace and const aliases. A suite counts only the adapter that
// its setup calls or returns as `storage`, not a name that only appears as an argument.
// Scanned: src/ and deploy/ (R-ARCH-05). test/rails/check-storage-adapters.test.ts calls adapterErrors with fixtures.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const PORT = 'src/core/api/storage/port.ts';
const TESTING = 'src/core/api/storage/testing.ts';
const DEFINE = 'defineFileStorage';
const SUITES = new Set(['fileStorageContract', 'fileStorageContractCases']);
const DIRS = ['src', 'deploy'];
const EXTENSIONS = ['.ts', '.tsx', '.mjs', '.js'];
const MAX_DEPTH = 8;

/** @typedef {{ file: string, name: string, depth?: number }} Ref */
/** @typedef {{ root: string, source: (rel: string) => ts.SourceFile | null }} Ctx */
/** @typedef {{ spec: string, name: string | null }} Origin */

const isTest = (/** @type {string} */ rel) => /\.test\.tsx?$/.test(rel) || rel.startsWith('test/');
const key = (/** @type {Ref} */ ref) => `${ref.file}#${ref.name}`;
const depth = (/** @type {Ref} */ ref) => (ref.depth ?? 0) + 1;

/** All .ts and .tsx files under dir (repo-relative, with /), without node_modules, fixtures and generated files. */
function files(/** @type {string} */ root, /** @type {string} */ dir) {
  const abs = path.join(root, dir);
  if (!existsSync(abs)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    const map = entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'fixtures';
    if (map) out.push(...files(root, rel));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.gen.ts')) out.push(rel);
  }
  return out;
}

function readOrNull(/** @type {string} */ abs) {
  try {
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function sources(/** @type {string} */ root) {
  /** @type {Map<string, ts.SourceFile | null>} */
  const cache = new Map();
  /** @param {string} rel @returns {ts.SourceFile | null} */
  return (rel) => {
    if (cache.has(rel)) return cache.get(rel) ?? null;
    const text = readOrNull(path.join(root, rel));
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = text === null ? null : ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
    cache.set(rel, sf);
    return sf;
  };
}

/** The repo-relative path a specifier names (without checking whether it exists), or null for a package. */
function basePath(/** @type {string} */ from, /** @type {string} */ spec) {
  if (spec.startsWith('#web/')) return `src/web/${spec.slice(5)}`;
  if (spec.startsWith('#core/')) return `src/core/${spec.slice(6)}`;
  if (spec.startsWith('#shared/')) return `src/shared/${spec.slice(8)}`;
  if (spec.startsWith('#api/')) return `src/api/${spec.slice(5)}`;
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return null;
}

/** A specifier to an existing repo-relative file; the two core files also when they are missing (fixture repo). */
function resolve(/** @type {string} */ root, /** @type {string} */ from, /** @type {string} */ spec) {
  const base = basePath(from, spec);
  if (base === null) return null;
  if (base === PORT || base === TESTING || base === 'src/core/api/storage' || base === 'src/core/api/storage/index.ts')
    return base === PORT || base === TESTING ? base : (find(root, base) ?? 'src/core/api/storage/index.ts');
  return find(root, base);
}

function find(/** @type {string} */ root, /** @type {string} */ base) {
  const candidates = [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => `${base}/index${ext}`)];
  return candidates.find((rel) => existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile()) ?? null;
}

/** Top-level declarations: name → node (function, initializer of a const, or the binding element of a destructuring). */
function declarations(/** @type {ts.SourceFile} */ sf) {
  /** @type {Map<string, ts.Node>} */
  const map = new Map();
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined) map.set(stmt.name.text, stmt);
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) recordDeclaration(decl, map);
  }
  return map;
}

function recordDeclaration(/** @type {ts.VariableDeclaration} */ decl, /** @type {Map<string, ts.Node>} */ map) {
  if (decl.initializer === undefined) return;
  if (ts.isIdentifier(decl.name)) map.set(decl.name.text, decl.initializer);
  if (!ts.isObjectBindingPattern(decl.name)) return;
  for (const element of decl.name.elements) {
    if (ts.isIdentifier(element.name)) map.set(element.name.text, element);
  }
}

/**
 * How a file brings in a name: named (import or re-export, with the original name), as a namespace
 * (`import * as ns`, name null) or through `export *` (only as a candidate). First the direct hits, then the stars.
 * @returns {Origin[]}
 */
function sources2(/** @type {ts.SourceFile} */ sf, /** @type {string} */ name) {
  /** @type {Origin[]} */
  const direct = [];
  /** @type {Origin[]} */
  const stars = [];
  for (const stmt of sf.statements) {
    const spec = moduleSpec(stmt);
    if (spec === null) continue;
    const hit = matchIn(stmt, name);
    if (hit !== undefined) direct.push({ spec, name: hit });
    else if (ts.isExportDeclaration(stmt) && stmt.exportClause === undefined) stars.push({ spec, name });
  }
  return [...direct, ...stars];
}

function moduleSpec(/** @type {ts.Statement} */ stmt) {
  const isDecl = ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt);
  const spec = isDecl ? stmt.moduleSpecifier : undefined;
  return spec !== undefined && ts.isStringLiteral(spec) ? spec.text : null;
}

/**
 * The original name (string), null for a namespace binding, or undefined when the declaration does not name it.
 * @returns {string | null | undefined}
 */
function matchIn(/** @type {ts.Statement} */ stmt, /** @type {string} */ name) {
  const named = ts.isImportDeclaration(stmt)
    ? stmt.importClause?.namedBindings
    : ts.isExportDeclaration(stmt)
      ? stmt.exportClause
      : undefined;
  if (named === undefined) return undefined;
  if (ts.isNamespaceImport(named) || ts.isNamespaceExport(named)) return named.name.text === name ? null : undefined;
  const hit = named.elements.find((e) => e.name.text === name);
  return hit === undefined ? undefined : (hit.propertyName ?? hit.name).text;
}

/**
 * The declaration behind a name in a file, or null. A namespace binding gives { file, name: '*' }.
 * @returns {Ref | null}
 */
function origin(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref) {
  if (ref.file === PORT || ref.file === TESTING) return { file: ref.file, name: ref.name };
  const sf = ctx.source(ref.file);
  if (sf === null || (ref.depth ?? 0) > MAX_DEPTH) return null;
  const decl = declarations(sf).get(ref.name);
  if (decl !== undefined) return local(ctx, ref, decl);
  for (const via of sources2(sf, ref.name)) {
    const target = resolve(ctx.root, ref.file, via.spec);
    if (target === null) continue;
    const found =
      via.name === null
        ? { file: target, name: '*' }
        : origin(ctx, { file: target, name: via.name, depth: depth(ref) });
    if (found !== null) return found;
  }
  return null;
}

/** A local declaration: an alias (also `ns.prop`) or destructuring follows the source, everything else is the declaration itself. */
function local(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, /** @type {ts.Node} */ decl) {
  const own = { file: ref.file, name: ref.name };
  if (ts.isIdentifier(decl) && decl.text === ref.name) return own;
  if (ts.isBindingElement(decl)) return destructuring(ctx, ref, decl) ?? own;
  const alias = ts.isIdentifier(decl) || isAccess(decl) || ts.isParenthesizedExpression(decl);
  return alias ? reference(ctx, { file: ref.file, depth: depth(ref) }, decl) : own;
}

/** `const { prop: naam } = ns`: the declaration of ns.prop, or null when it is no namespace destructuring. */
function destructuring(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, /** @type {ts.BindingElement} */ decl) {
  const init = ts.isVariableDeclaration(decl.parent.parent) ? decl.parent.parent.initializer : undefined;
  const prop =
    decl.propertyName !== undefined && ts.isIdentifier(decl.propertyName) ? decl.propertyName.text : ref.name;
  if (init === undefined || !ts.isIdentifier(init)) return null;
  return member(ctx, { file: ref.file, name: init.text, depth: depth(ref) }, prop);
}

/** The declaration of `ns.prop` when ns is a namespace, or null. */
function member(/** @type {Ctx} */ ctx, /** @type {Ref} */ ns, /** @type {string} */ prop) {
  const target = origin(ctx, { ...ns, depth: depth(ns) });
  return target === null || target.name !== '*'
    ? null
    : origin(ctx, { file: target.file, name: prop, depth: depth(ns) + 1 });
}

const isAccess = (/** @type {ts.Node} */ n) => ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);
const PASS_ON = new Set(['call', 'apply', 'bind']);

/** The name of a property access: `x.name` or `x['naam']`, or null. */
function property(/** @type {ts.Expression} */ e) {
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  if (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression)) return e.argumentExpression.text;
  return null;
}

/** Parentheses, `(0, x)` and `x.call`/`.apply`/`.bind` removed: the expression that is really called. */
function core(/** @type {ts.Expression} */ expr) {
  let e = expr;
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e)) e = e.expression;
    else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.CommaToken) e = e.right;
    else if (isAccess(e) && PASS_ON.has(property(e) ?? '')) e = e.expression;
    else return e;
  }
  return e;
}

/**
 * The declaration behind an expression: `name`, `ns.name` or `ns['naam']`, after removing parentheses and `.call`.
 * @param {Ctx} ctx @param {{ file: string, depth?: number }} spot @param {ts.Expression} expr @returns {Ref | null}
 */
function reference(ctx, spot, expr) {
  const e = core(expr);
  if (ts.isIdentifier(e)) return origin(ctx, { file: spot.file, name: e.text, depth: spot.depth ?? 0 });
  const prop = isAccess(e) ? property(e) : null;
  if (prop === null || !isAccess(e) || !ts.isIdentifier(e.expression)) return null;
  return member(ctx, { file: spot.file, name: e.expression.text, depth: spot.depth ?? 0 }, prop);
}

/** The declaration behind the callee of a call. */
const callee = (/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {ts.CallExpression} */ call) =>
  reference(ctx, { file }, call.expression);

const is = (/** @type {Ref | null} */ ref, /** @type {string} */ file, /** @type {(name: string) => boolean} */ name) =>
  ref !== null && ref.file === file && name(ref.name);

/** The top-level declaration (name) in which a node stands, or null. */
function enclosing(/** @type {ts.Node} */ node) {
  let n = node;
  while (n.parent !== undefined && !ts.isSourceFile(n.parent)) n = n.parent;
  if (ts.isFunctionDeclaration(n) && n.name !== undefined) return n.name.text;
  if (ts.isVariableStatement(n)) {
    const decl = n.declarationList.declarations[0];
    if (decl !== undefined && ts.isIdentifier(decl.name)) return decl.name.text;
  }
  return null;
}

/** All calls in a file. */
function calls(/** @type {ts.Node} */ node) {
  /** @type {ts.CallExpression[]} */
  const out = [];
  const loop = (/** @type {ts.Node} */ n) => {
    if (ts.isCallExpression(n)) out.push(n);
    ts.forEachChild(n, loop);
  };
  loop(node);
  return out;
}

/** All adapters (outside tests and the port itself): calls of defineFileStorage, under whatever name or form. */
function adapters(/** @type {Ctx} */ ctx, /** @type {string[]} */ source) {
  /** @type {{ ref: Ref | null, file: string }[]} */
  const out = [];
  for (const file of source.filter((rel) => !isTest(rel) && rel !== PORT)) {
    const sf = ctx.source(file);
    if (sf === null) continue;
    for (const call of calls(sf)) {
      if (!is(callee(ctx, file, call), PORT, (name) => name === DEFINE)) continue;
      const name = enclosing(call);
      out.push({ file, ref: name === null ? null : { file, name } });
    }
  }
  return out;
}

/** The adapters on which a test file runs a suite from testing.ts, resolved to their source. */
function suites(/** @type {Ctx} */ ctx, /** @type {string[]} */ tests) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const file of tests) {
    const sf = ctx.source(file);
    if (sf === null) continue;
    for (const call of calls(sf)) {
      if (!is(callee(ctx, file, call), TESTING, (name) => SUITES.has(name))) continue;
      call.arguments.flatMap((arg) => used(ctx, file, arg)).forEach((ref) => out.add(key(ref)));
    }
  }
  return out;
}

/** The adapter that the setup of a suite returns as `storage` (directly, or as the result of a call). */
function used(/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {ts.Node} */ arg) {
  if (!ts.isArrowFunction(arg) && !ts.isFunctionExpression(arg)) return [];
  const local = localConsts(arg);
  /** @type {Ref[]} */
  const out = [];
  for (const value of returned(arg).flatMap(storageValue)) {
    const e = follow(core(value), local);
    const ref = reference(ctx, { file }, ts.isCallExpression(e) ? e.expression : e);
    if (ref !== null) out.push(ref);
  }
  return out;
}

/** A name that is a const in the setup itself, replaced by its initializer (one step). */
function follow(/** @type {ts.Expression} */ e, /** @type {Map<string, ts.Expression>} */ local) {
  return ts.isIdentifier(e) ? core(local.get(e.text) ?? e) : e;
}

/** The consts in the own body of the setup (not in nested functions): name → initializer. */
function localConsts(/** @type {ts.ArrowFunction | ts.FunctionExpression} */ fn) {
  /** @type {Map<string, ts.Expression>} */
  const map = new Map();
  if (!ts.isBlock(fn.body)) return map;
  const loop = (/** @type {ts.Node} */ n) => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined)
      map.set(n.name.text, n.initializer);
    ts.forEachChild(n, loop);
  };
  ts.forEachChild(fn.body, loop);
  return map;
}

/** What a function returns: the expression body, or the return expressions in its own body (not in nested functions). */
function returned(/** @type {ts.ArrowFunction | ts.FunctionExpression} */ fn) {
  if (!ts.isBlock(fn.body)) return [fn.body];
  /** @type {ts.Expression[]} */
  const out = [];
  const loop = (/** @type {ts.Node} */ n) => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression !== undefined) out.push(n.expression);
    ts.forEachChild(n, loop);
  };
  ts.forEachChild(fn.body, loop);
  return out;
}

/** `Promise.resolve(x)` → x. */
function withoutResolve(/** @type {ts.Expression} */ e) {
  const isResolve =
    ts.isCallExpression(e) && e.expression.getText() === 'Promise.resolve' && e.arguments[0] !== undefined;
  return isResolve && e.arguments[0] !== undefined ? core(e.arguments[0]) : e;
}

/** The value of property `storage` in a returned object literal. */
function storageValue(/** @type {ts.Expression} */ expr) {
  const obj = withoutResolve(core(expr));
  if (!ts.isObjectLiteralExpression(obj)) return [];
  /** @type {ts.Expression[]} */
  const out = [];
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'storage') out.push(p.initializer);
    if (ts.isShorthandPropertyAssignment(p) && p.name.text === 'storage') out.push(p.name);
  }
  return out;
}

/** @param {string} [root] @returns {string[]} */
export function adapterErrors(root = '.') {
  /** @type {Ctx} */
  const ctx = { root, source: sources(root) };
  const source = DIRS.flatMap((dir) => files(root, dir));
  const tests = [...source.filter(isTest), ...files(root, 'test').filter(isTest)];
  const covered = suites(ctx, tests);
  /** @type {string[]} */
  const errors = [];
  for (const { file, ref } of adapters(ctx, source)) {
    if (ref === null) {
      errors.push(
        `${file}: defineFileStorage outside a named top-level declaration; give the adapter a name and run fileStorageContract on it`,
      );
    } else if (!covered.has(key(ref))) {
      errors.push(
        `${file}: adapter ${ref.name} has no test file that runs fileStorageContract from src/core/api/storage/testing.ts on this adapter (ADR 0060 point 2)`,
      );
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errors = adapterErrors();
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log('check:storage-adapters: every storage adapter runs the contract test suite');
}
