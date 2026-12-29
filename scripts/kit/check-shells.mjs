// check-schillen (spec schillen, deel B; framework §7): every shell on ShellFrame has a shellContract suite, every layout
// route renders a registered shell and ShellFrame is only in a shell in src/core/web/ui or src/web/ui.
// Besides, the recipe "Een tweede schil" in docs/golden-path.md (AC-13). Pure functions on a root, like
// check-integration-form.mjs; test/rails/check-shells.test.ts calls them with fixture repos. Static: the TypeScript
// parser reads the sources, nothing is loaded or run.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';

const RECIPE = 'see docs/golden-path.md, section "Een tweede schil"';
const UI_DIRS = ['src/core/web/ui/', 'src/web/ui/'];
const ROUTES = 'src/web/routes/';
const FIXED_SHELLS = new Set(['SidebarShell', 'TopbarShell', 'AppShell']);
const LAYOUT_ID = /^\/_[^/]+$/;
const EXTENSIONS = ['.tsx', '.ts'];

/** @typedef {{ file: string, name: string }} Ref */
/** @typedef {{ rel: string, sf: ts.SourceFile }} Source */

const isTest = (/** @type {string} */ rel) =>
  /\.test\.tsx?$/.test(rel) || rel.startsWith('test/') || rel.startsWith('e2e/');
const inUi = (/** @type {string} */ rel) => UI_DIRS.some((dir) => rel.startsWith(dir));
const key = (/** @type {Ref} */ ref) => `${ref.file}#${ref.name}`;

/** All .ts and .tsx files under dir (repo-relative, with /), without node_modules and the generated route tree. */
function files(/** @type {string} */ root, /** @type {string} */ dir) {
  const abs = path.join(root, dir);
  if (!existsSync(abs)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== 'node_modules') out.push(...files(root, rel));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.gen.ts')) out.push(rel);
  }
  return out;
}

/** The content of a file, or null when it is not there or is no file: read and catch the error, do not look first. */
function readOrNull(/** @type {string} */ abs) {
  try {
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function sources(/** @type {string} */ root) {
  /** @type {Map<string, ts.SourceFile>} */
  const cache = new Map();
  /** @param {string} rel @returns {ts.SourceFile | null} */
  return (rel) => {
    const hit = cache.get(rel);
    if (hit !== undefined) return hit;
    const text = readOrNull(path.join(root, rel));
    if (text === null) return null;
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
    cache.set(rel, sf);
    return sf;
  };
}

/** An import specifier to a repo-relative file, or null (package or not found). */
function resolve(/** @type {string} */ root, /** @type {string} */ from, /** @type {string} */ spec) {
  /** @type {string | null} */
  let base = null;
  if (spec.startsWith('#web/')) base = `src/web/${spec.slice(5)}`;
  else if (spec.startsWith('#core/')) base = `src/core/${spec.slice(6)}`;
  else if (spec.startsWith('#shared/')) base = `src/shared/${spec.slice(8)}`;
  else if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  if (base === null) return null;
  const candidates = [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => `${base}/index${ext}`)];
  return candidates.find((rel) => existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile()) ?? null;
}

/** Local name → { specifier, imported name } for every named import. */
function imports(/** @type {ts.SourceFile} */ sf) {
  /** @type {Map<string, { spec: string, name: string }>} */
  const map = new Map();
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const bindings = stmt.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      map.set(element.name.text, {
        spec: stmt.moduleSpecifier.text,
        name: (element.propertyName ?? element.name).text,
      });
    }
  }
  return map;
}

/** Top-level components: name → node (function or the initializer of a const). */
function components(/** @type {ts.SourceFile} */ sf) {
  /** @type {Map<string, ts.Node>} */
  const map = new Map();
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined) map.set(stmt.name.text, stmt);
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer !== undefined) map.set(decl.name.text, decl.initializer);
    }
  }
  return map;
}

