// The anchor check of the kit scripts (spec github-route, ADR 0120): may the scripts and host files of `root`, the
// session root or one of its worktrees, run outside the sandbox? Nothing a worktree can write is believed: every commit
// from the anchor to the merge-base and every tree read is hashed here (one `git cat-file --batch`), and the files on
// disk are walked and hashed here too, so the index, replace refs, grafts and the commit-graph have no say.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { OID } from './objecten.mjs';

const GIT_ENV = {
  ...process.env,
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_GRAFT_FILE: '/dev/null',
  GIT_NO_LAZY_FETCH: '1',
  GIT_TERMINAL_PROMPT: '0',
};
const GIT_CONFIG = ['-c', 'core.fsmonitor=false', '-c', 'core.commitGraph=false', '-c', 'core.hooksPath=/dev/null'];
const REGULAR = new Set(['100644', '100755']);

/**
 * `trusted`: every file under `files` is on disk, in `HEAD` and in the merge-base with the anchor the same. `file`: the
 * first path the committed branch changes while the disk equals `HEAD` (the branch fallback). Neither: refused.
 * @typedef {{ trusted: boolean, file?: string }} Verdict
 * @typedef {{ root: string, sessionRoot: string, anchor: string, files: readonly string[], parentFiles: readonly string[] }}
 *   Input `files`: paths or `*` patterns, a directory covers everything below it. `parentFiles`: the files that the
 *   directories between a worktree and the session root around it may only hold as the merge-base has them.
 * @typedef {(run: readonly string[], input?: string) => Buffer} Git
 * @typedef {Map<string, { type: string, data: Buffer }>} Objects only objects that match their hash
 * @typedef {{ mode: string, oid: string }} Entry
 */

/** Every error means refused. @param {Input} input @returns {Verdict} */
export function checkAnchor(input) {
  try {
    return inspect(input);
  } catch {
    return { trusted: false };
  }
}

/** @param {Input} input @returns {Verdict} */
function inspect({ root, sessionRoot, anchor, files, parentFiles }) {
  const refused = { trusted: false };
  if (realpathSync(root) !== path.resolve(root)) return refused;
  const session = realpathSync(sessionRoot);
  const gitDir = adminDir(path.resolve(root), session);
  if (gitDir === null) return refused;
  const git = gitAt(gitDir, root);
  const head = git(['rev-parse', '--verify', 'HEAD']).toString().trim();
  const base = git(['merge-base', anchor, head]).toString().trim();
  if (![anchor, head, base].every((oid) => OID.test(oid))) return refused;
  const above = dirsAbove(path.resolve(root), session);
  const parents = above.flatMap((dir) => parentFiles.map((file) => (dir === '' ? file : `${dir}/${file}`)));
  const chain = [...git(['rev-list', `${base}..${anchor}`]).toString().split('\n').filter(Boolean), base, anchor];
  const patterns = [...files, ...parents].map(toPattern);
  const objects = readObjects(git, [...chain, head, ...[base, head].flatMap((sha) => treeNames(git, sha, patterns))]);
  if (!reaches(objects, anchor, base)) return refused;
  const baseFiles = treeFiles(objects, base, files.map(toPattern));
  const headFiles = treeFiles(objects, head, files.map(toPattern));
  const disk = diskFiles(root, files.map(toPattern), base.length);
  const parentTree = treeFiles(objects, base, parents.map(toPattern));
  if (!parentsMatch(session, { above, parentFiles, tree: parentTree, length: base.length })) return refused;
  if (!emptyOutside(path.resolve(root), session, { patterns: parentFiles.map(toPattern), length: base.length })) return refused;
  const [file] = changedPaths(baseFiles, headFiles);
  if (file === undefined) return { trusted: sameFiles(disk, baseFiles) };
  return sameFiles(disk, headFiles) ? { trusted: false, file } : refused;
}

/** @param {string} gitDir @param {string} root @returns {Git} */
function gitAt(gitDir, root) {
  return (run, input) =>
    execFileSync('git', [`--git-dir=${gitDir}`, `--work-tree=${root}`, ...GIT_CONFIG, ...run], {
      cwd: root,
      env: GIT_ENV,
      stdio: ['pipe', 'pipe', 'ignore'],
      maxBuffer: 256 * 1024 * 1024,
      ...(input === undefined ? {} : { input }),
    });
}

/** The path a `.git` file names. @param {string} file */
function gitFileTarget(file) {
  const target = /^gitdir: (.+?)\r?\n?$/.exec(readFileSync(file, 'utf8'))?.[1];
  if (target === undefined) throw new Error(`${file} names no gitdir`);
  return path.resolve(path.dirname(file), target);
}

