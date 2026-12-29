// Names the sandbox hides (lesson #1786, before that #567): the read refusals of `.claude/settings.json` (`*secret*`,
// `.env` and `.env.*`) make a tracked file under such a name invisible in a session. `git status` then shows it as
// changed, and bringing in main and pushing fail. The sandbox reopens `.env.example` in every folder; this check exempts
// only the one in the root. It reads the names of all tracked files and fails on a path with such a segment, directory
// or file, in any case: stricter than the refusals on Linux, and safe on a file system that ignores case.
// Channel `strict` of `pnpm ratchet`: never in the baseline and no exception list.
import { execFileSync } from 'node:child_process';

/** @typedef {{ key: string, message: string }} Violation */

const HIDDEN = /secret|^\.env(\.|$)/i;

/**
 * Violations for all tracked names under `root`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function hiddenNameViolations(root) {
  return execFileSync('git', ['ls-files', '-z', '--deduplicate'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter((file) => file !== '.env.example' && file.split('/').some((segment) => HIDDEN.test(segment)))
    .map((file) => ({
      key: file,
      message: 'the sandbox hides this name, so bringing in main and pushing fail; choose another name (lesson #1786)',
    }));
}

// Run on its own this file would report nothing and exit with 0; only the ratchet calls the check (lesson #752).
if (import.meta.main) {
  console.error('✗ hidden-names runs only through the ratchet (channel strict): use `pnpm ratchet`.');
  process.exitCode = 1;
}
