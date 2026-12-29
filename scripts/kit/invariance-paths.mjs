// The kind `paths` of `check:invariance` (spec english-conversion-names, rule 6): whether the text of a file differs from
// its old text only by names that entries of the rename map give, each in the place of its kind. It finds those places in
// the old text, decides which of them the new text replaced, makes exactly those and compares, through Prettier where the
// repository formats the file. rename-paths.mjs has its own matching code and is judged by this module.
import path from 'node:path';
import { applyEdits, formatted } from './invariance-rename.mjs';

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ to: Set<string>, entries: Set<Entry> }} Target */
/** @typedef {{ full: Map<string, Target>, tail: Map<string, Target>, script: Map<string, Target>, token: Map<string, Target>, identifier: Map<string, Entry[]> }} Index */
/** @typedef {{ kind: string, start: number, end: number, found: string, text: string, entries: readonly Entry[] }} Site */
/** @typedef {{ from: string, to: string, oldFiles: ReadonlySet<string>, oldTails: ReadonlySet<string>, keptTails: ReadonlySet<string>, newFiles: ReadonlySet<string>, forward: Index, backward: Index }} Place `oldTails`: every partial path of an old file; `keptTails`: those and the bare names of the files without an entry */

const RECORDS = /^(?:docs\/(?:template\/)?adr|docs\/plans)\//;
const DATA = /\.(?:json|ya?ml)$/;
const RUN = /[\w$@./-]+/g;

/** @param {Map<string, Target>} map @param {string} key @param {{ to: string, entry: Entry }} name */
function add(map, key, { to, entry }) {
  const target = map.get(key) ?? { to: new Set(), entries: new Set() };
  target.to.add(to);
  target.entries.add(entry);
  map.set(key, target);
}

/** The whole path of a `file` entry and each tail of it after a `/`. @param {Index} index @param {Entry} entry */
function addFile(index, entry) {
  add(index.full, entry.old, { to: entry.new, entry });
  const [old, next] = [entry.old.split('/'), entry.new.split('/')];
  if (old.length !== next.length) return;
  for (let at = 1; at < old.length; at += 1)
    add(index.tail, old.slice(at).join('/'), { to: next.slice(at).join('/'), entry });
}

/**
 * The names of the entries to look for. `backward` swaps old and new, to find the new names a text already holds.
 * @param {readonly Entry[]} entries @param {boolean} backward @returns {Index}
 */
function indexOf(entries, backward) {
  /** @type {Index} */
  const index = { full: new Map(), tail: new Map(), script: new Map(), token: new Map(), identifier: new Map() };
  for (const item of entries) {
    const entry = backward ? { ...item, old: item.new, new: item.old } : item;
    if (entry.kind === 'file') addFile(index, entry);
    else if (entry.kind === 'pnpm-script') add(index.script, entry.old, { to: entry.new, entry });
    else if (entry.kind === 'token') add(index.token, entry.old, { to: entry.new, entry });
    else if (entry.kind === 'identifier' && !backward)
      index.identifier.set(entry.old, [...(index.identifier.get(entry.old) ?? []), entry]);
  }
  return index;
}

/** The partial paths of a file, from its last directory on. @param {string} file */
function tailsOf(file) {
  const parts = file.split('/');
  return parts.slice(1, -1).map((_, i) => parts.slice(i + 1).join('/'));
}

/**
 * What a run over commits reads for every file: the entries and the files of both trees.
 * @param {readonly Entry[]} entries @param {ReadonlySet<string>} oldFiles @param {ReadonlySet<string>} newFiles
 */
export function pathsContext(entries, oldFiles, newFiles) {
  const oldTails = new Set([...oldFiles].flatMap(tailsOf));
  const renamed = new Set(entries.filter((entry) => entry.kind === 'file').map((entry) => entry.old));
  const kept = [...oldFiles].filter((file) => file.includes('/') && !renamed.has(file));
  const keptTails = new Set(kept.flatMap((file) => [...tailsOf(file), path.posix.basename(file)]));
  return {
    oldFiles,
    oldTails,
    keptTails,
    newFiles,
    forward: indexOf(entries, false),
    backward: indexOf(entries, true),
  };
}