/** @param {string} sessionRoot */
function commonDir(sessionRoot) {
  const dot = path.join(sessionRoot, '.git');
  if (lstatSync(dot).isDirectory()) return realpathSync(dot);
  const admin = gitFileTarget(dot);
  return realpathSync(path.resolve(admin, readFileSync(path.join(admin, 'commondir'), 'utf8').trim()));
}

/** The `.git` file that the admin directory of a linked worktree names, or null. @param {string} admin */
function namedByAdmin(admin) {
  try {
    return path.resolve(admin, readFileSync(path.join(admin, 'gitdir'), 'utf8').trim());
  } catch {
    return null;
  }
}

/**
 * The gitdir of `root` when it is a worktree of the repository of the session root: its own `.git` directory (main
 * worktree), or the one admin directory that names `<root>/.git` and that this file names back. Otherwise null.
 * @param {string} root @param {string} sessionRoot
 */
function adminDir(root, sessionRoot) {
  const common = commonDir(sessionRoot);
  const dot = path.join(root, '.git');
  const state = lstatSync(dot);
  if (state.isDirectory()) return realpathSync(dot) === common ? dot : null;
  if (!state.isFile()) return null;
  const worktrees = path.join(common, 'worktrees');
  const named = readdirSync(worktrees)
    .map((name) => path.join(worktrees, name))
    .filter((admin) => namedByAdmin(admin) === dot);
  const [admin] = named;
  return named.length === 1 && admin !== undefined && realpathSync(gitFileTarget(dot)) === admin ? admin : null;
}

/** The directories from the session root down to the parent of a root inside it, relative to the session root. */
function dirsAbove(/** @type {string} */ root, /** @type {string} */ sessionRoot) {
  const rel = path.relative(sessionRoot, root);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return [];
  return rel.split(path.sep).map((_, index, parts) => parts.slice(0, index).join('/'));
}

/**
 * No `parentFiles` path in a directory above a worktree outside the session root, up to the first directory that is also
 * above the session root (from there on both read the same files).
 * @param {string} root @param {string} sessionRoot @param {{ patterns: RegExp[][], length: number }} expected
 */
function emptyOutside(root, sessionRoot, { patterns, length }) {
  for (let dir = path.dirname(root); !`${sessionRoot}/`.startsWith(dir === '/' ? dir : `${dir}/`); dir = path.dirname(dir)) {
    if (`${dir}/`.startsWith(`${sessionRoot}/`)) return true;
    if (diskFiles(dir, patterns, length).size > 0) return false;
  }
  return true;
}

/** @param {string} file @returns {RegExp[]} one expression per path segment */
function toPattern(file) {
  return file.split('/').map((part) => new RegExp(`^${part.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`));
}

/** The path is a pattern or below one. @param {RegExp[][]} patterns @param {string} rel */
function covered(patterns, rel) {
  const parts = rel.split('/');
  return patterns.some((pattern) => parts.length >= pattern.length && pattern.every((one, i) => one.test(parts[i] ?? '')));
}

/** A directory that can hold a covered path. @param {RegExp[][]} patterns @param {string} rel */
function leadsTo(patterns, rel) {
  const parts = rel.split('/');
  return patterns.some((pattern) => parts.every((part, i) => pattern[i]?.test(part) ?? true));
}

/** The object names to read for one commit: its root tree and the directories that matter (names, not yet believed). */
function treeNames(/** @type {Git} */ git, /** @type {string} */ sha, /** @type {RegExp[][]} */ patterns) {
  const rows = git(['ls-tree', '-r', '-d', '-z', '--full-tree', sha]).toString().split('\0');
  const below = rows.flatMap((row) => {
    const match = /^040000 tree ([0-9a-f]+)\t(.*)$/s.exec(row);
    return match && leadsTo(patterns, match[2] ?? '') ? [match[1] ?? ''] : [];
  });
  return [`${sha}^{tree}`, ...below];
}

/** @param {string} type @param {Buffer} data @param {number} length */
function objectHash(type, data, length) {
  return createHash(length === 64 ? 'sha256' : 'sha1').update(`${type} ${String(data.length)}\0`).update(data).digest('hex');
}

/** One `git cat-file --batch`; an object that does not match its name is left out. @returns {Objects} */
function readObjects(/** @type {Git} */ git, /** @type {string[]} */ names) {
  const out = git(['cat-file', '--batch'], `${[...new Set(names)].join('\n')}\n`);
  /** @type {Objects} */
  const objects = new Map();
  for (let start = 0; start < out.length; ) {
    const end = out.indexOf(10, start);
    const [oid = '', type = '', size] = out.toString('utf8', start, end).split(' ');
    if (size === undefined) throw new Error(`object ${oid} is missing`);
    const data = out.subarray(end + 1, end + 1 + Number(size));
    if (objectHash(type, data, oid.length) === oid) objects.set(oid, { type, data });
    start = end + 2 + Number(size);
  }
  return objects;
}

