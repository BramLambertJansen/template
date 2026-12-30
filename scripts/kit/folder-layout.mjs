// Finding arch10-map-outdated (review 2026-12-01): R-ARCH-10 in `docs/framework.md` names per layer under `src/` the
// directories and modules at the first level, and R-ARCH-08 asks for a rule for a new layer. This check holds the list
// against the tracked files, in two directions: what is on disk and not in the list, and what is in the list and not
// on disk. Checked: every directory at the first level of the layers below, and with `modules` also every `.ts` file
// directly in the layer that is not a test (name without extension). Only in the template (`maintenance.repository` in
// `.claude/gates.json`): in an app the rulebook is closed and an app ADR records an own directory (R-ARCH-07).
// Key `docs:folder-layout:<layer>:<name>`. Called from `docsViolations` (check-docs.mjs).

/** @typedef {{ key: string, message: string }} Violation */

const RULEBOOK = 'docs/framework.md';
const DEFINITION = '- **R-ARCH-10**';

/** The layers the check covers; `modules`: also single `.ts` files directly in the layer. */
export const LAYERS = [
  { layer: 'src/core/api', modules: true },
  { layer: 'src/core/web', modules: false },
  { layer: 'src/core/shared', modules: true },
  { layer: 'src/web', modules: false },
  { layer: 'src/api', modules: true },
  { layer: 'src/shared', modules: true },
];

const TEST = /\.test(?:-d)?\.tsx?$/;

/**
 * The names per layer from the rule R-ARCH-10: after `` `<layer>/` `` a comma list up to the next `;`; an explanation in
 * brackets after a name is dropped. No definition found: null.
 * @param {string} text @returns {Map<string, Set<string>> | null}
 */
export function listFromRulebook(text) {
  const line = text.split('\n').find((r) => r.startsWith(DEFINITION));
  if (line === undefined) return null;
  /** @type {Map<string, Set<string>>} */
  const list = new Map();
  for (const { layer } of LAYERS) {
    const begin = line.indexOf(`\`${layer}/\``);
    if (begin < 0) continue;
    const rest = line.slice(begin + layer.length + 3);
    const part = rest.split(';')[0] ?? '';
    const names = part
      .replace(/\([^)]*\)/g, '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    list.set(layer, new Set(names));
  }
  return list;
}

/**
 * The names at the first level of a layer in the tracked files.
 * @param {readonly string[]} files @param {{ layer: string, modules: boolean }} layer @returns {Set<string>}
 */
export function namesOnDisk(files, { layer, modules }) {
  /** @type {Set<string>} */
  const names = new Set();
  for (const file of files) {
    if (!file.startsWith(`${layer}/`)) continue;
    const rest = file.slice(layer.length + 1);
    const slash = rest.indexOf('/');
    if (slash > 0) names.add(rest.slice(0, slash));
    else if (modules && rest.endsWith('.ts') && !TEST.test(rest)) names.add(rest.slice(0, -'.ts'.length));
  }
  return names;
}

/**
 * @param {readonly string[]} files @param {(file: string) => string} read @param {boolean} inTemplate
 * @returns {Violation[]}
 */
export function dirLayoutViolations(files, read, inTemplate) {
  if (!inTemplate || !files.includes(RULEBOOK)) return [];
  const list = listFromRulebook(read(RULEBOOK));
  if (list === null) {
    return [
      {
        key: 'docs:folder-layout:rule',
        message: `${RULEBOOK}: R-ARCH-10 is missing; the directory layout cannot be checked`,
      },
    ];
  }
  /** @type {Violation[]} */
  const errors = [];
  for (const layer of LAYERS) {
    const named = list.get(layer.layer);
    if (named === undefined) {
      errors.push({
        key: `docs:folder-layout:${layer.layer}`,
        message: `${RULEBOOK}: R-ARCH-10 does not name \`${layer.layer}/\` as a layer of its own with a list`,
      });
      continue;
    }
    const onDisk = namesOnDisk(files, layer);
    for (const name of [...onDisk].sort()) {
      if (!named.has(name))
        errors.push({
          key: `docs:folder-layout:${layer.layer}:${name}`,
          message: `${layer.layer}/${name} is not in R-ARCH-10 (${RULEBOOK}); name it there or move it (R-ARCH-08)`,
        });
    }
    for (const name of [...named].sort()) {
      if (!onDisk.has(name))
        errors.push({
          key: `docs:folder-layout:${layer.layer}:${name}`,
          message: `R-ARCH-10 (${RULEBOOK}) names ${layer.layer}/${name}, but it does not exist; remove it from the list`,
        });
    }
  }
  return errors;
}
