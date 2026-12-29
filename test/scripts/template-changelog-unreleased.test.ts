import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// Spec template-release (docs/template/specs/template-release.md), AC-5: under `## [Unreleased]` in
// docs/template-changelog.md there is no list item and no `###` heading, only the pointer to the fragments. A PR that
// follows the old pattern (a line under [Unreleased]) thus sees right away where the line belongs: in
// docs/template-changelog.d/.
const ROOT = path.join(import.meta.dirname, '../..');
// CHANGED (english-conversion-docs/AC-21): the sample pointer line is English since deel T translated the changelog.
const REFERENCE = 'Changes not yet released are kept as fragments in `docs/template-changelog.d/`.';
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

/** The lines between `## [Unreleased]` and the next `## ` heading. */
function unreleasedBlock(changelog: string): string[] {
  const lines = changelog.split('\n');
  const begin = lines.indexOf('## [Unreleased]');
  if (begin === -1) throw new Error('no "## [Unreleased]" in the changelog');
  const rest = lines.slice(begin + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return end === -1 ? rest : rest.slice(0, end);
}

/** The violations of AC-5, each with the place the change belongs. */
function violations(changelog: string): string[] {
  return unreleasedBlock(changelog).flatMap((line) => {
    if (LIST_ITEM.test(line) || line.startsWith('### ')) {
      return [`under [Unreleased] is "${line.trim()}"; put a change as a fragment in docs/template-changelog.d/`];
    }
    return [];
  });
}

const real = readFileSync(path.join(ROOT, 'docs/template-changelog.md'), 'utf8');

test('template-release/AC-5: under [Unreleased] in docs/template-changelog.md there is no list item and no ### heading', () => {
  expect(violations(real)).toStrictEqual([]);
});

test('template-release/AC-5: under [Unreleased] there is only the pointer to docs/template-changelog.d/', () => {
  const content = unreleasedBlock(real).filter((line) => line.trim() !== '');

  // CHANGED (english-conversion-docs/AC-21): a structure assertion, not a whole sentence (D15): exactly one line that names
  // the fragment folder.
  expect(content).toHaveLength(1);
  expect(content[0]).toContain('`docs/template-changelog.d/`');
});

test('template-release/AC-5: the test finds a list item, a numbering and a ### heading under [Unreleased] and names the directory', () => {
  const heading = '# List\n\n## [Unreleased]\n\n';
  const old = '\n## [0.1.0] - 2026-11-15\n\n- Old line.\n';

  expect(violations(`${heading}- New line.\n${old}`)).toHaveLength(1);
  expect(violations(`${heading}1. New line.\n${old}`)).toHaveLength(1);
  expect(violations(`${heading}### Added\n${old}`)).toHaveLength(1);
  expect(violations(`${heading}- New line.\n${old}`)[0]).toContain('docs/template-changelog.d/');
  expect(violations(`${heading}${REFERENCE}\n${old}`)).toStrictEqual([]);
});