/** Names that a node renders as a JSX tag or as the first argument of createElement. */
function rendered(/** @type {ts.Node} */ node) {
  /** @type {Set<string>} */
  const names = new Set();
  const loop = (/** @type {ts.Node} */ n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName))
      names.add(n.tagName.text);
    if (
      ts.isCallExpression(n) &&
      n.arguments[0] !== undefined &&
      ts.isIdentifier(n.arguments[0]) &&
      (n.expression.getText() === 'createElement' || n.expression.getText().endsWith('.createElement'))
    )
      names.add(n.arguments[0].text);
    ts.forEachChild(n, loop);
  };
  loop(node);
  return names;
}

/**
 * The specifier and the name under which a file takes a name from another file: a named import or a re-export
 * (export { A as B } from …). Null when the file does not bring in the name that way.
 * @returns {{ spec: string, name: string } | null}
 */
function source(/** @type {ts.SourceFile} */ sf, /** @type {string} */ name) {
  const imp = imports(sf).get(name);
  if (imp !== undefined) return imp;
  for (const stmt of sf.statements) {
    if (!ts.isExportDeclaration(stmt) || stmt.moduleSpecifier === undefined) continue;
    if (!ts.isStringLiteral(stmt.moduleSpecifier) || stmt.exportClause === undefined) continue;
    if (!ts.isNamedExports(stmt.exportClause)) continue;
    const element = stmt.exportClause.elements.find((e) => e.name.text === name);
    if (element !== undefined)
      return { spec: stmt.moduleSpecifier.text, name: (element.propertyName ?? element.name).text };
  }
  return null;
}

/**
 * Where a name in a file comes from: an own component, or through imports and re-exports to the file that defines it.
 * Null when it lies outside the repo.
 * @returns {Ref | null}
 */
function origin(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, depth = 0) {
  const sf = ctx.source(ref.file);
  if (sf === null || depth > 5) return null;
  if (components(sf).has(ref.name)) return ref;
  const via = source(sf, ref.name);
  const target = via === null ? null : resolve(ctx.root, ref.file, via.spec);
  return via === null || target === null ? null : origin(ctx, { file: target, name: via.name }, depth + 1);
}

/** @typedef {{ refs: Set<string>, names: Set<string> }} Register */
/** @typedef {{ root: string, source: (rel: string) => ts.SourceFile | null, register: Register }} Ctx */

/** Is name in file (after resolving) ShellFrame? */
function isFrame(/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {string} */ name) {
  if (name === 'ShellFrame') return true;
  const sf = ctx.source(file);
  return sf !== null && imports(sf).get(name)?.name === 'ShellFrame';
}

/** Rule 1 and the candidates: components in the UI directories that render ShellFrame. */
function frameShells(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  /** @type {Ref[]} */
  const out = [];
  for (const file of src.filter((rel) => inUi(rel) && !isTest(rel))) {
    const sf = ctx.source(file);
    if (sf === null) continue;
    for (const [name, node] of components(sf)) {
      if ([...rendered(node)].some((tag) => isFrame(ctx, file, tag))) out.push({ file, name });
    }
  }
  return out;
}

/** The shells on which a test file runs shellContract(, resolved to their file. */
function suites(/** @type {Ctx} */ ctx, /** @type {string[]} */ tests) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const file of tests) {
    const sf = ctx.source(file);
    if (sf === null) continue;
    const loop = (/** @type {ts.Node} */ n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'shellContract' &&
        n.arguments[0] !== undefined &&
        ts.isIdentifier(n.arguments[0])
      ) {
        const ref = imports(sf).has(n.arguments[0].text) ? origin(ctx, { file, name: n.arguments[0].text }) : null;
        if (ref !== null) out.add(key(ref));
      }
      ts.forEachChild(n, loop);
    };
    loop(sf);
  }
  return out;
}

/**
 * The call createFileRoute('<id>')(…) in a file, or undefined.
 * @param {ts.Node} n @returns {{ id: string, opts: ts.Expression | undefined } | undefined}
 */