/** @param {Objects} objects @param {string} type @param {string} oid */
function verified(objects, type, oid) {
  const found = objects.get(oid);
  if (found?.type !== type) throw new Error(`${type} ${oid} is not verified`);
  return found.data;
}

/** The header of a commit: tree and parents, without the message. */
function header(/** @type {Objects} */ objects, /** @type {string} */ sha) {
  return verified(objects, 'commit', sha).toString().split('\n\n')[0] ?? '';
}

/** Is `base` an ancestor of `anchor` along commits that match their hash? @param {Objects} objects */
function reaches(objects, /** @type {string} */ anchor, /** @type {string} */ base) {
  const todo = [anchor];
  const seen = new Set(todo);
  for (let sha = todo.pop(); sha !== undefined; sha = todo.pop()) {
    if (!objects.has(sha)) continue;
    if (sha === base) return true;
    for (const [, parent = ''] of header(objects, sha).matchAll(/^parent ([0-9a-f]+)$/gm)) {
      if (!seen.has(parent)) todo.push(parent);
      seen.add(parent);
    }
  }
  return false;
}

/** @param {Buffer} data @param {number} width bytes of an oid @returns {[string, Entry][]} */
function treeEntries(data, width) {
  /** @type {[string, Entry][]} */
  const entries = [];
  for (let i = 0; i < data.length; ) {
    const space = data.indexOf(0x20, i);
    const nul = data.indexOf(0, space);
    if (space < 0 || nul < 0) throw new Error('truncated tree');
    const oid = data.subarray(nul + 1, nul + 1 + width).toString('hex');
    entries.push([data.toString('utf8', space + 1, nul), { mode: data.toString('utf8', i, space), oid }]);
    i = nul + 1 + width;
  }
  return entries;
}

/** The covered files of a commit. @returns {Map<string, Entry>} */
function treeFiles(/** @type {Objects} */ objects, /** @type {string} */ sha, /** @type {RegExp[][]} */ patterns) {
  /** @type {Map<string, Entry>} */
  const found = new Map();
  const walk = (/** @type {string} */ tree, /** @type {string} */ prefix) => {
    for (const [name, entry] of treeEntries(verified(objects, 'tree', tree), sha.length / 2)) {
      const rel = `${prefix}${name}`;
      if (entry.mode === '40000') {
        if (leadsTo(patterns, rel)) walk(entry.oid, `${rel}/`);
      } else if (covered(patterns, rel)) found.set(rel, entry);
    }
  };
  walk(/^tree ([0-9a-f]+)$/m.exec(header(objects, sha))?.[1] ?? '', '');
  return found;
}

/**
 * The covered files on disk with the hash of their content; a link or another kind of file, also as a directory on the
 * way, gets a value no tree entry has.
 * @param {string} root @param {RegExp[][]} patterns @param {number} length of an oid
 * @returns {Map<string, string>}
 */
function diskFiles(root, patterns, length) {
  /** @type {Map<string, string>} */
  const found = new Map();
  const walk = (/** @type {string} */ prefix) => {
    for (const entry of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
      const rel = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (leadsTo(patterns, rel)) walk(`${rel}/`);
      } else if (covered(patterns, rel)) {
        found.set(rel, entry.isFile() ? objectHash('blob', readFileSync(path.join(root, rel)), length) : 'no file');
      } else if (entry.isSymbolicLink() && leadsTo(patterns, rel)) found.set(rel, 'no file');
    }
  };
  walk('');
  return found;
}

/** Disk equals tree: the same paths, only regular files, the same content. */
function sameFiles(/** @type {Map<string, string>} */ disk, /** @type {Map<string, Entry>} */ tree) {
  return disk.size === tree.size && [...tree].every(([file, { mode, oid }]) => REGULAR.has(mode) && disk.get(file) === oid);
}

/** The paths that differ between two commits, sorted. */
function changedPaths(/** @type {Map<string, Entry>} */ before, /** @type {Map<string, Entry>} */ after) {
  const all = new Set([...before.keys(), ...after.keys()]);
  return [...all]
    .filter((file) => {
      const [one, other] = [before.get(file), after.get(file)];
      return one?.oid !== other?.oid || one?.mode !== other?.mode;
    })
    .sort();
}

/**
 * Every `parentFiles` path on disk in a directory above the worktree is in the merge-base with that content.
 * @param {string} sessionRoot
 * @param {{ above: string[], parentFiles: readonly string[], tree: Map<string, Entry>, length: number }} expected
 */
function parentsMatch(sessionRoot, { above, parentFiles, tree, length }) {
  const patterns = parentFiles.map(toPattern);
  return above.every((dir) =>
    [...diskFiles(path.join(sessionRoot, dir), patterns, length)].every(([file, oid]) => {
      const entry = tree.get(dir === '' ? file : `${dir}/${file}`);
      return entry !== undefined && REGULAR.has(entry.mode) && entry.oid === oid;
    }),
  );
}
