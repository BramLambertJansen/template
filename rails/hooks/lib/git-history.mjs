// Completes the git history of a shallow cloud clone (spec cloud-toolchain-zelfherstel/AC-14, ADR 0112), run by
// `werkstraat toolchain-herstel` after the toolchain part. The clone is made after the cached setup of the environment, so
// the same fetch in scripts/cloud-setup.sh does not reach it. Only `node:` modules (AC-4).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

/** The most the fetch may take. */
export const HISTORY_LIMIT_MS = 45_000;
/** The whole hook process, within the 600 s of the SessionStart entry; the rest is for the loader. */
export const BUDGET_MS = 575_000;
const MIN_MS = 1_000;
const INCOMPLETE =
  '! git history incomplete: git fetch --unshallow failed; run: git fetch --unshallow origin main\n';
// As in toolchain-herstel.mjs, plus the hooks: no fsmonitor, external diff or hook of the clone's configuration runs.
const FETCH = [
  ...['-c', 'core.fsmonitor=', '-c', 'diff.external=', '-c', 'core.hooksPath=/dev/null'],
  ...['fetch', '--quiet', '--unshallow', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
];

/**
 * @typedef {{ root: string, env: Record<string, string | undefined>, limitMs?: number, elapsedMs?: number }} HistoryDeps
 *   `elapsedMs`: the time since the start of the hook process.
 */

/** The trimmed text of a file, or the error code of reading it. @param {string} file @returns {{ text: string } | { code: unknown }} */
function readText(file) {
  try {
    return { text: readFileSync(file, 'utf8').trim() };
  } catch (error) {
    return { code: error instanceof Error && 'code' in error ? error.code : error };
  }
}

/**
 * The file git keeps in the common directory while the clone is shallow; read without a process. `.git` is read at once,
 * without a check before it: a directory gives EISDIR. Null outside a repository.
 * @param {string} root
 */
function shallowFile(root) {
  const dotGit = path.join(root, '.git');
  const link = readText(dotGit);
  if ('code' in link) {
    if (link.code === 'ENOENT') return null;
    if (link.code === 'EISDIR') return path.join(dotGit, 'shallow');
    throw new Error(`${dotGit}: ${String(link.code)}`);
  }
  const gitDir = path.resolve(root, link.text.replace(/^gitdir: /, ''));
  const common = readText(path.join(gitDir, 'commondir'));
  if ('text' in common) return path.resolve(gitDir, common.text, 'shallow');
  if (common.code !== 'ENOENT') throw new Error(`${gitDir}: ${String(common.code)}`);
  return path.join(gitDir, 'shallow');
}

/** @param {unknown} payload */
const isStartup = (payload) =>
  typeof payload === 'object' && payload !== null && 'source' in payload && payload.source === 'startup';

/** @param {HistoryDeps} deps */
function fetchHistory({ root, env, limitMs = HISTORY_LIMIT_MS, elapsedMs = performance.now() }) {
  const shallow = shallowFile(root);
  if (shallow === null || !existsSync(shallow)) return '';
  const timeout = Math.floor(Math.min(limitMs, BUDGET_MS - elapsedMs));
  if (BUDGET_MS - elapsedMs < MIN_MS) return INCOMPLETE;
  // SIGTERM, the default: git then removes its lock files.
  const result = spawnSync('git', FETCH, {
    cwd: root,
    env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    stdio: 'ignore',
    timeout,
  });
  return result.status !== 0 && existsSync(shallow) ? INCOMPLETE : '';
}

/**
 * '' when there is nothing to report, else the one line with its newline. Never throws.
 * @param {unknown} payload @param {HistoryDeps} deps
 * @returns {string}
 */
export function completeHistory(payload, deps) {
  if (deps.env['CLAUDE_CODE_REMOTE'] !== 'true' || !isStartup(payload)) return '';
  try {
    return fetchHistory(deps);
  } catch {
    return INCOMPLETE;
  }
}