/** @param {string} kind @param {{ start: number, found: string }} at @param {Target} target @returns {Site} */
function site(kind, { start, found }, target) {
  const [text = ''] = target.to;
  return { kind, start, end: start + found.length, found, text, entries: [...target.entries] };
}

/** Whether the text at `start` is the target of a Markdown link. @param {string} file @param {string} text @param {number} start */
function isLink(file, text, start) {
  if (!file.endsWith('.md')) return false;
  if (text.slice(start - 2, start) === '](') return true;
  return /^\[[^\]\n]+\]:[ \t]*$/.test(text.slice(text.lastIndexOf('\n', start - 1) + 1, start));
}

/**
 * A relative reference to the file `resolved`, as it reads from the new place of the file.
 * @param {Place} place @param {Index} index @param {{ start: number, found: string, resolved: string }} at
 */
function relativeSite(place, index, { start, found, resolved }) {
  const target = index.full.get(resolved);
  if (target === undefined) return null;
  const [next = ''] = target.to;
  // Forward, the new target has to exist after the change; backward only the name counts.
  if (index === place.forward && !place.newFiles.has(next)) return null;
  const relative = path.posix.relative(path.posix.dirname(place.to), next);
  const text = found.startsWith('./') && !relative.startsWith('.') ? `./${relative}` : relative;
  return { ...site('file', { start, found }, target), text };
}

/** Whether the file of an entry stays where it is, so its path keeps its name. @param {Place} place @param {Entry} entry */
const stays = ({ oldFiles, newFiles }, entry) => oldFiles.has(entry.old) && !newFiles.has(entry.new);

/**
 * The site of a known name, or null when it does not tell its new name. Backward the new name does not matter.
 * @param {Place} place @param {Index} index @param {{ start: number, found: string, target: Target }} at
 */
function namedSite(place, index, { start, found, target }) {
  if (index === place.forward && (target.to.size !== 1 || [...target.entries].some((entry) => stays(place, entry))))
    return null;
  return site('file', { start, found }, target);
}

/**
 * A whole path, or else the longest known tail of the run that has one new name.
 * @param {Place} place @param {Index} index @param {{ start: number, found: string }} run
 */
function pathSite(place, index, { start, found }) {
  const lead = found.length - found.replace(/^\/+/, '').length;
  for (let at = lead; at >= 0 && at < found.length; at = found.indexOf('/', at) + 1 || -1) {
    const name = found.slice(at);
    const whole = index.full.get(name);
    if (whole !== undefined) return namedSite(place, index, { start: start + at, found: name, target: whole });
    // A run that names another file of the repository is that file, also by a part of its path.
    if (at === lead && place.oldFiles.has(name)) return null;
    // Nor does a part of a path tell its new name when a file that keeps its name ends in it too.
    if (index === place.forward && place.keptTails.has(name)) return null;
    const tail = index.tail.get(name);
    if (tail !== undefined) return namedSite(place, index, { start: start + at, found: name, target: tail });
    if (at === lead && place.oldTails.has(name)) return null;
  }
  return null;
}

/** @param {Place} place @param {Index} index @param {string} text @returns {Site[]} */
function fileSites(place, index, text) {
  const linksOnly = RECORDS.test(place.from);
  return [...text.matchAll(RUN)].flatMap((match) => {
    const run = { start: match.index, found: match[0].replace(/\.+$/, '') };
    const link = isLink(place.from, text, run.start);
    if (link || /^\.\.?\//.test(run.found)) {
      const resolved = path.posix.join(path.posix.dirname(place.from), run.found);
      if (place.oldFiles.has(resolved) || index.full.has(resolved)) {
        const found = relativeSite(place, index, { ...run, resolved });
        return found === null || (linksOnly && !link) ? [] : [found];
      }
      if (link) return [];
    }
    if (linksOnly) return [];
    const found = pathSite(place, index, run);
    return found === null ? [] : [found];
  });
}

/** The keys of the `scripts` object of a package.json, with their offsets. @param {string} text */
function scriptKeys(text) {
  const block = /"scripts"\s*:\s*\{/.exec(text);
  if (block === null) return [];
  const parts = /"((?:[^"\\]|\\.)*)"(\s*:)?|[{}]/g;
  parts.lastIndex = block.index + block[0].length;
  const keys = [];
  let depth = 1;
  for (let part = parts.exec(text); part !== null && depth > 0; part = parts.exec(text))
    if (part[0] === '{') depth += 1;
    else if (part[0] === '}') depth -= 1;
    else if (depth === 1 && part[2] !== undefined) keys.push({ name: part[1] ?? '', start: part.index + 1 });
  return keys;
}

