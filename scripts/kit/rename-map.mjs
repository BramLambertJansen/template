// Rename map of the English conversion (spec english-conversion-tools, deel A; ADR 0116; plan docs/english-conversion.md,
// criterion C1). `.kit/rename-map.json` lists every planned Dutch → English name, one entry per rename. The strict
// channel `rename-map` in `pnpm ratchet` checks its shape; `aliasLines` derives the R-id alias lines for
// docs/normen-vervallen.md from the `rid-prefix` entries. Only in the template: in an app (no `onderhoud` in
// .claude/gates.json, or no gates.json) the channel returns nothing, because an app has no rename map of its own.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { inTemplate } from './template-release.mjs';

export const RENAME_MAP = '.kit/rename-map.json';

/** The closed set of entry kinds (spec english-conversion-tools, Datawijzigingen). */
export const KINDS = Object.freeze([
  'file',
  'identifier',
  'pnpm-script',
  'cli-flag',
  'subcommand',
  'cli-value',
  'config-key',
  'config-value',
  'label',
  'check',
  'job',
  'workflow',
  'skill',
  'agent',
  'hook',
  'rid-prefix',
  'token',
]);

/** `planned`: only the old name exists; `both`: old and new are accepted (C2); `new-only`: the old name is gone. */
export const STATES = Object.freeze(['planned', 'both', 'new-only']);

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ kind: string, old: string, new: string, scope?: string, state: string }} Entry */

/** @param {string} reason @param {string} kind @param {string} old @returns {Violation} */
function violation(reason, kind, old) {
  return { key: `rename-map:${reason}:${kind}:${old}`, message: `rename map: ${reason} (${kind} ${old})` };
}

/** A problem with the file itself, not with one entry. @param {string} reason @returns {Violation} */
function fileViolation(reason) {
  return { key: `rename-map:file:${reason}`, message: `rename map: ${RENAME_MAP} ${reason}` };
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the map; a missing or malformed file gives `{ error }`, never a throw.
 * @param {string} root
 * @returns {{ entries: Entry[] } | { error: string }}
 */
export function readRenameMap(root) {
  const file = path.join(root, RENAME_MAP);
  return existsSync(file) ? parseRenameMap(readFileSync(file, 'utf8')) : { error: 'missing' };
}

/**
 * The map as the text of the file, from the working tree or from a commit.
 * @param {string} text
 * @returns {{ entries: Entry[] } | { error: string }}
 */
export function parseRenameMap(text) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: 'not valid JSON' };
  }
  if (!isObject(data) || data['version'] !== 1 || !Array.isArray(data['entries'])) return { error: 'not version 1' };
  /** @type {Entry[]} */
  const entries = [];
  for (const item of data['entries']) {
    const entry = readEntry(item);
    if (typeof entry === 'string') return { error: entry };
    entries.push(entry);
  }
  return { entries };
}

/**
 * One entry of the map, or the reason it is malformed.
 * @param {unknown} item
 * @returns {Entry | string}
 */
function readEntry(item) {
  if (!isObject(item)) return 'entry is not an object';
  const { kind, old, state, scope } = item;
  const next = item['new'];
  if (typeof kind !== 'string' || typeof old !== 'string' || typeof next !== 'string' || typeof state !== 'string')
    return 'entry without kind, old, new or state';
  if (old === '' || next === '') return 'entry with an empty name';
  if (scope !== undefined && typeof scope !== 'string') return 'scope is not a string';
  return scope === undefined ? { kind, old, new: next, state } : { kind, old, new: next, scope, state };
}

/**
 * Names collide or chain only within one namespace: the same kind and, for identifiers, the same scope. The same `old`
 * in two kinds (a subcommand and a token, say) or in two scopes is two different names.
 * @param {Entry} entry
 */
const namespace = (entry) => (entry.kind === 'identifier' ? `${entry.kind}\u0000${entry.scope ?? ''}` : entry.kind);

/** @param {Entry} entry @returns {Violation[]} */
function entryViolations(entry) {
  if (!KINDS.includes(entry.kind)) return [violation('unknown kind', entry.kind, entry.old)];
  /** @type {Violation[]} */
  const found = [];
  if (!STATES.includes(entry.state)) found.push(violation('unknown state', entry.kind, entry.old));
  if (entry.old === entry.new) found.push(violation('old equals new', entry.kind, entry.old));
  if (entry.kind === 'identifier' && (entry.scope ?? '') === '')
    found.push(violation('identifier without scope', entry.kind, entry.old));
  return found;
}

