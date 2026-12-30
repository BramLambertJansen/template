// Checked reading from git (ADR 0045): git does not check the hash of an object on a plain read, and `.git/objects` is
// writable for the sandbox. Whoever reads a file from the trusted base therefore hashes the commit, every tree on the path
// and the blob itself. Same method as .claude/hooks/loader.mjs (the stub must stay self-contained and cannot import this
// module).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const GIT_ENV = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };

/** @param {string} kind @param {Uint8Array} data @param {number} length */
function objectOid(kind, data, length) {
  return createHash(length === 64 ? 'sha256' : 'sha1').update(`${kind} ${String(data.length)}\0`).update(data).digest('hex');
}

/** The raw content of an object, only if it matches its oid. @param {string} root @param {string} kind @param {string} oid */
function checked(root, kind, oid) {
  const data = execFileSync('git', ['cat-file', kind, oid], { cwd: root, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
  if (objectOid(kind, data, oid.length) !== oid) throw new Error(`object ${oid} does not match its hash`);
  return data;
}

/** The entry `name` in a checked tree. @param {string} root @param {string} oid @param {string} name */
function entry(root, oid, name) {
  const data = checked(root, 'tree', oid);
  const width = oid.length / 2;
  for (let i = 0; i < data.length; ) {
    const space = data.indexOf(0x20, i);
    const nul = data.indexOf(0, space);
    if (space < 0 || nul < 0) return null;
    if (data.subarray(space + 1, nul).toString() === name)
      return { mode: data.subarray(i, space).toString(), oid: data.subarray(nul + 1, nul + 1 + width).toString('hex') };
    i = nul + 1 + width;
  }
  return null;
}

/**
 * The content of `path` in commit `sha`, only if commit, trees and blob match their oid; otherwise, or if the path is not a
 * regular file, null.
 * @param {string} root @param {string} sha @param {string} path
 */
export function trustedText(root, sha, path) {
  if (!OID.test(sha)) return null;
  try {
    let oid = /^tree ([0-9a-f]+)\n/.exec(checked(root, 'commit', sha).toString())?.[1];
    const parts = path.split('/');
    for (const [index, name] of parts.entries()) {
      const found = oid === undefined ? null : entry(root, oid, name);
      const last = index === parts.length - 1;
      if (found === null || (!last && found.mode !== '40000')) return null;
      if (last && found.mode !== '100644' && found.mode !== '100755') return null;
      oid = found.oid;
    }
    return oid === undefined ? null : checked(root, 'blob', oid).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Like `trustedText`, but with absence (spec app-padtabel): `{ afwezig: true }` only if a verified tree on the path
 * does not hold the name, the text for a verified regular blob; throws on a hash error, another mode (symlink, submodule,
 * tree) or an unreadable commit or tree. That way a forged object cannot fake absence.
 * @param {string} root @param {string} sha @param {string} path @returns {string | { absent: true }}
 */
export function trustedTextOptional(root, sha, path) {
  if (!OID.test(sha)) throw new Error(`${sha} is not a commit oid`);
  let oid = /^tree ([0-9a-f]+)\n/.exec(checked(root, 'commit', sha).toString())?.[1];
  if (oid === undefined) throw new Error(`commit ${sha} without a tree`);
  const parts = path.split('/');
  for (const [index, name] of parts.entries()) {
    const found = entry(root, oid, name);
    const last = index === parts.length - 1;
    if (found === null) {
      if (completeRead(root, oid)) return { absent: true };
      throw new Error(`tree ${oid} is unreadable`);
    }
    if (!last && found.mode !== '40000') throw new Error(`${path}: ${name} is not a directory`);
    if (last && found.mode !== '100644' && found.mode !== '100755')
      throw new Error(`${path} is not a regular file (mode ${found.mode})`);
    oid = found.oid;
  }
  return checked(root, 'blob', oid).toString('utf8');
}

/** Whether a checked tree can be parsed to the end (a truncated entry is no absence). @param {string} root @param {string} oid */
function completeRead(root, oid) {
  const data = checked(root, 'tree', oid);
  const width = oid.length / 2;
  let i = 0;
  while (i < data.length) {
    const space = data.indexOf(0x20, i);
    const nul = data.indexOf(0, space);
    if (space < 0 || nul < 0 || nul + 1 + width > data.length) return false;
    i = nul + 1 + width;
  }
  return true;
}

/** Whether `sha` is a commit that matches its oid. @param {string} root @param {string} sha */
export function trustedCommit(root, sha) {
  try {
    return OID.test(sha) && checked(root, 'commit', sha).length > 0;
  } catch {
    return false;
  }
}

/** The two environment names of the anchor (spec english-conversion-names, rule 5 point 3). */
export const ANCHOR_NAMES = ['RAILS_ANKER', 'RAILS_ANCHOR'];
// No object id, so every reader takes it as a set but unusable anchor, never as "no anchor".
export const CONFLICTING_ANCHOR = 'RAILS_ANKER and RAILS_ANCHOR differ';

/**
 * The anchor SHA the stub loader passes on (ADR 0045 point 3), or null outside a hook (tests, scripts). Either name
 * counts; two different values are an invalid anchor.
 * @param {Record<string, string | undefined>} [env]
 */
export function anchor(env = process.env) {
  const values = new Set(ANCHOR_NAMES.map((name) => env[name] ?? '').filter((value) => value !== ''));
  if (values.size > 1) return CONFLICTING_ANCHOR;
  return [...values][0] ?? null;
}