/** The places of a `pnpm` script name in a text. @param {string} file @param {string} text */
function scriptPlaces(file, text) {
  const places = [...text.matchAll(/\b(pnpm[ \t]+(?:run[ \t]+)?)([\w:.-]+)/g)].map((match) => ({
    name: (match[2] ?? '').replace(/[.:]+$/, ''),
    start: match.index + (match[1] ?? '').length,
  }));
  if (path.posix.basename(file) === 'package.json') places.push(...scriptKeys(text));
  // Keys and values of data are names of their own; a name with a `:` is one as a whole string or code span elsewhere.
  if (!DATA.test(file))
    for (const match of text.matchAll(/(["'`])([\w.-]+(?::[\w.-]+)+)\1/g))
      places.push({ name: match[2] ?? '', start: match.index + 1 });
  return places;
}

/** @param {Place} place @param {Index} index @param {string} text @returns {Site[]} */
function wordSites(place, index, text) {
  if (RECORDS.test(place.from)) return [];
  const scripts = scriptPlaces(place.from, text).flatMap(({ name, start }) => {
    const target = index.script.get(name);
    return target === undefined ? [] : [site('pnpm-script', { start, found: name }, target)];
  });
  const tokens = [...text.matchAll(/\w+/g)].flatMap((match) => {
    const target = index.token.get(match[0]);
    return target === undefined ? [] : [site('token', { start: match.index, found: match[0] }, target)];
  });
  return [...scripts, ...tokens];
}

/**
 * The code spans of a Markdown text outside its fenced blocks. A run of backticks closes at the next run of the same
 * length in the same paragraph; without one it is text.
 * @param {string} text
 */
function codeSpans(text) {
  const prose = text.replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[^\n]*$/gm, (block) => block.replace(/[^\n]/g, ' '));
  const marks = [...prose.matchAll(/`+|\n[ \t]*\n/g)];
  const spans = [];
  for (let at = 0; at < marks.length; at += 1) {
    const open = marks[at];
    if (open === undefined || !open[0].startsWith('`')) continue;
    const rest = marks.slice(at + 1);
    const next = rest.findIndex((mark) => mark[0] === open[0] || mark[0].startsWith('\n'));
    const close = rest[next];
    if (close === undefined || close[0] !== open[0]) continue;
    const start = open.index + open[0].length;
    spans.push({ start, text: prose.slice(start, close.index) });
    at += next + 1;
  }
  return spans;
}

/** @param {string} scope @param {string} file */
const inScope = (scope, file) => (scope.endsWith('/') ? file.startsWith(scope) : file === scope);

/** Old code names in code spans of a Markdown file under their scope. @param {Place} place @param {string} text */
function identifierSites(place, text) {
  const { identifier } = place.forward;
  if (!place.from.endsWith('.md') || identifier.size === 0) return [];
  // A name that is part of a longer one, a flag, a path or a file name is not the code name.
  const word = /(?<![\w$/-])[A-Za-z_$][\w$]*(?![\w$/-]|\.(?:[mc]?[jt]sx?|md|json)\b)/g;
  return codeSpans(text).flatMap((span) =>
    [...span.text.matchAll(word)].flatMap((match) => {
      const entry = identifier.get(match[0])?.find((item) => inScope(item.scope ?? '', place.from));
      if (entry === undefined) return [];
      const target = { to: new Set([entry.new]), entries: new Set([entry]) };
      return [site('identifier', { start: span.start + match.index, found: match[0] }, target)];
    }),
  );
}

/** The old name with the kind, as `held` keeps them. @param {string} kind @param {string} old */
const keyOf = (kind, old) => `${kind}\u0000${old}`;

/**
 * The entries whose new name the old text holds, in any spelling. A spelling that several entries share holds them all:
 * holding too much only sends a file to a `none` commit.
 * @param {Place} place @param {string} text
 */
function heldEntries(place, text) {
  const sites = [...fileSites(place, place.backward, text), ...wordSites(place, place.backward, text)];
  return new Set(
    sites.flatMap(({ kind, found, entries }) => {
      const parts = found.split('/').length;
      // In `backward` old and new are swapped. A tail that a move leaves as it is does not tell the new name.
      const tells = entries.filter(
        (entry) => kind !== 'file' || entry.new.split('/').slice(-parts).join('/') !== found,
      );
      return tells.map((entry) => keyOf(kind, entry.new));
    }),
  );
}

/**
 * The places of the old text where a replacement is permitted. An entry whose old and new name the text both holds
 * replaces nothing there (identifiers excepted).
 * @param {Place} place @param {string} text @returns {Site[]}
 */
export function permittedSites(place, text) {
  const held = heldEntries(place, text);
  const free = [...fileSites(place, place.forward, text), ...wordSites(place, place.forward, text)].filter(
    (item) => item.text !== item.found && !item.entries.some((entry) => held.has(keyOf(item.kind, entry.old))),
  );
  const sorted = [...free, ...identifierSites(place, text)].sort((a, b) => a.start - b.start || b.end - a.end);
  let end = 0;
  return sorted.filter((item) => {
    if (item.start < end) return false;
    end = item.end;
    return true;
  });
}

/** A text without what Prettier moves around. @param {string} text */
const squash = (text) => text.replace(/[\s,()]+/g, '');

/**
 * The sites the new text replaced, found by walking both texts side by side. It only proposes: the caller compares the
 * result exactly.
 * @param {string} before @param {string} after @param {readonly Site[]} sites
 */
function replacedSites(before, after, sites) {
  const target = squash(after);
  let at = 0;
  let end = 0;
  return sites.filter((item, i) => {
    at += squash(before.slice(end, item.start)).length;
    end = item.end;
    const next = squash(before.slice(item.end, sites[i + 1]?.start ?? before.length)).slice(0, 24);
    const replaced =
      target.startsWith(squash(item.text) + next, at) || !target.startsWith(squash(item.found) + next, at);
    at += squash(replaced ? item.text : item.found).length;
    return replaced;
  });
}

/** The first line on which two texts differ. @param {string} expected @param {string} after */
function firstDifference(expected, after) {
  const [want, got] = [expected.split('\n'), after.split('\n')];
  let at = 0;
  while (at < got.length && got[at] === want[at]) at += 1;
  const [line, now] = [want[at] ?? '', got[at] ?? ''];
  return [`line ${String(at + 1)}: not a permitted replacement: "${line.trim()}" -> "${now.trim()}"`];
}

/**
 * The relative references that a move to another directory leaves as they are, while they now name another file.
 * @param {Place} place @param {{ before: string, after: string }} texts
 */
function otherTargets({ from, to, oldFiles, newFiles, forward }, { before, after }) {
  const [old, next] = [path.posix.dirname(from), path.posix.dirname(to)];
  if (old === next) return [];
  const kept = new Set(before.match(RUN));
  return [...new Set(after.match(RUN))].flatMap((ref) => {
    const [was, is] = [path.posix.join(old, ref), path.posix.join(next, ref)];
    if (is === was || !kept.has(ref) || !oldFiles.has(was) || !newFiles.has(is) || forward.full.get(was)?.to.has(is))
      return [];
    return [`${ref} now names ${is}, not ${was}`];
  });
}

/**
 * What differs between the new text and the old one with permitted replacements made; empty when nothing does.
 * @param {Place} place @param {{ before: string, after: string }} texts
 * @returns {Promise<string[]>}
 */
export async function pathsDifferences(place, { before, after }) {
  const other = otherTargets(place, { before, after });
  if (other.length > 0 || before === after) return other;
  const sites = permittedSites(place, before);
  if (sites.length === 0) return firstDifference(before, after);
  const edits = (/** @type {readonly Site[]} */ list) => applyEdits(before, list);
  const all = edits(sites);
  if (all === after || (await formatted(place.to, all)) === after) return [];
  const some = replacedSites(before, after, sites);
  if (some.length === 0) return firstDifference(before, after);
  const replaced = edits(some);
  if (replaced === after) return [];
  const expected = await formatted(place.to, replaced);
  return expected === after ? [] : firstDifference(expected, after);
}
