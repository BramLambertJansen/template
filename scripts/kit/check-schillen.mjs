// check-schillen (spec schillen, deel B; framework §7): every shell on ShellFrame has a shellContract suite, every layout
// route renders a registered shell and ShellFrame is only in a shell in src/core/web/ui or src/web/ui.
// Besides, the recipe "Een tweede schil" in docs/gouden-pad.md (AC-13). Pure functions on a root, like
// check-koppelingsvorm.mjs; test/rails/check-schillen.test.ts calls them with fixture repos. Static: the TypeScript
// parser reads the sources, nothing is loaded or run.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';

const RECEPT = 'see docs/gouden-pad.md, section "Een tweede schil"';
const UI_DIRS = ['src/core/web/ui/', 'src/web/ui/'];
const ROUTES = 'src/web/routes/';
const VASTE_SCHILLEN = new Set(['SidebarShell', 'TopbarShell', 'AppShell']);
const LAYOUT_ID = /^\/_[^/]+$/;
const EXTENSIES = ['.tsx', '.ts'];

/** @typedef {{ file: string, name: string }} Ref */
/** @typedef {{ rel: string, sf: ts.SourceFile }} Bron */

const isTest = (/** @type {string} */ rel) =>
  /\.test\.tsx?$/.test(rel) || rel.startsWith('test/') || rel.startsWith('e2e/');
const inUi = (/** @type {string} */ rel) => UI_DIRS.some((dir) => rel.startsWith(dir));
const key = (/** @type {Ref} */ ref) => `${ref.file}#${ref.name}`;

/** All .ts and .tsx files under dir (repo-relative, with /), without node_modules and the generated route tree. */
function bestanden(/** @type {string} */ root, /** @type {string} */ dir) {
  const abs = path.join(root, dir);
  if (!existsSync(abs)) return [];
  /** @type {string[]} */
  const uit = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== 'node_modules') uit.push(...bestanden(root, rel));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.gen.ts')) uit.push(rel);
  }
  return uit;
}

