// Lesson #432: what the guard or a hook runs loads only Node built-ins and files that are there at runtime.
// The guard jobs in .github/workflows/guard.yml run without install on a checkout of the whole commit (ADR 0045
// point 15–19): there anything in the repo may load, but no npm package. The loader (.claude/hooks/loader.mjs) unpacks
// only the tree `rails/hooks` of main and starts the hook there (R-ROLE-09): so a hook may not import outside
// `rails/hooks/`, and a stub in `.claude/hooks` not outside `.claude/hooks/`. Lint, typecheck and unit tests see
// neither, because locally node_modules and the whole repo are there. This module walks the import graph with
// dependency-cruiser (a parser, R-CODE-01) from all entry points. It runs itself only in the tests
// (test/rails/guard-imports.test.ts) and is not part of that graph.
// Known gaps: a dynamic import with a computed name (`import(name)`) and
// `process.getBuiltinModule('module')` cannot be seen statically as an import.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cruise } from 'dependency-cruiser';

const workflow = '.github/workflows/guard.yml';
const hookDirs = ['.claude/hooks', 'rails/hooks'];
// `node <script>` in a run step, also in a block with several lines or after `;`, `&&`, `|`.
const nodeRun = /(?:^|[\s;&|])node\s+([\w./-]+\.(?:mjs|cjs|js))\b/g;
// Every other form (`node --optie script.mjs`, `node -e`) would silently become no entry point: so the check fails
// closed.
const otherNodeRun = /(?:^|[\s;&|])node\s+-/;
// node:module gives createRequire and register: with those, code loads a package around the import graph.
const forbiddenBuiltins = new Set(['module']);

/** @typedef {{ from: string, to: string, reason: 'npm-package' | 'node:module' | 'outside-hook-directory' }} Violation */

/**
 * Entry points relative to baseDir, sorted: every script that guard.yml starts with `node`, plus every `.mjs` directly
 * in a hook directory (the loader starts `rails/hooks/<name>.mjs`, the stubs are in `.claude/hooks`).
 * @param {string} baseDir
 */
export function guardEntries(baseDir) {
  /** @type {Set<string>} */
  const entries = new Set();
  const yml = path.join(baseDir, workflow);
  if (existsSync(yml)) {
    const text = readFileSync(yml, 'utf8');
    const other = text.split('\n').find((line) => otherNodeRun.test(line));
    if (other !== undefined)
      throw new Error(`${workflow}: unknown node call, extend guard-imports.mjs: ${other.trim()}`);
    for (const match of text.matchAll(nodeRun)) entries.add(path.posix.normalize(match[1] ?? ''));
  }
  for (const dir of hookDirs) {
    const full = path.join(baseDir, dir);
    if (!existsSync(full)) continue;
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.mjs')) entries.add(`${dir}/${entry.name}`);
    }
  }
  return [...entries].sort();
}

/**
 * Every import in the graph from guardEntries that does not load at runtime, sorted.
 * @param {string} baseDir
 * @returns {Promise<Violation[]>}
 */
export async function guardImportViolations(baseDir) {
  const entries = guardEntries(baseDir);
  if (entries.length === 0) throw new Error(`no entry points found under ${baseDir}`);
  const { output } = await cruise(entries, { baseDir, doNotFollow: { path: 'node_modules' } });
  if (typeof output === 'string') throw new Error('dependency-cruiser returned no result object');
  const modules = new Map(output.modules.map((module) => [module.source, module]));
  /** @type {Map<string, Violation>} */
  const violations = new Map();
  /** @param {Violation} violation */
  const add = (violation) => violations.set(`${violation.from} ${violation.to} ${violation.reason}`, violation);
  for (const module of modules.values()) {
    if (module.coreModule === true || inNodeModules(module.source)) continue;
    for (const dependency of module.dependencies) {
      const reason = loadReason(dependency);
      if (reason !== null) add({ from: module.source, to: dependency.module, reason });
    }
  }
  for (const entry of entries) {
    const zone = hookDirs.find((dir) => entry.startsWith(`${dir}/`));
    if (zone !== undefined) outsideZone(modules, entry, `${zone}/`).forEach(add);
  }
  return [...violations.values()].sort((a, b) => `${a.from} ${a.to}`.localeCompare(`${b.from} ${b.to}`));
}

/** @param {{ coreModule: boolean, module: string, couldNotResolve: boolean, resolved: string, dependencyTypes: string[] }} dependency */
function loadReason(dependency) {
  if (dependency.coreModule)
    return forbiddenBuiltins.has(dependency.module.replace(/^node:/, '')) ? 'node:module' : null;
  return ownFile(dependency) ? null : 'npm-package';
}

/**
 * Local imports that end up outside its directory from a hook entry point; the graph behind them already counts in the
 * npm check.
 * @param {Map<string, { dependencies: { couldNotResolve: boolean, resolved: string, module: string, dependencyTypes: string[] }[] }>} modules
 * @param {string} entry
 * @param {string} zone
 * @returns {Violation[]}
 */
function outsideZone(modules, entry, zone) {
  /** @type {Violation[]} */
  const found = [];
  const seen = new Set([entry]);
  const queue = [entry];
  for (let source = queue.shift(); source !== undefined; source = queue.shift()) {
    for (const dependency of modules.get(source)?.dependencies ?? []) {
      if (!ownFile(dependency)) continue;
      if (!dependency.resolved.startsWith(zone))
        found.push({ from: source, to: dependency.module, reason: 'outside-hook-directory' });
      else if (!seen.has(dependency.resolved)) {
        seen.add(dependency.resolved);
        queue.push(dependency.resolved);
      }
    }
  }
  return found;
}

/** @param {string} file */
function inNodeModules(file) {
  return file.split('/').includes('node_modules');
}

/** A resolved file in the repo, outside node_modules; a bare package or something unresolvable never is.
 * @param {{ couldNotResolve: boolean, resolved: string, dependencyTypes: string[] }} dependency */
function ownFile(dependency) {
  if (dependency.couldNotResolve || inNodeModules(dependency.resolved)) return false;
  return (
    dependency.dependencyTypes.includes('local') &&
    !path.isAbsolute(dependency.resolved) &&
    !dependency.resolved.startsWith('..')
  );
}
