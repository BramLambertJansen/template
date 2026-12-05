// Strict channel `old-rids` (spec english-conversion-expand, deel K, AC-29): once an R-id prefix of .kit/rename-map.json
// is in state `both` or `new-only`, a line added against the comparison base may no longer cite the old id. Each hit
// names the new id. Not read: the files that keep old ids on purpose (the alias list, the maps, frozen fixtures,
// reviews and released history). Only in the template; outside it the channel returns nothing (D24).
import { spawnSync } from 'node:child_process';
import { vergelijkingsbasis } from './basis.mjs';
import { parseAdded } from './glossary.mjs';
import { activeRidPrefixes, otherRid } from './rename-map.mjs';
import { inTemplate } from './template-release.mjs';

/** @typedef {{ key: string, message: string }} Violation */

/** Files that keep old ids on purpose (AC-29). */
const EXCLUDED = Object.freeze([
  'docs/normen-vervallen.md',
  '.kit/rename-map.json',
  '.kit/parser-keywords.json',
  'docs/roadmap-archief.md',
  'docs/template-changelog.md',
]);
const EXCLUDED_DIRS = Object.freeze(['test/scripts/fixtures/english-conversion/', 'docs/reviews/']);

/** A whole R-id: no word character or hyphen on either side, an optional letter suffix (`R-WERK-7a`). */
const RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/** @param {string} file */
const excluded = (file) => EXCLUDED.includes(file) || EXCLUDED_DIRS.some((dir) => file.startsWith(dir));

/** @param {string} reason @param {string} message @returns {Violation} */
const violation = (reason, message) => ({ key: `old-rids:${reason}`, message });

/**
 * The diff between the base and the working tree, or why git could not give it; a failed diff is red, never empty.
 * @param {string} root @param {string} basis
 * @returns {{ diff: string } | { error: string }}
 */
function diff(root, basis) {
  const r = spawnSync(
    'git',
    [
      '-c',
      'core.quotePath=false',
      'diff',
      '-M',
      '--unified=0',
      '--inter-hunk-context=0',
      '--no-color',
      '--no-ext-diff',
      basis,
      '--',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (r.error !== undefined) return { error: r.error.message };
  if (r.status !== 0) return { error: (r.stderr || `exit ${String(r.status)}`).trim().split('\n')[0] ?? '' };
  return { diff: r.stdout };
}

/**
 * Every old R-id in a line added against the comparison base, for the prefixes in state `both` or `new-only`. The
 * checks run in the order of AC-29: outside the template, with an unreadable map and with every prefix `planned` it
 * returns nothing; without a base it is red, never a skip.
 * @param {string} root
 * @returns {Violation[]}
 */
export function oldRidsViolations(root) {
  if (!inTemplate(root)) return [];
  const old = activeRidPrefixes(root);
  if (old === undefined || old.length === 0) return [];
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) return [violation('no-base', 'old-rids: no merge-base, cannot compare')];
  if (basis === null) return [];
  const result = diff(root, basis);
  if ('error' in result) return [violation('git-diff', `old-rids: git diff failed (${result.error})`)];
  const isOld = new Set(old.map((entry) => entry.old));
  return parseAdded(result.diff)
    .filter(({ file }) => !excluded(file))
    .flatMap(({ file, line, text }) =>
      [...new Set([...text.matchAll(RID)].map(([id]) => id))]
        .filter((id) => isOld.has(id.split('-')[1] ?? ''))
        .map((id) =>
          violation(
            `${file}:${String(line)}:${id}`,
            `${file}:${String(line)}: old R-id ${id}, use ${otherRid(id, old) ?? id}`,
          ),
        ),
    );
}

// Run on its own this file would report nothing and exit 0; only the ratchet calls the check (leerpunt #752).
if (import.meta.main) {
  console.error('✗ old-rids runs only through the ratchet (strict channel): use `pnpm ratchet`.');
  process.exitCode = 1;
}
