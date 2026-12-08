// check-storage-adapters (spec bestandsopslag, deel A, files/AC-30; ADR 0060 point 2; R-STOR-01): every storage adapter
// created through defineFileStorage( has a test file that runs fileStorageContract (or fileStorageContractCases) from
// src/core/api/storage/testing.ts on exactly that adapter. Static: the TypeScript parser reads the sources, nothing is
// loaded or run. Followed are named imports (also as alias), re-exports (also `export *`), namespace imports
// (`ns.defineFileStorage(…)`), destructuring from a namespace and const aliases. A suite counts only the adapter that
// its setup calls or returns as `storage`, not a name that only appears as an argument.
// Scanned: src/ and deploy/ (R-ARCH-05). test/rails/check-storage-adapters.test.ts calls adapterFouten with fixtures.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const PORT = 'src/core/api/storage/port.ts';
const TESTING = 'src/core/api/storage/testing.ts';
const DEFINE = 'defineFileStorage';
const SUITES = new Set(['fileStorageContract', 'fileStorageContractCases']);
const MAPPEN = ['src', 'deploy'];
const EXTENSIES = ['.ts', '.tsx', '.mjs', '.js'];
const MAX_DIEPTE = 8;

/** @typedef {{ file: string, name: string, depth?: number }} Ref */
/** @typedef {{ root: string, bron: (rel: string) => ts.SourceFile | null }} Ctx */
/** @typedef {{ spec: string, name: string | null }} Herkomst */

const isTest = (/** @type {string} */ rel) => /\.test\.tsx?$/.test(rel) || rel.startsWith('test/');
const key = (/** @type {Ref} */ ref) => `${ref.file}#${ref.name}`;
const diepte = (/** @type {Ref} */ ref) => (ref.depth ?? 0) + 1;

/** All .ts and .tsx files under dir (repo-relative, with /), without node_modules, fixtures and generated files. */
function bestanden(/** @type {string} */ root, /** @type {string} */ dir) {
  const abs = path.join(root, dir);
  if (!existsSync(abs)) return [];
  /** @type {string[]} */
  const uit = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    const map = entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'fixtures';
    if (map) uit.push(...bestanden(root, rel));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.gen.ts')) uit.push(rel);
  }
  return uit;
}

function leesOfNull(/** @type {string} */ abs) {
  try {
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function bronnen(/** @type {string} */ root) {
  /** @type {Map<string, ts.SourceFile | null>} */
  const cache = new Map();
  /** @param {string} rel @returns {ts.SourceFile | null} */
  return (rel) => {
    if (cache.has(rel)) return cache.get(rel) ?? null;
    const tekst = leesOfNull(path.join(root, rel));
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = tekst === null ? null : ts.createSourceFile(rel, tekst, ts.ScriptTarget.Latest, true, kind);
    cache.set(rel, sf);
    return sf;
  };
}

/** The repo-relative path a specifier names (without checking whether it exists), or null for a package. */
function basis(/** @type {string} */ from, /** @type {string} */ spec) {
  if (spec.startsWith('#web/')) return `src/web/${spec.slice(5)}`;
  if (spec.startsWith('#core/')) return `src/core/${spec.slice(6)}`;
  if (spec.startsWith('#shared/')) return `src/shared/${spec.slice(8)}`;
  if (spec.startsWith('#api/')) return `src/api/${spec.slice(5)}`;
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return null;
}

/** A specifier to an existing repo-relative file; the two core files also when they are missing (fixture repo). */
function resolve(/** @type {string} */ root, /** @type {string} */ from, /** @type {string} */ spec) {
  const base = basis(from, spec);
  if (base === null) return null;
  if (base === PORT || base === TESTING || base === 'src/core/api/storage' || base === 'src/core/api/storage/index.ts')
    return base === PORT || base === TESTING ? base : (vind(root, base) ?? 'src/core/api/storage/index.ts');
  return vind(root, base);
}

function vind(/** @type {string} */ root, /** @type {string} */ base) {
  const kandidaten = [base, ...EXTENSIES.map((ext) => base + ext), ...EXTENSIES.map((ext) => `${base}/index${ext}`)];
  return kandidaten.find((rel) => existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile()) ?? null;
}

/** Top-level declarations: name → node (function, initializer of a const, or the binding element of a destructuring). */
function declaraties(/** @type {ts.SourceFile} */ sf) {
  /** @type {Map<string, ts.Node>} */
  const map = new Map();
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined) map.set(stmt.name.text, stmt);
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) noteerDeclaratie(decl, map);
  }
  return map;
}