function fileRouteCall(n) {
  if (
    ts.isCallExpression(n) &&
    ts.isCallExpression(n.expression) &&
    ts.isIdentifier(n.expression.expression) &&
    n.expression.expression.text === 'createFileRoute' &&
    n.expression.arguments[0] !== undefined &&
    ts.isStringLiteralLike(n.expression.arguments[0])
  )
    return { id: n.expression.arguments[0].text, opts: n.arguments[0] };
  return ts.forEachChild(n, fileRouteCall);
}

/** The id and the name of the component of createFileRoute('<id>')({ component: X }), or null. */
function fileRoute(/** @type {ts.SourceFile} */ sf) {
  const call = fileRouteCall(sf);
  if (call === undefined) return null;
  const prop =
    call.opts !== undefined && ts.isObjectLiteralExpression(call.opts)
      ? call.opts.properties.find((p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === 'component')
      : undefined;
  /** @type {string | null} */
  let component = null;
  if (prop !== undefined && ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.initializer))
    component = prop.initializer.text;
  else if (prop !== undefined && ts.isShorthandPropertyAssignment(prop)) component = prop.name.text;
  return { id: call.id, component };
}

/**
 * Does the component render (directly or through the layout component it renders) a registered shell? A tag that cannot
 * be resolved to a file in the repo counts by name.
 * @param {Ctx} ctx @param {Ref} ref @param {number} [depth] @returns {boolean}
 */
function rendersShell(ctx, ref, depth = 0) {
  const { register } = ctx;
  // A fixed shell counts only from core, so a local function with the same name does not count.
  if (FIXED_SHELLS.has(ref.name) && ref.file.startsWith('src/core/web/ui/')) return true;
  if (register.refs.has(key(ref))) return true;
  const sf = ctx.source(ref.file);
  const node = sf === null || depth > 1 ? undefined : components(sf).get(ref.name);
  if (node === undefined) return false;
  return [...rendered(node)].some((/** @type {string} */ tag) => /** @returns {boolean} */ {
    const target = origin(ctx, { file: ref.file, name: tag });
    if (target === null) return FIXED_SHELLS.has(tag) || register.names.has(tag);
    return rendersShell(ctx, target, depth + 1);
  });
}

/** Rule 1: a shell on ShellFrame without a suite. Fills the registry with the shells that do have a suite. */
function shellErrors(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  const checked = suites(ctx, [...src.filter(isTest), ...files(ctx.root, 'test')]);
  /** @type {string[]} */
  const errors = [];
  for (const shell of frameShells(ctx, src)) {
    if (checked.has(key(shell))) {
      ctx.register.refs.add(key(shell));
      ctx.register.names.add(shell.name);
    } else
      errors.push(
        `${shell.file}: ${shell.name} renders ShellFrame without a test with shellContract(${shell.name}, …); ${RECIPE}`,
      );
  }
  return errors;
}

/** Rule 2: a layout route (/_<naam>) whose component renders no registered shell. */
function layoutRouteErrors(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  /** @type {string[]} */
  const errors = [];
  for (const file of src.filter((rel) => rel.startsWith(ROUTES) && !isTest(rel))) {
    const sf = ctx.source(file);
    const route = sf === null ? null : fileRoute(sf);
    if (route === null || !LAYOUT_ID.test(route.id)) continue;
    const name = route.component;
    const ref = name === null ? null : (origin(ctx, { file, name }) ?? { file, name });
    if (ref === null || !rendersShell(ctx, ref))
      errors.push(
        `${file}: layout route ${route.id} renders no registered shell (SidebarShell, TopbarShell or an own shell with shellContract); ${RECIPE}`,
      );
  }
  return errors;
}

/** Rule 3: ShellFrame rendered outside the UI directories and test files. */
function frameOutsideUiErrors(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  return src
    .filter((rel) => !inUi(rel) && !isTest(rel))
    .filter((file) => {
      const sf = ctx.source(file);
      return sf !== null && [...rendered(sf)].some((tag) => isFrame(ctx, file, tag));
    })
    .map((file) => `${file}: renders ShellFrame outside a shell in src/core/web/ui/ or src/web/ui/; ${RECIPE}`);
}

