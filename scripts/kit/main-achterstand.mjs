// Pre-push (lefthook.yml): warns when the branch is behind origin/main, so main comes in before CI tests the merge
// result. Never a block (always exit 0) and never asks for credentials; without origin/main no notice.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** @typedef {(args: readonly string[], opties?: { timeout?: number, env?: Record<string, string> }) => { code: number, output: string }} Git */

/**
 * @param {number} achter
 * @returns {string | null}
 */
export function achterstandMelding(achter) {
  if (!Number.isFinite(achter) || achter <= 0) return null;
  return `pre-push: ${String(achter)} ${achter === 1 ? 'commit' : 'commits'} achter op origin/main; haal ze binnen met \`git merge origin/main\` (nooit rebase; in de cloud met \`--no-commit\` en dan \`git commit -F\`, zie docs/operations/recepten.md) en draai de checks opnieuw`;
}

/**
 * Fetches origin/main (hard timeout, no prompt) and counts what the branch misses; a failed fetch falls back on the last one.
 * @param {Git} run
 * @returns {string | null}
 */
export function achterstand(run) {
  run(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {
    timeout: 10_000,
    env: { GIT_TERMINAL_PROMPT: '0' },
  });
  const telling = run(['rev-list', '--count', 'HEAD..refs/remotes/origin/main']);
  return telling.code === 0 ? achterstandMelding(Number(telling.output.trim())) : null;
}

/** @type {Git} */
function git(args, opties = {}) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, ...opties.env },
    timeout: opties.timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { code: result.status ?? 1, output: result.stdout ?? '' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const melding = achterstand(git);
    if (melding !== null) console.warn(`⚠ ${melding}`);
  } catch {
    // Only a warning: an error here never hinders the push.
  }
}