function noteerDeclaratie(/** @type {ts.VariableDeclaration} */ decl, /** @type {Map<string, ts.Node>} */ map) {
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
 * @returns {Herkomst[]}
 */
function bronnen2(/** @type {ts.SourceFile} */ sf, /** @type {string} */ name) {
  /** @type {Herkomst[]} */
  const direct = [];
  /** @type {Herkomst[]} */
  const sterren = [];
  for (const stmt of sf.statements) {
    const spec = moduleSpec(stmt);
    if (spec === null) continue;
    const hit = treffer(stmt, name);
    if (hit !== undefined) direct.push({ spec, name: hit });
    else if (ts.isExportDeclaration(stmt) && stmt.exportClause === undefined) sterren.push({ spec, name });
  }
  return [...direct, ...sterren];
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
function treffer(/** @type {ts.Statement} */ stmt, /** @type {string} */ name) {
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
function herkomst(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref) {
  if (ref.file === PORT || ref.file === TESTING) return { file: ref.file, name: ref.name };
  const sf = ctx.bron(ref.file);
  if (sf === null || (ref.depth ?? 0) > MAX_DIEPTE) return null;
  const decl = declaraties(sf).get(ref.name);
  if (decl !== undefined) return lokaal(ctx, ref, decl);
  for (const via of bronnen2(sf, ref.name)) {
    const doel = resolve(ctx.root, ref.file, via.spec);
    if (doel === null) continue;
    const gevonden =
      via.name === null ? { file: doel, name: '*' } : herkomst(ctx, { file: doel, name: via.name, depth: diepte(ref) });
    if (gevonden !== null) return gevonden;
  }
  return null;
}

/** A local declaration: an alias (also `ns.prop`) or destructuring follows the source, everything else is the declaration itself. */
function lokaal(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, /** @type {ts.Node} */ decl) {
  const eigen = { file: ref.file, name: ref.name };
  if (ts.isIdentifier(decl) && decl.text === ref.name) return eigen;
  if (ts.isBindingElement(decl)) return destructurering(ctx, ref, decl) ?? eigen;
  const alias = ts.isIdentifier(decl) || isToegang(decl) || ts.isParenthesizedExpression(decl);
  return alias ? verwijzing(ctx, { file: ref.file, depth: diepte(ref) }, decl) : eigen;
}

/** `const { prop: naam } = ns`: the declaration of ns.prop, or null when it is no namespace destructuring. */
function destructurering(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, /** @type {ts.BindingElement} */ decl) {
  const init = ts.isVariableDeclaration(decl.parent.parent) ? decl.parent.parent.initializer : undefined;
  const prop =
    decl.propertyName !== undefined && ts.isIdentifier(decl.propertyName) ? decl.propertyName.text : ref.name;
  if (init === undefined || !ts.isIdentifier(init)) return null;
  return lid(ctx, { file: ref.file, name: init.text, depth: diepte(ref) }, prop);
}

/** The declaration of `ns.prop` when ns is a namespace, or null. */
function lid(/** @type {Ctx} */ ctx, /** @type {Ref} */ ns, /** @type {string} */ prop) {
  const doel = herkomst(ctx, { ...ns, depth: diepte(ns) });
  return doel === null || doel.name !== '*'
    ? null
    : herkomst(ctx, { file: doel.file, name: prop, depth: diepte(ns) + 1 });
}

const isToegang = (/** @type {ts.Node} */ n) => ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);
const DOORGEEF = new Set(['call', 'apply', 'bind']);

/** The name of a property access: `x.naam` or `x['naam']`, or null. */
function eigenschap(/** @type {ts.Expression} */ e) {
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  if (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression)) return e.argumentExpression.text;
  return null;
}

/** Parentheses, `(0, x)` and `x.call`/`.apply`/`.bind` removed: the expression that is really called. */
function kern(/** @type {ts.Expression} */ expr) {
  let e = expr;
  for (let i = 0; i < MAX_DIEPTE; i++) {
    if (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e)) e = e.expression;
    else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.CommaToken) e = e.right;
    else if (isToegang(e) && DOORGEEF.has(eigenschap(e) ?? '')) e = e.expression;
    else return e;
  }
  return e;
}

/**
 * The declaration behind an expression: `naam`, `ns.naam` or `ns['naam']`, after removing parentheses and `.call`.
 * @param {Ctx} ctx @param {{ file: string, depth?: number }} plek @param {ts.Expression} expr @returns {Ref | null}
 */
function verwijzing(ctx, plek, expr) {
  const e = kern(expr);
  if (ts.isIdentifier(e)) return herkomst(ctx, { file: plek.file, name: e.text, depth: plek.depth ?? 0 });
  const prop = isToegang(e) ? eigenschap(e) : null;
  if (prop === null || !isToegang(e) || !ts.isIdentifier(e.expression)) return null;
  return lid(ctx, { file: plek.file, name: e.expression.text, depth: plek.depth ?? 0 }, prop);
}

/** The declaration behind the callee of a call. */
const callee = (/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {ts.CallExpression} */ call) =>
  verwijzing(ctx, { file }, call.expression);

const is = (/** @type {Ref | null} */ ref, /** @type {string} */ file, /** @type {(name: string) => boolean} */ naam) =>
  ref !== null && ref.file === file && naam(ref.name);

