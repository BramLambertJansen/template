// node scripts/kit/starter-assemble.mjs <targetDir> [--force] --tag <template-v<x.y.z>> --commit <40-character SHA>
// node scripts/kit/starter-assemble.mjs <targetDir> [--force] --trial [--commit <40-character SHA>]
// Assembles the starter repo (repo split step 3, docs/plans/backlog/starter-design.md). Copies every file of
// `.kit/starter.json` into the target (paths kept), then overlays `starter/` last: `starter/github/**` -> `.github/**`,
// `starter/hooks/**` -> `.claude/hooks/**`, everything else under `starter/` -> the same relative path at the root (a
// trailing `.overlay` is dropped). The manifest lists `files`, `rootFiles` and `trees` (a directory copied whole, minus its
// `exclude` globs). `classes` says of every path in the app whose it is (docs/plans/backlog/app-updates.md §3): a path with
// no class or with two stops the assembly. The versions in the workflows come from the template's own
// (starter-versions.mjs). A skill or agent that does not read the extension of the app stops the assembly
// (starter-extensions.mjs). It writes `.kit/classes.json` and, last, the birth card `.kit/owned.json` (kit-card.mjs, spec
// app-knows-its-kit), so it wants a release or a trial named. Refuses a non-empty target without --force and a target
// inside this repo. Nothing outside the manifest and `starter/` is copied. Built-ins only.
import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CARD, CLASSES_FILE, STARTER as STARTER_REPOSITORY, cardText, classesText } from './kit-card.mjs';
import { fileValue, kitRepository, namedRelease, ReleaseError } from './kit-card.mjs';
import { AssembleError } from './starter-error.mjs';
import { checkReadingLines, extensionReaders, REPO_FILE } from './starter-extensions.mjs';
import { releaseFiles } from './starter-release-notes.mjs';
import { isWorkflow, templateVersions, withTemplateVersions } from './starter-versions.mjs';

export { AssembleError };

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MANIFEST = '.kit/starter.json';
const STARTER = 'starter';
const SUPPRESSIONS = 'eslint-suppressions.json';
// Overlay prefixes under starter/: the first matching prefix is replaced by its target.
const REMAP = /** @type {const} */ ([
  ['github/', '.github/'],
  ['hooks/', '.claude/hooks/'],
]);

/** Where a file under `starter/` lands, relative to the target root. @param {string} rel path below starter/ */
export function overlayTarget(rel) {
  // `x.overlay` lands as `x`: a file that tools would otherwise pick up in place (eslint.config.js) keeps a neutral name.
  if (rel.endsWith('.overlay')) return overlayTarget(rel.slice(0, -'.overlay'.length));
  for (const [from, to] of REMAP) {
    if (rel.startsWith(from)) return to + rel.slice(from.length);
  }
  return rel;
}

/** lstat that returns null when the path does not exist. @param {string} file */
function lstatOrNull(file) {
  try {
    return lstatSync(file);
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}

/**
 * Refuses a symlink on any segment of `rel` below `root` (every segment that exists). Returns the lstat of the last
 * segment, or null when the path does not exist.
 * @param {string} root @param {string} rel
 */
function lstatNoSymlink(root, rel) {
  let current = root;
  let stat = null;
  for (const segment of rel.split('/')) {
    current = path.join(current, segment);
    stat = lstatOrNull(current);
    if (stat === null) return null;
    if (stat.isSymbolicLink()) throw new AssembleError(`${path.relative(root, current)} is a symlink`);
  }
  return stat;
}

/** @param {string} rel a manifest path @param {string} repo */
function checkManifestPath(rel, repo) {
  const normal = path.posix.normalize(rel);
  if (path.isAbsolute(rel) || normal.startsWith('..') || normal !== rel) {
    throw new AssembleError(`manifest path "${rel}" is not a clean relative path inside the repo`);
  }
  if (!lstatNoSymlink(repo, rel)?.isFile()) throw new AssembleError(`manifest file "${rel}" does not exist`);
}

/** Glob to RegExp: `**` any depth, `*` within a segment, `?` one character. @param {string} glob */
export function globToRegExp(glob) {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\uE001')
    .replace(/\*\*/g, '\uE002')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\uE001/g, '(?:.*/)?')
    .replace(/\uE002/g, '.*');
  return new RegExp(`^${body}$`);
}

