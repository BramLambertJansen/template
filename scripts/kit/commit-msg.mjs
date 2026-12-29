// Commit-msg (lefthook.yml): the header of a commit message follows conventional commits (AGENTS.md, Repo and
// boundaries), e.g. `fix(hooks): …`. Merge, revert and fixup/squash/amend commits of git itself are allowed. Exit 1 with
// the reason on an error.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CONVENTIONAL = /^(feat|fix|docs|chore|test|refactor|perf|build|ci|style|revert)(\([a-z0-9][a-z0-9./-]*\))?!?: \S/;
const FROM_GIT = /^(Merge |Revert "|(fixup|squash|amend)! )/;

/**
 * @param {string} notice
 * @returns {string | null} the error, or null when the header is right
 */
export function commitError(notice) {
  const heading = notice.split('\n').find((line) => line.trim() !== '' && !line.startsWith('#')) ?? '';
  if (FROM_GIT.test(heading) || CONVENTIONAL.test(heading)) return null;
  return `commit header "${heading}" does not follow conventional commits: <type>(<scope>)?: <subject>, with type feat, fix, docs, chore, test, refactor, perf, build, ci, style or revert and a scope in lower case, e.g. \`fix(hooks): start every new branch from origin/main\``;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2];
  let fault;
  try {
    fault =
      file === undefined ? 'usage: node scripts/kit/commit-msg.mjs <file>' : commitError(readFileSync(file, 'utf8'));
  } catch (error) {
    fault = `commit message unreadable: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (fault !== null) {
    console.error(`✗ commit-msg: ${fault}`);
    process.exitCode = 1;
  }
}
