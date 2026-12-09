// Only git data from the trusted base; hooks do no network work (ADR 0046).
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { anker, vertrouwdeCommit, vertrouwdeTekst, vertrouwdeTekstOptioneel } from './objecten.mjs';
import { canonicalPath, readRegistry } from './task-authority.mjs';

/** @param {string} root @param {string[]} args */
export function gitText(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/** @param {string} remote */
export function repositoryName(remote) {
  const ssh = /^git@github\.com:([\w-]+\/[\w.-]+?)(?:\.git)?$/.exec(remote)?.[1];
  if (ssh !== undefined) return ssh;
  try {
    const url = new URL(remote);
    const name = url.pathname.replace(/^\//, '').replace(/\.git$/, '');
    return url.hostname === 'github.com' && ['https:', 'ssh:'].includes(url.protocol) && /^[\w-]+\/[\w.-]+$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** @param {string} root @param {string} file */
export function safeRepositoryPath(root, file) {
  if (!canonicalPath(file)) return false;
  try {
    if (realpathSync(root) !== path.resolve(root)) return false;
    let current = root;
    for (const part of file.split('/')) {
      current = path.join(current, part);
      const state = pathState(current);
      if (state !== 'plain') return state === 'missing';
    }
    return true;
  } catch {
    return false;
  }
}

/** @param {string} file */
function pathState(file) {
  try {
    return lstatSync(file).isSymbolicLink() ? 'unsafe' : 'plain';
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unsafe';
  }
}

/** @param {string} root @param {string} file */
function workingText(root, file) {
  if (!safeRepositoryPath(root, file)) return null;
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    return null;
  }
}

/**
 * The trusted base: inside a hook the anchor of the stub loader (ADR 0045), read with checks; outside it `base` or
 * origin/main. An anchor that is set but invalid gives null (never a fallback to origin/main, which an agent can bend).
 * `readOptional` (spec app-padtabel) tells absent (`{ afwezig: true }`) from unreadable (throws): in a hook checked with
 * `vertrouwdeTekstOptioneel`, outside it by reading the trees on the path (`gitOptioneel`). Optional in the type: a base
 * object of an older caller or a test stub does not have it (the reader then decides itself, see rolhek-context.mjs
 * `configuratie`).
 * @param {string} root @param {string | undefined} base
 * @returns {{ sha: string, read: (file: string) => string | null, readOptional?: (file: string) => string | { afwezig: true } } | null}
 */
export function trustedBase(root, base) {
  const vast = base === undefined ? anker() : null;
  if (vast !== null)
    return vertrouwdeCommit(root, vast)
      ? {
          sha: vast,
          read: (file) => vertrouwdeTekst(root, vast, file),
          readOptional: (file) => vertrouwdeTekstOptioneel(root, vast, file),
        }
      : null;
  // The full name: a short `origin/main` can shadow a local branch `refs/heads/origin/main` (lesson #932).
  const sha = gitText(root, ['rev-parse', '--verify', `${base ?? 'refs/remotes/origin/main'}^{commit}`])?.trim() ?? '';
  if (!/^[0-9a-f]{40}$/.test(sha)) return null;
  return { sha, read: (file) => gitText(root, ['show', `${sha}:${file}`]), readOptional: (file) => gitOptioneel(root, sha, file) };
}

/** Git without a safety net: an error (missing or broken object) throws. @param {string} root @param {string[]} args */
function gitStrikt(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/**
 * The row `naam` in the tree `boom` (`git ls-tree -z`); null if the tree is readable and the name is not in it. An
 * unreadable tree throws.
 * @param {string} root @param {string} boom @param {string} naam @returns {{ mode: string, type: string, oid: string } | null}
 */
function boomRij(root, boom, naam) {
  for (const regel of gitStrikt(root, ['ls-tree', '-z', '--full-tree', boom]).split('\0')) {
    const match = /^(\d{6}) (\w+) ([0-9a-f]+)\t(.*)$/s.exec(regel);
    if (match?.[4] === naam) return { mode: match[1] ?? '', type: match[2] ?? '', oid: match[3] ?? '' };
  }
  return null;
}

/**
 * A file from commit `sha` outside a hook: `{ afwezig: true }` only if a readable tree on the path does not have the name;
 * every tree on the path is read (missing or broken throws), and the path must end in a regular blob (100644/100755) that
 * can be read. A symlink, gitlink, tree or non-tree on the way throws.
 * @param {string} root @param {string} sha @param {string} file @returns {string | { afwezig: true }}
 */
function gitOptioneel(root, sha, file) {
  const delen = file.split('/');
  let boom = gitStrikt(root, ['rev-parse', '--verify', `${sha}^{tree}`]).trim();
  for (const [index, naam] of delen.entries()) {
    const rij = boomRij(root, boom, naam);
    if (rij === null) return { afwezig: true };
    if (index < delen.length - 1) {
      if (rij.mode !== '040000') throw new Error(`${file} in ${sha}: ${naam} is not a directory (${rij.mode})`);
      boom = rij.oid;
      continue;
    }
    if (!['100644', '100755'].includes(rij.mode)) throw new Error(`${file} in ${sha} is not a regular file (${rij.mode})`);
    return gitStrikt(root, ['cat-file', 'blob', rij.oid]);
  }
  throw new Error(`${file} is not a path`);
}

/**
 * @param {{ root: string, base?: string, repository?: string, branch?: string }} config
 * @returns {import('./task-authority.mjs').Authority | null}
 */
export function readAuthority(config) {
  const basis = trustedBase(config.root, config.base);
  const repository = config.repository ?? repositoryName(gitText(config.root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  const branch = config.branch ?? gitText(config.root, ['branch', '--show-current'])?.trim() ?? null;
  if (basis === null || repository === null || branch === null) return null;
  const registryText = basis.read('.claude/decisions.json');
  // Before the first template update no decisions exist yet. That grants no extra authority.
  const registry = registryText === null ? { version: 1, requiredChecks: [], decisions: [] } : readRegistry(registryText);
  return {
    registry, repository, branch,
    trusted: (file) => canonicalPath(file) ? basis.read(file) : null,
    working: (file) => workingText(config.root, file),
    safe: (file) => safeRepositoryPath(config.root, file),
  };
}