/** @param {unknown} list @param {string} name @returns {string[]} */
function stringList(list, name) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.some((f) => typeof f !== 'string')) {
    throw new AssembleError(`${MANIFEST}: "${name}" must be a list of strings`);
  }
  return list;
}

/** The trees of the manifest: `{ dir, exclude }`, checked. @param {unknown} trees */
function manifestTrees(trees) {
  if (trees === undefined) return [];
  if (!Array.isArray(trees)) throw new AssembleError(`${MANIFEST}: "trees" must be a list`);
  return trees.map((tree) => {
    const dir = typeof tree?.path === 'string' ? tree.path : '';
    const normal = path.posix.normalize(dir);
    if (dir === '' || path.isAbsolute(dir) || normal.startsWith('..') || normal !== dir || dir.endsWith('/')) {
      throw new AssembleError(`manifest tree "${dir}" is not a clean relative directory inside the repo`);
    }
    return { dir, exclude: stringList(tree.exclude, `trees[${dir}].exclude`).map(globToRegExp) };
  });
}

/**
 * The rules of a parsed manifest, without touching the disk: `files` and `rootFiles` as listed, and the trees.
 * @param {unknown} manifest
 */
export function manifestRules(manifest) {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new AssembleError(`${MANIFEST}: it must be an object`);
  }
  const files = stringList('files' in manifest ? manifest.files : undefined, 'files');
  const rootFiles = stringList('rootFiles' in manifest ? manifest.rootFiles : undefined, 'rootFiles');
  const trees = manifestTrees('trees' in manifest ? manifest.trees : undefined);
  return { listed: [...files, ...rootFiles], trees };
}

/** @param {{ exclude: RegExp[] }} tree @param {string} rel */
const excluded = ({ exclude }, rel) => exclude.some((re) => re.test(rel));

/**
 * Whether a tracked path belongs to the manifest, by path alone (`node_modules` is never part of a tree).
 * @param {ReturnType<typeof manifestRules>} rules @param {string} rel
 */
export function matchesManifest({ listed, trees }, rel) {
  if (listed.includes(rel)) return true;
  if (rel.split('/').slice(0, -1).includes('node_modules')) return false;
  return trees.some((tree) => rel.startsWith(`${tree.dir}/`) && !excluded(tree, rel));
}

const CLASSES = /** @type {const} */ (['kit', 'seed', 'merged', 'generated']);
/** @typedef {(typeof CLASSES)[number]} FileClass */

/**
 * One pattern of a class: a glob, or `{ path, except }` for a glob without some paths of another class.
 * @param {unknown} entry @param {string} name @returns {{ glob: string, except: string[] }}
 */
function classPattern(entry, name) {
  if (typeof entry === 'string') return { glob: entry, except: [] };
  const { path: glob, except } = typeof entry === 'object' && entry !== null ? Object(entry) : {};
  const excepted = stringList(except, `${name}[].except`);
  if (typeof glob !== 'string' || excepted.length === 0) {
    throw new AssembleError(`${MANIFEST}: "${name}" holds patterns: a text, or a "path" with a filled "except"`);
  }
  return { glob, except: excepted };
}

/** The patterns of one class. @param {unknown} list @param {string} name */
function classPatterns(list, name) {
  if (!Array.isArray(list)) throw new AssembleError(`${MANIFEST}: "${name}" must be a list`);
  return list.map((entry) => classPattern(entry, name));
}

/** One merged file: its path, and the lists an app may add entries to. @param {unknown} entry @returns {[string, string[]]} */
function mergedEntry(entry) {
  const { path: file, appMayAdd } = typeof entry === 'object' && entry !== null ? Object(entry) : {};
  const lists = stringList(appMayAdd, 'classes.merged[].appMayAdd');
  if (typeof file !== 'string' || lists.length === 0) {
    throw new AssembleError(`${MANIFEST}: "classes.merged" needs a "path" and a filled "appMayAdd" per file`);
  }
  return [file, lists];
}

/**
 * The classes of a parsed manifest: the glob patterns with their class, and per merged file what an app may add to.
 * @param {unknown} manifest
 * @returns {{ patterns: { cls: FileClass, glob: string, except: string[] }[], appMayAdd: Map<string, string[]> }}
 */
