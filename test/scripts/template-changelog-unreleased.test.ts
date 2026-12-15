import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// Spec template-release (docs/template/specs/template-release.md), AC-5: under `## [Unreleased]` in
// docs/template-changelog.md there is no list item and no `###` heading, only the pointer to the fragments. A PR that
// follows the old pattern (a line under [Unreleased]) thus sees right away where the line belongs: in
// docs/template-changelog.d/.
const ROOT = path.join(import.meta.dirname, '../..');
// CHANGED (english-conversion-docs/AC-21): the sample pointer line is English since deel T translated the changelog.
const VERWIJZING = 'Changes not yet released are kept as fragments in `docs/template-changelog.d/`.';
const LIJSTITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

/** The lines between `## [Unreleased]` and the next `## ` heading. */
function unreleasedBlok(changelog: string): string[] {
  const regels = changelog.split('\n');
  const begin = regels.indexOf('## [Unreleased]');
  if (begin === -1) throw new Error('no "## [Unreleased]" in the changelog');
  const rest = regels.slice(begin + 1);
  const einde = rest.findIndex((regel) => regel.startsWith('## '));
  return einde === -1 ? rest : rest.slice(0, einde);
}

/** The violations of AC-5, each with the place the change belongs. */
function overtredingen(changelog: string): string[] {
  return unreleasedBlok(changelog).flatMap((regel) => {
    if (LIJSTITEM.test(regel) || regel.startsWith('### ')) {
      return [`under [Unreleased] is "${regel.trim()}"; put a change as a fragment in docs/template-changelog.d/`];
    }
    return [];
  });
}

const echt = readFileSync(path.join(ROOT, 'docs/template-changelog.md'), 'utf8');

test('template-release/AC-5: under [Unreleased] in docs/template-changelog.md there is no list item and no ### heading', () => {
  expect(overtredingen(echt)).toStrictEqual([]);
});

test('template-release/AC-5: under [Unreleased] there is only the pointer to docs/template-changelog.d/', () => {
  const inhoud = unreleasedBlok(echt).filter((regel) => regel.trim() !== '');

  // CHANGED (english-conversion-docs/AC-21): a structure assertion, not a whole sentence (D15): exactly one line that names
  // the fragment folder; that the line is English is proven by test/docs/english-docs-changelog.test.ts.
  expect(inhoud).toHaveLength(1);
  expect(inhoud[0]).toContain('`docs/template-changelog.d/`');
});

test('template-release/AC-5: the test finds a list item, a numbering and a ### heading under [Unreleased] and names the directory', () => {
  const kop = '# List\n\n## [Unreleased]\n\n';
  const oud = '\n## [0.1.0] - 2026-11-15\n\n- Old line.\n';

  expect(overtredingen(`${kop}- New line.\n${oud}`)).toHaveLength(1);
  expect(overtredingen(`${kop}1. New line.\n${oud}`)).toHaveLength(1);
  expect(overtredingen(`${kop}### Added\n${oud}`)).toHaveLength(1);
  expect(overtredingen(`${kop}- New line.\n${oud}`)[0]).toContain('docs/template-changelog.d/');
  expect(overtredingen(`${kop}${VERWIJZING}\n${oud}`)).toStrictEqual([]);
});
