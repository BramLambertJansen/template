// `.git-blame-ignore-revs` of the English conversion (spec english-conversion-tools, deel D; ADR 0116). The file lists
// the mechanical commits that `git blame` skips: R-id and identifier renames and comment-only translations, not pure
// file renames (`git blame -M` follows those). Each SHA is a full 40-digit SHA directly under a `# #<PR> <kind>` line
// and is reachable from the comparison base (scripts/kit/basis.mjs), so a listed commit is on main. A merge commit is
// red: `git blame` follows its branch commits, so those are listed instead (AC-38, lesson #1190). The strict channel
// `blame-ignore-revs` in `pnpm ratchet` checks this. Only in the template: an app does not hold template SHAs.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './basis.mjs';
import { inTemplate } from './template-release.mjs';

export const BLAME_IGNORE = '.git-blame-ignore-revs';

const FULL_SHA = /^[0-9a-f]{40}$/;
const SHORT_SHA = /^[0-9a-f]{1,39}$/;
const COMMENT = /^# #\d+ \S+/;

/** @typedef {{ key: string, message: string }} Violation */

/** @param {number} line @param {string} reason @returns {Violation} */
function violation(line, reason) {
  return { key: `blame-ignore-revs:${String(line)}:${reason}`, message: `${BLAME_IGNORE}:${String(line)}: ${reason}` };
}

/** @param {string} root @param {string} sha @param {string} baseRef */
function reachable(root, sha, baseRef) {
  return spawnSync('git', ['merge-base', '--is-ancestor', sha, baseRef], { cwd: root, encoding: 'utf8' }).status === 0;
}

/**
 * The reason for an unreachable SHA; in a shallow clone it names the fix (lesson #1558).
 * @param {string} root
 */
function notReachable(root) {
  const plain = 'SHA not reachable from the comparison base';
  const shallow = spawnSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: root, encoding: 'utf8' });
  return shallow.stdout.trim() === 'true'
    ? `${plain}: the clone is shallow (git fetch --unshallow origin main)`
    : plain;
}

/**
 * The number of parents of a commit; null when git cannot read it.
 * @param {string} root @param {string} sha
 * @returns {number | null}
 */
function parentCount(root, sha) {
  const out = spawnSync('git', ['rev-list', '--parents', '-n', '1', sha], { cwd: root, encoding: 'utf8' });
  if (out.status !== 0) return null;
  return out.stdout.trim().split(/\s+/).length - 1;
}

/**
 * The SHA lines with their 1-based line number and whether the line directly above is a `# #<PR> <kind>` comment.
 * @param {string} text
 */
function shaLines(text) {
  const lines = text.split('\n');
  return lines.flatMap((raw, index) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return [];
    return [{ line: index + 1, sha: line, commented: COMMENT.test((lines[index - 1] ?? '').trim()) }];
  });
}

/**
 * Strict channel `blame-ignore-revs`: no short or duplicate SHA, each SHA under a `# #<PR> <kind>` comment,
 * reachable from the comparison base and not a merge commit. Without a base every SHA is red; a missing file is red. Outside the template: `[]`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function blameIgnoreViolations(root) {
  if (!inTemplate(root)) return [];
  const file = path.join(root, BLAME_IGNORE);
  // The spec keeps the file in the template, and a `blame.ignoreRevsFile` setting fails without it.
  if (!existsSync(file)) return [{ key: 'blame-ignore-revs:missing', message: `${BLAME_IGNORE}: missing` }];
  const entries = shaLines(readFileSync(file, 'utf8'));
  if (entries.length === 0) return [];
  const { baseRef } = comparisonBase(root);
  /** @type {Violation[]} */
  const found = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const { line, sha, commented } of entries) {
    if (!FULL_SHA.test(sha)) {
      found.push(violation(line, SHORT_SHA.test(sha) ? 'short SHA' : 'not a full lowercase SHA'));
      continue;
    }
    if (seen.has(sha)) found.push(violation(line, 'duplicate SHA'));
    seen.add(sha);
    if (!commented) found.push(violation(line, 'missing "# #<PR> <kind>" comment'));
    if (baseRef === null) found.push(violation(line, 'no comparison base (git fetch origin main)'));
    else if (!reachable(root, sha, baseRef)) found.push(violation(line, notReachable(root)));
    else if ((parentCount(root, sha) ?? 0) > 1)
      found.push(violation(line, 'merge commit: list the mechanical branch commits instead'));
  }
  return found;
}

if (import.meta.main) {
  console.error('✗ blame-ignore-revs: run through pnpm ratchet (strict channel).');
  process.exitCode = 1;
}