export function classRules(manifest) {
  const classes = typeof manifest === 'object' && manifest !== null && 'classes' in manifest ? manifest.classes : null;
  if (typeof classes !== 'object' || classes === null || Array.isArray(classes)) {
    throw new AssembleError(`${MANIFEST}: "classes" must be an object`);
  }
  const unknown = Object.keys(classes).filter((name) => !CLASSES.some((cls) => cls === name));
  if (unknown.length > 0) throw new AssembleError(`${MANIFEST}: "classes" has an unknown class: ${unknown.join(', ')}`);
  const lists = new Map(Object.entries(classes));
  const merged = lists.get('merged') ?? [];
  if (!Array.isArray(merged)) throw new AssembleError(`${MANIFEST}: "classes.merged" must be a list`);
  const appMayAdd = new Map(merged.map(mergedEntry));
  const patterns = CLASSES.flatMap((cls) => {
    const list = cls === 'merged' ? [...appMayAdd.keys()] : (lists.get(cls) ?? []);
    return classPatterns(list, `classes.${cls}`).map((pattern) => ({ cls, ...pattern }));
  });
  return { patterns, appMayAdd };
}

/**
 * The class of every path of the assembled starter; a path with no class or with two is an error.
 * @param {string[]} paths @param {ReturnType<typeof classRules>} rules
 * @returns {Map<string, FileClass>}
 */
function classify(paths, { patterns }) {
  const compiled = patterns.map(({ cls, glob, except }) => ({
    cls,
    re: globToRegExp(glob),
    exclude: except.map(globToRegExp),
  }));
  /** @type {Map<string, FileClass>} */
  const classes = new Map();
  const none = [];
  const several = [];
  for (const rel of paths) {
    const [cls, ...more] = new Set(
      compiled.filter((pattern) => pattern.re.test(rel) && !excluded(pattern, rel)).map((pattern) => pattern.cls),
    );
    if (cls === undefined) none.push(rel);
    else if (more.length > 0) several.push(`${rel} (${[cls, ...more].join(', ')})`);
    else classes.set(rel, cls);
  }
  const problems = [
    ...(none.length > 0 ? [`no class: ${none.join(', ')}`] : []),
    ...(several.length > 0 ? [`more than one class: ${several.join(', ')}`] : []),
  ];
  if (problems.length > 0) throw new AssembleError(`${MANIFEST}: "classes" gives ${problems.join('; ')}`);
  return classes;
}

/** Every file of the manifest: `files`, `rootFiles` and the trees, repo-relative, deduplicated and sorted. @param {string} repo @returns {string[]} */
export function manifestFiles(repo) {
  const { listed, trees } = manifestRules(JSON.parse(readFileSync(path.join(repo, MANIFEST), 'utf8')));
  for (const rel of listed) checkManifestPath(rel, repo);
  const found = new Set(listed);
  for (const tree of trees) {
    if (!lstatNoSymlink(repo, tree.dir)?.isDirectory()) {
      throw new AssembleError(`manifest tree "${tree.dir}" does not exist`);
    }
    for (const rel of walk(path.join(repo, tree.dir), path.join(repo))) {
      if (!excluded(tree, rel)) found.add(rel);
    }
  }
  return [...found].sort();
}

/** Regular files below `dir`, as paths relative to it, sorted; a symlink is refused. @param {string} dir @returns {string[]} */
function walk(dir, base = dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new AssembleError(`${path.relative(base, full)} is a symlink`);
    if (entry.isDirectory() && entry.name === 'node_modules') continue;
    if (entry.isDirectory()) found.push(...walk(full, base));
    else found.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return found.sort();
}

/**
 * The overlays, a workflow with its text: the source with the versions of the template.
 * @param {string} repo @param {string[]} files paths below starter/
 * @returns {{ from: string, to: string, text?: string }[]}
 */
function overlays(repo, files) {
  const all = files.map((rel) => ({ from: `${STARTER}/${rel}`, to: overlayTarget(rel) }));
  if (!all.some(({ to }) => isWorkflow(to))) return all;
  const versions = templateVersions(repo);
  return all.map(({ from, to }) => {
    if (!isWorkflow(to)) return { from, to };
    return { from, to, text: withTemplateVersions(readFileSync(path.join(repo, from), 'utf8'), from, versions) };
  });
}

/**
 * The reading line of every skill and agent, in the text that lands in the app (an overlay wins).
 * @param {string} repo @param {string[]} paths @param {{ from: string, to: string, text?: string }[]} overlay
 */