/** The top-level declaration (name) in which a node stands, or null. */
function omhullend(/** @type {ts.Node} */ node) {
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
function aanroepen(/** @type {ts.Node} */ node) {
  /** @type {ts.CallExpression[]} */
  const uit = [];
  const loop = (/** @type {ts.Node} */ n) => {
    if (ts.isCallExpression(n)) uit.push(n);
    ts.forEachChild(n, loop);
  };
  loop(node);
  return uit;
}

/** All adapters (outside tests and the port itself): calls of defineFileStorage, under whatever name or form. */
function adapters(/** @type {Ctx} */ ctx, /** @type {string[]} */ bron) {
  /** @type {{ ref: Ref | null, file: string }[]} */
  const uit = [];
  for (const file of bron.filter((rel) => !isTest(rel) && rel !== PORT)) {
    const sf = ctx.bron(file);
    if (sf === null) continue;
    for (const call of aanroepen(sf)) {
      if (!is(callee(ctx, file, call), PORT, (name) => name === DEFINE)) continue;
      const name = omhullend(call);
      uit.push({ file, ref: name === null ? null : { file, name } });
    }
  }
  return uit;
}

/** The adapters on which a test file runs a suite from testing.ts, resolved to their source. */
function suites(/** @type {Ctx} */ ctx, /** @type {string[]} */ tests) {
  /** @type {Set<string>} */
  const uit = new Set();
  for (const file of tests) {
    const sf = ctx.bron(file);
    if (sf === null) continue;
    for (const call of aanroepen(sf)) {
      if (!is(callee(ctx, file, call), TESTING, (name) => SUITES.has(name))) continue;
      call.arguments.flatMap((arg) => gebruikt(ctx, file, arg)).forEach((ref) => uit.add(key(ref)));
    }
  }
  return uit;
}

/** The adapter that the setup of a suite returns as `storage` (directly, or as the result of a call). */
function gebruikt(/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {ts.Node} */ arg) {
  if (!ts.isArrowFunction(arg) && !ts.isFunctionExpression(arg)) return [];
  const lokaal = lokaleConsts(arg);
  /** @type {Ref[]} */
  const uit = [];
  for (const waarde of teruggegeven(arg).flatMap(storageWaarde)) {
    const e = volg(kern(waarde), lokaal);
    const ref = verwijzing(ctx, { file }, ts.isCallExpression(e) ? e.expression : e);
    if (ref !== null) uit.push(ref);
  }
  return uit;
}

/** A name that is a const in the setup itself, replaced by its initializer (one step). */
function volg(/** @type {ts.Expression} */ e, /** @type {Map<string, ts.Expression>} */ lokaal) {
  return ts.isIdentifier(e) ? kern(lokaal.get(e.text) ?? e) : e;
}

/** The consts in the own body of the setup (not in nested functions): name → initializer. */
function lokaleConsts(/** @type {ts.ArrowFunction | ts.FunctionExpression} */ fn) {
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
function teruggegeven(/** @type {ts.ArrowFunction | ts.FunctionExpression} */ fn) {
  if (!ts.isBlock(fn.body)) return [fn.body];
  /** @type {ts.Expression[]} */
  const uit = [];
  const loop = (/** @type {ts.Node} */ n) => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression !== undefined) uit.push(n.expression);
    ts.forEachChild(n, loop);
  };
  ts.forEachChild(fn.body, loop);
  return uit;
}

/** `Promise.resolve(x)` → x. */
function zonderResolve(/** @type {ts.Expression} */ e) {
  const isResolve =
    ts.isCallExpression(e) && e.expression.getText() === 'Promise.resolve' && e.arguments[0] !== undefined;
  return isResolve && e.arguments[0] !== undefined ? kern(e.arguments[0]) : e;
}

/** The value of property `storage` in a returned object literal. */
function storageWaarde(/** @type {ts.Expression} */ expr) {
  const obj = zonderResolve(kern(expr));
  if (!ts.isObjectLiteralExpression(obj)) return [];
  /** @type {ts.Expression[]} */
  const uit = [];
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'storage') uit.push(p.initializer);
    if (ts.isShorthandPropertyAssignment(p) && p.name.text === 'storage') uit.push(p.name);
  }
  return uit;
}

/** @param {string} [root] @returns {string[]} */
export function adapterFouten(root = '.') {
  /** @type {Ctx} */
  const ctx = { root, bron: bronnen(root) };
  const bron = MAPPEN.flatMap((dir) => bestanden(root, dir));
  const tests = [...bron.filter(isTest), ...bestanden(root, 'test').filter(isTest)];
  const gedekt = suites(ctx, tests);
  /** @type {string[]} */
  const fouten = [];
  for (const { file, ref } of adapters(ctx, bron)) {
    if (ref === null) {
      fouten.push(
        `${file}: defineFileStorage buiten een benoemde top-level declaratie; geef de adapter een naam en draai fileStorageContract erop`,
      );
    } else if (!gedekt.has(key(ref))) {
      fouten.push(
        `${file}: adapter ${ref.name} heeft geen testbestand dat fileStorageContract uit src/core/api/storage/testing.ts op deze adapter draait (ADR 0060 punt 2)`,
      );
    }
  }
  return fouten;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fouten = adapterFouten();
  for (const fout of fouten) console.error(fout);
  if (fouten.length > 0) process.exit(1);
  console.log('check:storage-adapters: elke opslagadapter draait de contracttestsuite');
}
