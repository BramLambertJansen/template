// check-koppelingsvorm (spec koppelingsvorm, Check; ADR 0077 point 2): every integration lives in
// src/api/integrations/<name>/ with exactly port.ts, adapter.ts, schemas.ts, contract.test.ts and fixtures/, and every
// directory belongs to a name in the registry. Pure functions like check-policies.mjs; test/rails/integration-form.test.ts
// calls them with integrations.names, so this script itself loads no .ts. The check never counts names that start with `.`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const DIR = 'src/api/integrations';
const NAME = /^[a-z][a-z0-9-]*$/;
/** @type {Readonly<Record<string, Kind>>} */
const COMPONENTS = {
  'port.ts': 'file',
  'adapter.ts': 'file',
  'schemas.ts': 'file',
  'contract.test.ts': 'file',
  fixtures: 'directory',
};

/** @typedef {'directory' | 'file' | 'symlink'} Kind */
/**
 * @typedef {object} Item
 * @property {string} name
 * @property {Kind} kind
 * @property {{ name: string, kind: Kind }[]} components first level, without hidden names
 * @property {string[]} symlinks paths (relative to the directory) of every symlink below it
 * @property {number} fixtures number of files in fixtures/, recursive, without hidden names and symlinks
 * @property {string | null} contract text of contract.test.ts, or null
 */

/** @param {import('node:fs').Dirent} entry @returns {Kind} */
const kindOf = (entry) => (entry.isSymbolicLink() ? 'symlink' : entry.isDirectory() ? 'directory' : 'file');

/** @param {string} dir */
const visible = (dir) => readdirSync(dir, { withFileTypes: true }).filter((entry) => !entry.name.startsWith('.'));

/**
 * Walks a directory recursively (follows no symlinks).
 * @param {string} dir @param {string} rel @returns {{ symlinks: string[], files: number }}
 */
function loop(dir, rel) {
  const outcome = { symlinks: /** @type {string[]} */ ([]), files: 0 };
  for (const entry of visible(dir)) {
    const filePath = rel === '' ? entry.name : `${rel}/${entry.name}`;
    const kind = kindOf(entry);
    if (kind === 'symlink') outcome.symlinks.push(filePath);
    else if (kind === 'file') outcome.files += 1;
    else {
      const under = loop(path.join(dir, entry.name), filePath);
      outcome.symlinks.push(...under.symlinks);
      outcome.files += under.files;
    }
  }
  return outcome;
}

/** @param {string} dir @param {string} name @returns {Item} */
function mapItem(dir, name) {
  const components = visible(dir).map((entry) => ({ name: entry.name, kind: kindOf(entry) }));
  const kindOfPart = (/** @type {string} */ part) => components.find((o) => o.name === part)?.kind;
  const contractPath = path.join(dir, 'contract.test.ts');
  return {
    name,
    kind: 'directory',
    components,
    symlinks: loop(dir, '').symlinks,
    fixtures: kindOfPart('fixtures') === 'directory' ? loop(path.join(dir, 'fixtures'), 'fixtures').files : 0,
    contract: kindOfPart('contract.test.ts') === 'file' ? readFileSync(contractPath, 'utf8') : null,
  };
}

/**
 * Everything under src/api/integrations except index.ts and hidden names; when the directory is missing, [].
 * @param {string} [root] @returns {Item[]}
 */
export function integrationDirs(root = '.') {
  const dir = path.join(root, DIR);
  if (!existsSync(dir)) return [];
  return visible(dir)
    .filter((entry) => !(entry.name === 'index.ts' && kindOf(entry) === 'file'))
    .map((entry) => {
      const kind = kindOf(entry);
      if (kind === 'directory') return mapItem(path.join(dir, entry.name), entry.name);
      return { name: entry.name, kind, components: [], symlinks: [], fixtures: 0, contract: null };
    });
}

/** @param {Item} item @returns {string[]} */
function formErrors(item) {
  const map = `${DIR}/${item.name}`;
  const errors = item.symlinks.map((filePath) => `${map}/${filePath}: symlink; use a plain file or a plain directory`);
  const symlinks = new Set(item.symlinks);
  for (const [part, kind] of Object.entries(COMPONENTS)) {
    const found = item.components.find((o) => o.name === part);
    if (found === undefined) errors.push(`${map}: ${part} is missing (fixed shape: spec koppelingsvorm)`);
    else if (found.kind !== kind && !symlinks.has(part)) {
      errors.push(`${map}: ${part} must be a ${kind}, not a ${found.kind}`);
    }
  }
  for (const component of item.components) {
    if (!(component.name in COMPONENTS) && !symlinks.has(component.name))
      errors.push(`${map}: ${component.name} does not belong in the fixed shape`);
  }
  const fixtures = item.components.find((o) => o.name === 'fixtures');
  if (fixtures?.kind === 'directory' && item.fixtures === 0) errors.push(`${map}: fixtures without a file`);
  return [...errors, ...contractErrors(item, map)];
}

/** @param {Item} item @param {string} map @returns {string[]} */
function contractErrors(item, map) {
  if (item.contract === null) return [];
  const errors = [];
  if (!item.contract.includes('describeContract('))
    errors.push(`${map}/contract.test.ts: does not call describeContract(`);
  if (!item.contract.includes(`'${item.name}'`) && !item.contract.includes(`"${item.name}"`)) {
    errors.push(`${map}/contract.test.ts: does not name the directory name '${item.name}' as literal text`);
  }
  return errors;
}

/**
 * One error per deviation from the fixed shape.
 * @param {{ items: readonly Item[], names: readonly string[] }} input names: the registered names
 * @returns {string[]}
 */
export function integrationFormErrors({ items, names }) {
  const errors = [];
  for (const item of items) {
    const filePath = `${DIR}/${item.name}`;
    if (item.kind === 'symlink') errors.push(`${filePath}: symlink; use a plain directory`);
    else if (item.kind === 'file')
      errors.push(`${filePath}: loose file; only index.ts and a directory per integration`);
    else {
      if (!NAME.test(item.name)) errors.push(`${filePath}: directory name outside the pattern ${String(NAME)}`);
      if (!names.includes(item.name)) errors.push(`${filePath}: not registered in ${DIR}/index.ts`);
      errors.push(...formErrors(item));
    }
  }
  const dirs = new Set(items.filter((item) => item.kind === 'directory').map((item) => item.name));
  for (const name of names) {
    if (!dirs.has(name))
      errors.push(`${DIR}/${name}: registered but without a directory (fixed shape: spec koppelingsvorm)`);
  }
  return errors;
}