function checkExtensions(repo, paths, overlay) {
  const sources = new Map(overlay.map((file) => [file.to, file]));
  const read = [...extensionReaders(paths).map(({ file }) => file), ...paths.filter((rel) => rel === REPO_FILE)];
  const texts = read.map((rel) => {
    const { from = rel, text } = sources.get(rel) ?? {};
    return /** @type {const} */ ([rel, text ?? readFileSync(path.join(repo, from), 'utf8')]);
  });
  checkReadingLines(new Map(texts));
}

/**
 * The ESLint suppressions of the starter: only the entries of files that are in it, else ESLint fails in the app on a
 * file it does not have. Nothing when the manifest does not name the file.
 * @param {string} repo @param {string[]} copy @param {Map<string, FileClass>} classes
 * @returns {{ from: string, to: string, text: string }[]}
 */
function suppressions(repo, copy, classes) {
  if (!copy.includes(SUPPRESSIONS)) return [];
  const all = Object.entries(JSON.parse(readFileSync(path.join(repo, SUPPRESSIONS), 'utf8')));
  const kept = Object.fromEntries(all.filter(([file]) => classes.has(file)));
  return [{ from: SUPPRESSIONS, to: SUPPRESSIONS, text: `${JSON.stringify(kept, null, 2)}\n` }];
}

/** The card and the classes are made by the assembly; a source on one of them would be lost. @param {string[]} paths */
function checkOwnFiles(paths) {
  const taken = [CARD, CLASSES_FILE].find((file) => paths.includes(file));
  if (taken !== undefined) {
    throw new AssembleError(`${taken} is written by the assembly: take it out of ${MANIFEST} or ${STARTER}/`);
  }
}

/**
 * What goes where. `copy` are manifest files; `overlay` are starter/ files with their target path, and with their text
 * when it is not the source as it stands; `classes` gives the class of every path in the app.
 * @param {string} repo
 * @returns {{ copy: string[], overlay: { from: string, to: string, text?: string }[], classes: Map<string, FileClass> }}
 */
export function plan(repo) {
  const copy = manifestFiles(repo);
  const root = path.join(repo, STARTER);
  const files = lstatNoSymlink(repo, STARTER) === null ? [] : walk(root);
  const overlay = [...overlays(repo, files), ...releaseFiles(repo)];
  const sources = [...copy, ...overlay.map(({ to }) => to)];
  // Before classify(): it would otherwise say that the card has no class.
  checkOwnFiles(sources);
  const paths = [...new Set([...sources, CLASSES_FILE])].sort();
  const rules = classRules(JSON.parse(readFileSync(path.join(repo, MANIFEST), 'utf8')));
  const classes = classify(paths, rules);
  checkExtensions(repo, paths, overlay);
  // `from` only gives copyOne() a file to start from; the text replaces it.
  const own = { from: MANIFEST, to: CLASSES_FILE, text: classesText(classes, rules.appMayAdd) };
  return { copy, overlay: [...overlay, ...suppressions(repo, copy, classes), own], classes };
}