/** The content of a file, or null when it is not there or is no file: read and catch the error, do not look first. */
function leesOfNull(/** @type {string} */ abs) {
  try {
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function bronnen(/** @type {string} */ root) {
  /** @type {Map<string, ts.SourceFile>} */
  const cache = new Map();
  /** @param {string} rel @returns {ts.SourceFile | null} */
  return (rel) => {
    const hit = cache.get(rel);
    if (hit !== undefined) return hit;
    const tekst = leesOfNull(path.join(root, rel));
    if (tekst === null) return null;
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, tekst, ts.ScriptTarget.Latest, true, kind);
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
  const kandidaten = [base, ...EXTENSIES.map((ext) => base + ext), ...EXTENSIES.map((ext) => `${base}/index${ext}`)];
  return kandidaten.find((rel) => existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile()) ?? null;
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
function componenten(/** @type {ts.SourceFile} */ sf) {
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
function gerenderd(/** @type {ts.Node} */ node) {
  /** @type {Set<string>} */
  const namen = new Set();
  const loop = (/** @type {ts.Node} */ n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName))
      namen.add(n.tagName.text);
    if (
      ts.isCallExpression(n) &&
      n.arguments[0] !== undefined &&
      ts.isIdentifier(n.arguments[0]) &&
      (n.expression.getText() === 'createElement' || n.expression.getText().endsWith('.createElement'))
    )
      namen.add(n.arguments[0].text);
    ts.forEachChild(n, loop);
  };
  loop(node);
  return namen;
}

/**
 * The specifier and the name under which a file takes a name from another file: a named import or a re-export
 * (export { A as B } from …). Null when the file does not bring in the name that way.
 * @returns {{ spec: string, name: string } | null}
 */
function bron(/** @type {ts.SourceFile} */ sf, /** @type {string} */ name) {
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
function herkomst(/** @type {Ctx} */ ctx, /** @type {Ref} */ ref, depth = 0) {
  const sf = ctx.bron(ref.file);
  if (sf === null || depth > 5) return null;
  if (componenten(sf).has(ref.name)) return ref;
  const via = bron(sf, ref.name);
  const doel = via === null ? null : resolve(ctx.root, ref.file, via.spec);
  return via === null || doel === null ? null : herkomst(ctx, { file: doel, name: via.name }, depth + 1);
}

/** @typedef {{ refs: Set<string>, namen: Set<string> }} Register */
/** @typedef {{ root: string, bron: (rel: string) => ts.SourceFile | null, register: Register }} Ctx */

/** Is name in file (after resolving) ShellFrame? */
function isFrame(/** @type {Ctx} */ ctx, /** @type {string} */ file, /** @type {string} */ name) {
  if (name === 'ShellFrame') return true;
  const sf = ctx.bron(file);
  return sf !== null && imports(sf).get(name)?.name === 'ShellFrame';
}

/** Rule 1 and the candidates: components in the UI directories that render ShellFrame. */
function frameSchillen(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  /** @type {Ref[]} */
  const uit = [];
  for (const file of src.filter((rel) => inUi(rel) && !isTest(rel))) {
    const sf = ctx.bron(file);
    if (sf === null) continue;
    for (const [name, node] of componenten(sf)) {
      if ([...gerenderd(node)].some((tag) => isFrame(ctx, file, tag))) uit.push({ file, name });
    }
  }
  return uit;
}

/** The shells on which a test file runs shellContract(, resolved to their file. */
function suites(/** @type {Ctx} */ ctx, /** @type {string[]} */ tests) {
  /** @type {Set<string>} */
  const uit = new Set();
  for (const file of tests) {
    const sf = ctx.bron(file);
    if (sf === null) continue;
    const loop = (/** @type {ts.Node} */ n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'shellContract' &&
        n.arguments[0] !== undefined &&
        ts.isIdentifier(n.arguments[0])
      ) {
        const ref = imports(sf).has(n.arguments[0].text) ? herkomst(ctx, { file, name: n.arguments[0].text }) : null;
        if (ref !== null) uit.add(key(ref));
      }
      ts.forEachChild(n, loop);
    };
    loop(sf);
  }
  return uit;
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
function rendertSchil(ctx, ref, depth = 0) {
  const { register } = ctx;
  // A fixed shell counts only from core, so a local function with the same name does not count.
  if (VASTE_SCHILLEN.has(ref.name) && ref.file.startsWith('src/core/web/ui/')) return true;
  if (register.refs.has(key(ref))) return true;
  const sf = ctx.bron(ref.file);
  const node = sf === null || depth > 1 ? undefined : componenten(sf).get(ref.name);
  if (node === undefined) return false;
  return [...gerenderd(node)].some((/** @type {string} */ tag) => /** @returns {boolean} */ {
    const doel = herkomst(ctx, { file: ref.file, name: tag });
    if (doel === null) return VASTE_SCHILLEN.has(tag) || register.namen.has(tag);
    return rendertSchil(ctx, doel, depth + 1);
  });
}

/** Rule 1: a shell on ShellFrame without a suite. Fills the registry with the shells that do have a suite. */
function schilFouten(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  const getoetst = suites(ctx, [...src.filter(isTest), ...bestanden(ctx.root, 'test')]);
  /** @type {string[]} */
  const fouten = [];
  for (const schil of frameSchillen(ctx, src)) {
    if (getoetst.has(key(schil))) {
      ctx.register.refs.add(key(schil));
      ctx.register.namen.add(schil.name);
    } else
      fouten.push(
        `${schil.file}: ${schil.name} renders ShellFrame without a test with shellContract(${schil.name}, …); ${RECEPT}`,
      );
  }
  return fouten;
}

/** Rule 2: a layout route (/_<naam>) whose component renders no registered shell. */
function layoutrouteFouten(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  /** @type {string[]} */
  const fouten = [];
  for (const file of src.filter((rel) => rel.startsWith(ROUTES) && !isTest(rel))) {
    const sf = ctx.bron(file);
    const route = sf === null ? null : fileRoute(sf);
    if (route === null || !LAYOUT_ID.test(route.id)) continue;
    const name = route.component;
    const ref = name === null ? null : (herkomst(ctx, { file, name }) ?? { file, name });
    if (ref === null || !rendertSchil(ctx, ref))
      fouten.push(
        `${file}: layout route ${route.id} renders no registered shell (SidebarShell, TopbarShell or an own shell with shellContract); ${RECEPT}`,
      );
  }
  return fouten;
}

/** Rule 3: ShellFrame rendered outside the UI directories and test files. */
function frameBuitenUiFouten(/** @type {Ctx} */ ctx, /** @type {string[]} */ src) {
  return src
    .filter((rel) => !inUi(rel) && !isTest(rel))
    .filter((file) => {
      const sf = ctx.bron(file);
      return sf !== null && [...gerenderd(sf)].some((tag) => isFrame(ctx, file, tag));
    })
    .map((file) => `${file}: renders ShellFrame outside a shell in src/core/web/ui/ or src/web/ui/; ${RECEPT}`);
}

/** @param {string} [root] @returns {string[]} */
export function schillenFouten(root = '.') {
  /** @type {Ctx} */
  const ctx = { root, bron: bronnen(root), register: { refs: new Set(), namen: new Set() } };
  const src = bestanden(root, 'src');
  return [...schilFouten(ctx, src), ...layoutrouteFouten(ctx, src), ...frameBuitenUiFouten(ctx, src)];
}

const VERWIJZINGEN = [
  'ShellFrame',
  'shellContract',
  'src/shared/permissions.ts',
  'src/web/features/layout/',
  'src/web/lib/nav.ts',
  'e2e/shell.spec.ts',
  'src/web/features/layout/twee-schillen.test.tsx',
];
const PAD = /^(src|e2e|test|docs|\.claude)\//;
const SKILL = '.claude/skills/nieuw-scherm/SKILL.md';

/** A path without a line suffix (`pad:12` or `pad:12-20`); without a regex with backtracking. */
function zonderRegel(/** @type {string} */ tekst) {
  const dubbelepunt = tekst.lastIndexOf(':');
  if (dubbelepunt === -1) return tekst;
  const [van, tot, ...rest] = tekst.slice(dubbelepunt + 1).split('-');
  const getal = (/** @type {string | undefined} */ deel) =>
    deel !== undefined && deel !== '' && [...deel].every((teken) => teken >= '0' && teken <= '9');
  const regel = rest.length === 0 && getal(van) && (tot === undefined || getal(tot));
  return regel ? tekst.slice(0, dubbelepunt) : tekst;
}

// The section heading in Dutch or English from the shared word table (spec english-conversion-expand, deel J).
const SECTIEKOPPEN = conceptOf('shellHeading')
  .pairs.flat()
  .map((woord) => `## ${woord}`);

/**
 * The text of the section "## Een tweede schil" (or "## A second shell") up to the next level-2 heading, or null. Both
 * headings at once is an error (D23).
 * @param {string} tekst @returns {string | null | { beide: string[] }}
 */
function sectie(tekst) {
  const regels = tekst.split('\n');
  const gevonden = SECTIEKOPPEN.filter((kop) => regels.some((regel) => regel.trim() === kop));
  if (gevonden.length > 1) return { beide: gevonden };
  const start = regels.findIndex((regel) => SECTIEKOPPEN.includes(regel.trim()));
  if (start === -1) return null;
  const rest = regels.slice(start + 1);
  const eind = rest.findIndex((regel) => regel.startsWith('## '));
  return (eind === -1 ? rest : rest.slice(0, eind)).join('\n');
}

/** @param {string} [root] @returns {string[]} */
export function receptFouten(root = '.') {
  const lees = (/** @type {string} */ rel) => leesOfNull(path.join(root, rel)) ?? '';
  const tekst = sectie(lees('docs/gouden-pad.md'));
  /** @type {string[]} */
  const fouten = [];
  if (tekst === null) fouten.push('docs/gouden-pad.md: section "## Een tweede schil" is missing');
  else if (typeof tekst !== 'string')
    fouten.push(`docs/gouden-pad.md: heading "${SECTIEKOPPEN.join('" and "')}" both present`);
  else {
    for (const verwijzing of VERWIJZINGEN) {
      if (!tekst.includes(verwijzing))
        fouten.push(`docs/gouden-pad.md, section "Een tweede schil": does not name \`${verwijzing}\``);
    }
    for (const [, inhoud] of tekst.matchAll(/`([^`]+)`/g)) {
      const pad = zonderRegel(inhoud ?? '');
      if (!PAD.test(pad) || pad.includes('<')) continue;
      if (!existsSync(path.join(root, pad)))
        fouten.push(`docs/gouden-pad.md, section "Een tweede schil": path \`${pad}\` does not exist`);
    }
  }
  const skill = lees(SKILL);
  if (!skill.includes('docs/gouden-pad.md')) fouten.push(`${SKILL}: does not point to "docs/gouden-pad.md"`);
  // The section name in Dutch or English, as the heading itself (spec english-conversion-expand, AC-43); a pointer that
  // names both passes, because it is no heading.
  if (
    !conceptOf('shellHeading')
      .pairs.flat()
      .some((naam) => skill.includes(naam))
  )
    fouten.push(`${SKILL}: does not point to "Een tweede schil"`);
  return fouten;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fouten = [...schillenFouten(), ...receptFouten()];
  for (const fout of fouten) console.error(fout);
  if (fouten.length > 0) process.exit(1);
  console.log('check:schillen: every shell tested, every layout route with a shell, recipe complete');
}
