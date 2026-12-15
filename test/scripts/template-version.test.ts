import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { releasesUit } from '../../scripts/kit/template-release.mjs';
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-1 to AC-3: the version in code equals the newest
// release heading in the changelog of the template, and CHANGELOG.md in the root belongs to the app.
const ROOT = path.join(import.meta.dirname, '../..');
const RELEASE = /^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/;
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

// The newest release version from the list; throws if the headings do not have the agreed shape. One parse, shared
// with template:release and template:status (spec template-release, AC-2).
function latestRelease(changelog: string): string | undefined {
  return releasesUit(changelog)[0]?.versie;
}

test('release-versie/AC-1: TEMPLATE_VERSION equals the latest release heading in docs/template-changelog.md', () => {
  expect(latestRelease(read('docs/template-changelog.md'))).toBe(TEMPLATE_VERSION);
});

test('release-versie/AC-1: another latest release heading is a difference', () => {
  const changelog = '# List\n\n## [Unreleased]\n\n## [9.9.9] - 2026-11-15\n\n## [0.1.0] - 2026-11-01\n';
  expect(latestRelease(changelog)).toBe('9.9.9');
  expect(TEMPLATE_VERSION).not.toBe('9.9.9');
});

test.each([
  ['a release heading without a date', '# List\n\n## [Unreleased]\n\n## [0.1.0]\n', /release heading without the form/],
  [
    'an older release heading without a date',
    '# List\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-01\n\n## [0.1.0]\n',
    /release heading without the form/,
  ],
  ['no "## [Unreleased]"', '# List\n\n## [0.1.0] - 2026-11-15\n', /first heading is not/],
  [
    '"## [Unreleased]" not as the first heading',
    '# List\n\n## [0.1.0] - 2026-11-15\n\n## [Unreleased]\n',
    /first heading is not/,
  ],
  ['only "## [Unreleased]"', '# List\n\n## [Unreleased]\n', /no release heading/],
])('release-versie/AC-1: %s fails', (_case, changelog, melding) => {
  expect(() => latestRelease(changelog)).toThrow(melding);
});

test('release-versie/AC-2: the changelog of the template has [Unreleased] and [0.1.0] - 2026-11-15', () => {
  const heads = read('docs/template-changelog.md')
    .split('\n')
    .filter((line) => line.startsWith('## '));
  expect(heads[0]).toBe('## [Unreleased]');
  expect(heads).toContain('## [0.1.0] - 2026-11-15');
});

// CHANGELOG.md in the root belongs to the app (app:init rewrites it); in the template it is only a pointer. In both
// cases it holds no release of the template: no heading from docs/template-changelog.md appears in it literally.
// Do not skip outside the template: a skipped test is red in CI (ADR 0088), also in an app.
test('release-versie/AC-3: CHANGELOG.md in the root holds no release heading of the template', () => {
  const templateReleases = read('docs/template-changelog.md')
    .split('\n')
    .filter((line) => RELEASE.test(line));
  const rootLines = read('CHANGELOG.md').split('\n');

  expect(templateReleases.length).toBeGreaterThan(0);
  expect(rootLines.filter((line) => templateReleases.includes(line))).toStrictEqual([]);
});