/** The real path of `file`, or of its nearest existing parent plus the missing rest. @param {string} file */
function realpathOfNearest(file) {
  const missing = [];
  let current = file;
  while (lstatOrNull(current) === null) {
    missing.unshift(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.join(realpathSync(current), ...missing);
}

/** True when `child` is `parent` or below it, compared by path segments (`..foo` is a sibling). @param {string} parent @param {string} child */
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** @param {string} target @param {string} repo @param {boolean} force */
function checkTarget(target, repo, force) {
  if (isInside(realpathSync(repo), realpathOfNearest(target))) {
    throw new AssembleError(`target ${target} is inside the repo ${repo}`);
  }
  const stat = lstatOrNull(target);
  if (stat === null) return;
  if (stat.isSymbolicLink()) throw new AssembleError(`target ${target} is a symlink`);
  if (!stat.isDirectory()) throw new AssembleError(`target ${target} is not a directory`);
  if (readdirSync(target).length > 0 && !force) {
    throw new AssembleError(`target ${target} is not empty (use --force to write into it)`);
  }
}

/** Refuses a symlink at any existing path the assembly would write to (file or parent directory). @param {string} target @param {string[]} destinations */
function checkDestinations(target, destinations) {
  for (const rel of destinations) {
    const stat = lstatNoSymlink(target, rel);
    if (stat?.isDirectory()) throw new AssembleError(`${rel} exists in the target as a directory`);
  }
}

/** @param {{ repo: string, target: string }} roots @param {{ from: string, to: string, text?: string }} file */
function copyOne({ repo, target }, { from, to, text }) {
  const dest = path.join(target, to);
  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(path.join(repo, from), dest);
  if (text !== undefined) writeFileSync(dest, text);
}

/** namedRelease() with its refusal as an AssembleError: kit-card.mjs imports only `node:` modules. @param {Parameters<typeof namedRelease>[0]} options */
function releaseOf(options) {
  try {
    return namedRelease(options);
  } catch (error) {
    if (error instanceof ReleaseError) throw new AssembleError(error.message);
    throw error;
  }
}

/** The name of the kit for the card; without it the assembly refuses before it writes anything. */
function kitName() {
  try {
    return kitRepository();
  } catch (error) {
    throw new AssembleError(
      '.claude/gates.json: "template.repository" must be a non-empty text, so the card cannot name the kit',
      { cause: error },
    );
  }
}

/**
 * Writes the card over the values of the files as they stand in the target.
 * @param {string} target @param {Parameters<typeof cardText>[0]} release @param {Map<string, FileClass>} classes
 */
function writeCard(target, release, classes) {
  const values = new Map(
    [...classes.keys()].map((rel) => {
      const file = path.join(target, rel);
      return [rel, fileValue(readFileSync(file), (statSync(file).mode & 0o100) !== 0)];
    }),
  );
  writeFileSync(path.join(target, CARD), cardText(release, values, classes));
}

/**
 * Assembles the starter into `target`: a release with `tag` and `commit`, or a `trial`.
 * @param {string} target
 * @param {{ force?: boolean, repo?: string } & Parameters<typeof namedRelease>[0]} [options]
 * @returns {{ copied: number, overridden: string[], overlaid: number, total: number }}
 */
export function assemble(target, options = {}) {
  const release = { ...releaseOf(options), starter: STARTER_REPOSITORY, kit: kitName() };
  const repo = path.resolve(options.repo ?? REPO);
  const dir = path.resolve(target);
  const { copy, overlay, classes } = plan(repo);
  checkTarget(dir, repo, options.force === true);
  checkDestinations(dir, [...copy, ...overlay.map(({ to }) => to), CARD]);
  mkdirSync(dir, { recursive: true });
  // An older card goes before the first write and the new one comes last: a card always belongs to a whole assembly.
  if (lstatOrNull(path.join(dir, CARD)) !== null) unlinkSync(path.join(dir, CARD));
  const roots = { repo, target: dir };
  for (const rel of copy) copyOne(roots, { from: rel, to: rel });
  const manifest = new Set(copy);
  const overridden = overlay.filter(({ to }) => manifest.has(to)).map(({ to }) => to);
  for (const file of overlay) copyOne(roots, file);
  writeCard(dir, release, classes);
  const total = new Set([...copy, ...overlay.map(({ to }) => to), CARD]).size;
  return { copied: copy.length, overridden, overlaid: overlay.length, total };
}

const USAGE =
  'usage: node scripts/kit/starter-assemble.mjs <targetDir> [--force] --tag <template-v<x.y.z>> --commit <40-character SHA>\n' +
  '       node scripts/kit/starter-assemble.mjs <targetDir> [--force] --trial [--commit <40-character SHA>]';

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      force: { type: 'boolean' },
      tag: { type: 'string' },
      commit: { type: 'string' },
      trial: { type: 'boolean' },
    },
  });
  const [target] = positionals;
  if (target === undefined || positionals.length > 1) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    const result = assemble(target, { ...values, force: values.force === true });
    console.log(`starter assembled into ${path.resolve(target)}`);
    console.log(`  ${String(result.copied)} manifest files copied`);
    console.log(
      `  ${String(result.overlaid)} starter/ files overlaid, ${String(result.overridden.length)} of them override a manifest file`,
    );
    for (const file of result.overridden) console.log(`    overridden: ${file}`);
    console.log(`  ${String(result.total)} files in total`);
  } catch (error) {
    if (!(error instanceof AssembleError)) throw error;
    console.error(`starter-assemble: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
