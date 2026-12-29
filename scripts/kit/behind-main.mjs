// Pre-push (lefthook.yml): warns when the branch is behind origin/main, so main comes in before CI tests the merge
// result. Never a block (always exit 0) and never asks for credentials; without origin/main no notice.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** @typedef {(args: readonly string[], options?: { timeout?: number, env?: Record<string, string> }) => { code: number, output: string }} Git */

/**
 * @param {number} behind
 * @returns {string | null}
 */
export function behindMessage(behind) {
  if (!Number.isFinite(behind) || behind <= 0) return null;
  return `pre-push: ${String(behind)} ${behind === 1 ? 'commit' : 'commits'} behind origin/main; bring them in with \`git merge origin/main\` (never rebase; in the cloud with \`--no-commit\` and then \`git commit -F\`, see docs/operations/recepten.md) and run the checks again`;
}

/**
 * Fetches origin/main (hard timeout, no prompt) and counts what the branch misses; a failed fetch falls back on the last one.
 * @param {Git} run
 * @returns {string | null}
 */
export function backlog(run) {
  run(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {
    timeout: 10_000,
    env: { GIT_TERMINAL_PROMPT: '0' },
  });
  const telling = run(['rev-list', '--count', 'HEAD..refs/remotes/origin/main']);
  return telling.code === 0 ? behindMessage(Number(telling.output.trim())) : null;
}

/** @type {Git} */
function git(args, options = {}) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
    timeout: options.timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { code: result.status ?? 1, output: result.stdout ?? '' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const message = backlog(git);
    if (message !== null) console.warn(`⚠ ${message}`);
  } catch {
    // Only a warning: an error here never hinders the push.
  }
}
