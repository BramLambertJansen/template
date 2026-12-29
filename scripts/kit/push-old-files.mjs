// Lessons #1741 and #1747: a sandbox cannot write the skill, agent and hook files, so a branch switch left them old or
// left a removed one behind, and that showed only as red tests after minutes. `stoptOpOudeBestanden` looks before the
// gates, names each file and reads only; it writes and deletes nothing. settings.json only warns: a cloud sandbox can
// hold an old one that the agent cannot replace.
// Known limit: in a shallow clone the older commit can be missing, then an old file looks new.
import { spawnSync } from 'node:child_process';
import { PROTECTED_FILES, PROTECTED_DIRS } from './bijhalen.mjs';

const HEADING = '✗ gate:push: push refused: skill, agent or hook files differ from the commit. Nothing was pushed.';
const SLOT =
  'See "Branch switches in a sandbox" in docs/operations/agent-doorloop.md; without the owner: stop and report.';

/** The output of git, or null when it fails. @param {string} root @param {string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/**
 * Each path under .claude that differs from HEAD, with whether it is untracked; null when git cannot read it.
 * @param {string} root
 * @returns {Map<string, boolean> | null}
 */
function deviating(root) {
  const args = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', ':(top).claude'];
  const out = git(root, args);
  if (out === null) return null;
  /** @type {Map<string, boolean>} */
  const paths = new Map();
  for (const field of out.split('\0').filter(Boolean)) {
    const path = field.slice(3);
    // A path can be in the list twice (removed from the index, still on disk): then it is not untracked.
    paths.set(path, field.startsWith('??') && paths.get(path) !== false);
  }
  return paths;
}

/**
 * The refusal line for a path, '' for a new untracked file, or null when the history cannot be read.
 * @param {string} root @param {string} path @param {boolean} notFollowed
 */
function line(root, path, notFollowed) {
  if (!notFollowed) return `  ${path}: restore it (owner approval), or commit your change`;
  const earlier = git(root, ['--literal-pathspecs', 'log', '-1', '--full-history', '--format=%H', 'HEAD', '--', path]);
  if (earlier === null) return null;
  return earlier === ''
    ? ''
    : `  ${path}: gone from the commit, delete it (in a sandbox: the owner), or commit it if it is new`;
}

/** Reports that git could not read `wat`; the push stops. @param {string} what @returns {true} */
function unreadable(what) {
  console.error(`✗ gate:push: push refused: ${what}. Nothing was pushed.`);
  return true;
}

/**
 * Reports the skill, agent, hook and settings files that differ from HEAD. True when the push must stop.
 * @param {string} root
 * @returns {boolean}
 */
export function stopsOnOldFiles(root) {
  const paths = deviating(root);
  if (paths === null) return unreadable('git status cannot be read');
  const lines = [];
  for (const [path, notFollowed] of paths) {
    const isProtected = PROTECTED_DIRS.some((map) => path.startsWith(map));
    if (!isProtected && !PROTECTED_FILES.includes(path)) continue;
    const text = line(root, path, notFollowed);
    if (text === null) return unreadable(`git history cannot be read for ${path}`);
    if (text === '') continue;
    if (isProtected) lines.push(text);
    else console.warn(`⚠ gate:push: ${path} differs from the commit; the checks go on.`);
  }
  if (lines.length > 0) console.error([HEADING, ...lines, SLOT].join('\n'));
  return lines.length > 0;
}