/** @param {string} [root] @returns {string[]} */
export function shellsErrors(root = '.') {
  /** @type {Ctx} */
  const ctx = { root, source: sources(root), register: { refs: new Set(), names: new Set() } };
  const src = files(root, 'src');
  return [...shellErrors(ctx, src), ...layoutRouteErrors(ctx, src), ...frameOutsideUiErrors(ctx, src)];
}

const REFERENCES = [
  'ShellFrame',
  'shellContract',
  'src/shared/permissions.ts',
  'src/web/features/layout/',
  'src/web/lib/nav.ts',
  'e2e/shell.spec.ts',
  'src/web/features/layout/two-shells.test.tsx',
];
const PATH = /^(src|e2e|test|docs|\.claude)\//;
const SKILL = '.claude/skills/new-screen/SKILL.md';

/** A path without a line suffix (`pad:12` or `pad:12-20`); without a regex with backtracking. */
function withoutEntry(/** @type {string} */ text) {
  const colon = text.lastIndexOf(':');
  if (colon === -1) return text;
  const [from, until, ...rest] = text.slice(colon + 1).split('-');
  const number = (/** @type {string | undefined} */ part) =>
    part !== undefined && part !== '' && [...part].every((char) => char >= '0' && char <= '9');
  const line = rest.length === 0 && number(from) && (until === undefined || number(until));
  return line ? text.slice(0, colon) : text;
}

// The section heading in Dutch or English from the shared word table (spec english-conversion-expand, deel J).
const SECTION_HEADINGS = conceptOf('shellHeading')
  .pairs.flat()
  .map((word) => `## ${word}`);

/**
 * The text of the section "## Een tweede schil" (or "## A second shell") up to the next level-2 heading, or null. Both
 * headings at once is an error (D23).
 * @param {string} text @returns {string | null | { both: string[] }}
 */
function section(text) {
  const lines = text.split('\n');
  const found = SECTION_HEADINGS.filter((heading) => lines.some((line) => line.trim() === heading));
  if (found.length > 1) return { both: found };
  const start = lines.findIndex((line) => SECTION_HEADINGS.includes(line.trim()));
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** @param {string} [root] @returns {string[]} */
export function recipeErrors(root = '.') {
  const read = (/** @type {string} */ rel) => readOrNull(path.join(root, rel)) ?? '';
  const text = section(read('docs/golden-path.md'));
  /** @type {string[]} */
  const errors = [];
  if (text === null) errors.push('docs/golden-path.md: section "## Een tweede schil" is missing');
  else if (typeof text !== 'string')
    errors.push(`docs/golden-path.md: heading "${SECTION_HEADINGS.join('" and "')}" both present`);
  else {
    for (const reference of REFERENCES) {
      if (!text.includes(reference))
        errors.push(`docs/golden-path.md, section "Een tweede schil": does not name \`${reference}\``);
    }
    for (const [, content] of text.matchAll(/`([^`]+)`/g)) {
      const filePath = withoutEntry(content ?? '');
      if (!PATH.test(filePath) || filePath.includes('<')) continue;
      if (!existsSync(path.join(root, filePath)))
        errors.push(`docs/golden-path.md, section "Een tweede schil": path \`${filePath}\` does not exist`);
    }
  }
  const skill = read(SKILL);
  if (!skill.includes('docs/golden-path.md')) errors.push(`${SKILL}: does not point to "docs/golden-path.md"`);
  // The section name in Dutch or English, as the heading itself (spec english-conversion-expand, AC-43); a pointer that
  // names both passes, because it is no heading.
  if (
    !conceptOf('shellHeading')
      .pairs.flat()
      .some((name) => skill.includes(name))
  )
    errors.push(`${SKILL}: does not point to "Een tweede schil"`);
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errors = [...shellsErrors(), ...recipeErrors()];
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log('check:schillen: every shell tested, every layout route with a shell, recipe complete');
}
