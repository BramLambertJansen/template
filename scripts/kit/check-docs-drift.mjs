// check:docs-drift (AGENTS.md "the doc goes along in the same PR", framework §8): when src/ changes against the fork
// point with origin/main without docs/ or CHANGELOG.md changing along, a warning follows. Never a block (exit 0): not
// every change touches behaviour, API or conventions; the reviewer judges that. An unreadable base is also only a
// warning.
//
// Only in the template (`maintenance` in .claude/gates.json, spec template-release AC-10): when a path outside docs/ and
// test/ that is no test file and not generated changes, without a changelog fragment in docs/template-changelog.d/, a
// second warning follows. That one never blocks either; a missing or invalid gates.json counts as an app.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { FRAGMENT_MAP, isTemplate } from './template-release.mjs';

const BASE = 'refs/remotes/origin/main';
const GENERATED = new Set(['src/web/routeTree.gen.ts', 'src/api/db/schema.ts', 'src/core/api/db/schema.ts']);
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * The existing warning: src/ changes without docs.
 * @param {readonly string[]} paths
 */
function srcWarning(paths) {
  const code = paths.filter((path) => path.startsWith('src/') && !TEST.test(path) && !GENERATED.has(path));
  const docs = paths.some((path) => path.startsWith('docs/') || path === 'CHANGELOG.md');
  if (code.length === 0 || docs) return null;
  return `src/ changes (${code.length} file${code.length === 1 ? '' : 's'}) without a change in docs/ or CHANGELOG.md; if this touches behaviour, API or conventions, update the doc in this PR`;
}

/**
 * In the template: a change outside docs/ and test/ without a changelog fragment.
 * @param {readonly string[]} paths
 */
function fragmentWarning(paths) {
  const noticeable = paths.some(
    (path) => !path.startsWith('docs/') && !path.startsWith('test/') && !TEST.test(path) && !GENERATED.has(path),
  );
  if (!noticeable || paths.some((path) => path.startsWith(`${FRAGMENT_MAP}/`))) return null;
  return `no changelog fragment in ${FRAGMENT_MAP}/; add one if an app or a user would notice this change`;
}

/**
 * @param {readonly string[]} paths changed paths against the fork point
 * @param {{ template?: boolean }} [options] `template`: the repo is the template itself; app behaviour by default
 * @returns {string | null} the warning (two joined with `; `, the one about src/ first), or null when there is nothing to report
 */
export function driftWarning(paths, { template = false } = {}) {
  const messages = [srcWarning(paths), template ? fragmentWarning(paths) : null].filter((message) => message !== null);
  return messages.length === 0 ? null : messages.join('; ');
}

/**
 * Advisory: a missing, unreadable or invalid `.claude/gates.json` counts as an app. Separate from reading the base, so a
 * broken gates.json never gives the message "origin/main cannot be read".
 * @param {string} root
 */
function templateOfApp(root) {
  try {
    return isTemplate(root);
  } catch {
    return false;
  }
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @returns {string | null}
 */
export function driftOfRepo(root = '.', base = BASE) {
  const template = templateOfApp(root);
  try {
    const git = (/** @type {string[]} */ args) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const split = git(['merge-base', base, 'HEAD']).trim();
    return driftWarning(git(['diff', '--name-only', '-z', split]).split('\0').filter(Boolean), { template });
  } catch {
    return `${base.replace(/^refs\/remotes\//, '')} cannot be read; docs-drift not checked (git fetch origin main or fetch-depth: 0)`;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const warning = driftOfRepo();
  if (warning === null) console.info('✓ check:docs-drift: docs match the change in src/');
  else
    console.warn(process.env['GITHUB_ACTIONS'] === 'true' ? `::warning::${warning}` : `⚠ check:docs-drift: ${warning}`);
}
