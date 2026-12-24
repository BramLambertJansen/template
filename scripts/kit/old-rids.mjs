// Strict channel `old-rids` (spec english-conversion-expand, deel K, AC-29): once an R-id prefix of .kit/rename-map.json
// is in state `both` or `new-only`, a line added against the comparison base may no longer cite the old id. Each hit
// names the new id. Not read: the files that keep old ids on purpose (the alias list, the maps, frozen fixtures,
// reviews and released history). Only in the template; outside it the channel returns nothing (D24).
//
// Strict channel `old-skills` (spec deliver, "The old name is refused", AC-22 to AC-26): once a `skill` row of the map
// is in state `new-only`, no tracked text file outside the history may name the old skill, on any line.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { addedLinesSince } from './glossary.mjs';
import { activeRidPrefixes, otherRid, readRenameMap } from './rename-map.mjs';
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
  const result = addedLinesSince(root, basis);
  if ('error' in result) return [violation('git-diff', `old-rids: git diff failed (${result.error})`)];
  const isOld = new Set(old.map((entry) => entry.old));
  return result.lines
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

/** Where the history keeps the old name of a skill (spec deliver); everything else is checked. */
const SKILL_HISTORY = Object.freeze([
  'docs/roadmap.md',
  'docs/roadmap-archief.md',
  'docs/template-changelog.md',
  'docs/english-conversion.md',
  'docs/glossary.md',
  'docs/normen-vervallen.md',
  '.kit/rename-map.json',
]);
const SKILL_HISTORY_DIRS = Object.freeze([
  'docs/template/',
  'docs/plans/',
  'docs/reviews/',
  'docs/template-changelog.d/',
  'test/',
]);

/**
 * The four forms of an old skill name: a path, a code span (also with escaped backticks), after "skill(s)" and alone in
 * quotes. A longer name and the bare word are no hit.
 * @param {string} old
 */
function skillForms(old) {
  const name = old.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const end = String.raw`(?![\w-])`;
  return new RegExp(
    [`skills/${name}${end}`, `\`/?${name}\\\\?\``, `\\b[Ss]kills? ${name}${end}`, `'${name}'`, `"${name}"`].join('|'),
  );
}

/** The lines of a tracked file; none for a binary file, a deleted one or a directory. @param {string} file */
function textLines(file) {
  try {
    const content = readFileSync(file);
    return content.includes(0) ? [] : content.toString('utf8').split('\n');
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EISDIR')) return [];
    throw error;
  }
}

/** @param {string} root */
const checkedFiles = (root) =>
  execFileSync('git', ['ls-files', '-z', '--deduplicate'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && !SKILL_HISTORY.includes(file))
    .filter((file) => !SKILL_HISTORY_DIRS.some((dir) => file.startsWith(dir)));

/**
 * Every line of a tracked file that names a renamed skill by its old name, for the `skill` rows in state `new-only`.
 * Outside the template and with an unreadable map (the channel `rename-map` reports it) it returns nothing.
 * @param {string} root
 * @returns {Violation[]}
 */
export function oldSkillsViolations(root) {
  if (!inTemplate(root)) return [];
  const map = readRenameMap(root);
  if ('error' in map) return [];
  const rows = map.entries
    .filter((entry) => entry.kind === 'skill' && entry.state === 'new-only')
    .map((entry) => ({ ...entry, forms: skillForms(entry.old) }));
  if (rows.length === 0) return [];
  return checkedFiles(root).flatMap((file) =>
    textLines(path.join(root, file)).flatMap((text, index) =>
      rows
        .filter(({ forms }) => forms.test(text))
        .map((row) => {
          const at = `${file}:${String(index + 1)}`;
          return {
            key: `old-skills:${at}:${row.old}`,
            message: `${at}: the skill \`${row.old}\` is now \`${row.new}\``,
          };
        }),
    ),
  );
}

// Run on its own this file would report nothing and exit 0; only the ratchet calls the check (leerpunt #752).
if (import.meta.main) {
  console.error('✗ old-rids runs only through the ratchet (strict channel): use `pnpm ratchet`.');
  process.exitCode = 1;
}