/** Follows old → new within one namespace; a chain that returns to its start is a cycle. @param {Entry[]} entries */
function cycleViolations(entries) {
  /** @type {Map<string, string>} */
  const next = new Map();
  for (const entry of entries)
    if (entry.old !== entry.new) next.set(`${namespace(entry)}\u0000${entry.old}`, entry.new);
  /** @type {Violation[]} */
  const found = [];
  for (const entry of entries) {
    if (entry.old === entry.new) continue;
    const prefix = `${namespace(entry)}\u0000`;
    let current = entry.new;
    for (let step = 0; step < entries.length; step += 1) {
      if (current === entry.old) {
        found.push(violation('cycle', entry.kind, entry.old));
        break;
      }
      const following = next.get(prefix + current);
      if (following === undefined) break;
      current = following;
    }
  }
  return found;
}

/**
 * Strict channel `rename-map`: every entry has a known kind and state, `old` differs from `new`, an identifier has a
 * scope, no `old` appears twice in one namespace, and no chain of renames is a cycle. Outside the template: `[]`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function renameMapViolations(root) {
  if (!inTemplate(root)) return [];
  const map = readRenameMap(root);
  if ('error' in map) return [fileViolation(map.error)];
  /** @type {Violation[]} */
  const found = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const entry of map.entries) {
    found.push(...entryViolations(entry));
    const key = `${namespace(entry)}\u0000${entry.old}`;
    if (seen.has(key)) found.push(violation('duplicate old', entry.kind, entry.old));
    seen.add(key);
  }
  return [...found, ...cycleViolations(map.entries)];
}

/**
 * The alias lines for docs/normen-vervallen.md (R-DOC-07): one `- R-<OLD>-<n> → R-<NEW>-<n>` line per id whose prefix
 * is a `rid-prefix` entry of the map, in input order. The prefixes come only from the map. A missing or malformed map
 * throws (the caller is a tool, not a gate); with two entries for one prefix the first wins (the strict channel reports
 * the duplicate).
 * @param {readonly string[]} ids
 * @param {string} root
 * @returns {string[]}
 */
export function aliasLines(ids, root) {
  const map = readRenameMap(root);
  if ('error' in map) throw new Error(`rename map: ${RENAME_MAP} ${map.error}`);
  /** @type {Map<string, string>} */
  const prefixes = new Map();
  for (const entry of map.entries)
    if (entry.kind === 'rid-prefix' && !prefixes.has(entry.old)) prefixes.set(entry.old, entry.new);
  return ids.flatMap((id) => {
    const match = /^R-([A-Z]+)-(\d+)$/.exec(id);
    const renamed = match === null ? undefined : prefixes.get(match[1] ?? '');
    return match === null || renamed === undefined ? [] : [`- ${id} → R-${renamed}-${match[2] ?? ''}`];
  });
}

/**
 * The `rid-prefix` entries in state `both` or `new-only`: the prefixes whose English name is in use (spec
 * english-conversion-expand, deel K). A missing or malformed map gives none; the strict channel `rename-map` reports it.
 * @param {string} root
 * @returns {Entry[] | undefined} undefined when the map cannot be read
 */
export function activeRidPrefixes(root) {
  const map = readRenameMap(root);
  if ('error' in map) return undefined;
  return map.entries.filter((entry) => entry.kind === 'rid-prefix' && entry.state !== 'planned');
}

/**
 * Every `rid-prefix` entry, in every state (spec english-conversion-expand, D26, AC-42). A missing or malformed map
 * gives none; in the template the strict channel `rename-map` reports it.
 * @param {string} root
 * @returns {Entry[]}
 */
export function ridPrefixEntries(root) {
  const map = readRenameMap(root);
  return 'error' in map ? [] : map.entries.filter((entry) => entry.kind === 'rid-prefix');
}

const RID = /^R-([A-Z]+)-(.+)$/;

/**
 * The id under the other name of its prefix (`R-WERK-07` ↔ `R-WORK-07`), or undefined when no entry names its prefix.
 * @param {string} id @param {readonly Entry[]} entries
 * @returns {string | undefined}
 */
export function otherRid(id, entries) {
  const match = RID.exec(id);
  if (match === null) return undefined;
  const [, prefix = '', rest = ''] = match;
  const entry = entries.find((item) => item.old === prefix || item.new === prefix);
  return entry === undefined ? undefined : `R-${entry.old === prefix ? entry.new : entry.old}-${rest}`;
}

/**
 * The id with its prefix in the Dutch form of its entry; an id of an unmapped prefix comes back unchanged.
 * @param {string} id @param {readonly Entry[]} entries
 * @returns {string}
 */
export function dutchRid(id, entries) {
  const match = RID.exec(id);
  const entry = match === null ? undefined : entries.find((item) => item.new === match[1]);
  return entry === undefined ? id : `R-${entry.old}-${match?.[2] ?? ''}`;
}

if (import.meta.main) {
  console.error('✗ rename-map runs only through the ratchet (strict channel): use `pnpm ratchet`.');
  process.exitCode = 1;
}
