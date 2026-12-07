// Part test for the three changelog files (spec english-conversion-docs, deel T, AC-21, D13, D15, D16, D19):
//   docs/template-changelog.md, docs/template-changelog.d/README.md and CHANGELOG.md (no verbatim file, see below).
//
// The files are translated to English, released sections included. What must survive the translation unchanged:
//   - every release heading of the base, byte-equal and in the same order (newer releases above them stay allowed; until
//     phase 6 a release would still write Dutch kind headings, which this test refuses: no release runs meanwhile),
//   - the kind headings per release, mapped one to one through the pairs of the word table,
//   - the release facts `releasesUit` reads (versions, dates, number of update notes) and the `changelog-behoud` check.
// The helpers are pure functions over a string so a sample that breaks the rule is fed to the same assertion logic (D15).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsKrimp } from '../../scripts/kit/check-docs.mjs';
import { dutchLines, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { releasesUit } from '../../scripts/kit/template-release.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHANGELOG = path.join(ROOT, 'docs/template-changelog.md');
const README = path.join(ROOT, 'docs/template-changelog.d/README.md');
const APP_CHANGELOG = path.join(ROOT, 'CHANGELOG.md');
const VERBATIM_DIR = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
// CHANGELOG.md has no verbatim file: in an app (check:new-resource runs this suite after app:init) it is the file
// app:init writes, whose start line stays Dutch until phase 6 translates that string, so no verbatim list holds in both.
// In the template the CHANGELOG.md tests below hold it to no Dutch line (`dutchLines`, per line like the verbatim guard).
const VERBATIM_FILES = ['docs__template-changelog.md.json', 'docs__template-changelog.d__README.md.json'];

// In an app CHANGELOG.md is the app's own (app:init rewrites it); the template form is asserted only in the template.
const GATES: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
const IS_TEMPLATE = typeof GATES === 'object' && GATES !== null && 'onderhoud' in GATES;

const ID = 'english-conversion-docs/AC-21';

// The release headings of the base (origin/main 661381e), newest first (D7). Newer releases may be added above them.
const BASE_VERSION_HEADINGS = [
  '## [0.4.0] - 2026-12-03',
  '## [0.3.0] - 2026-12-03',
  '## [0.2.0] - 2026-11-18',
  '## [0.1.0] - 2026-11-15',
];

// The kind headings (level 3) per base release in file order, as the base writes them. The base holds no other `###`
// heading than these kinds and the update heading.
const BASE_KINDS: Readonly<Record<string, readonly string[]>> = {
  '0.4.0': ['Opgelost', 'Bij een update'],
  '0.3.0': ['Toegevoegd', 'Gewijzigd', 'Opgelost', 'Verwijderd', 'Documentatie', 'Bij een update'],
  '0.2.0': ['Toegevoegd', 'Gewijzigd', 'Opgelost', 'Verwijderd', 'Bij een update'],
  '0.1.0': [
    'Gewijzigd',
    'Opgelost',
    'Verwijderd',
    'Toegevoegd',
    'Gewijzigd',
    'Opgelost',
    'Documentatie',
    'Bij een update',
  ],
};

/** The pairs base heading to English heading. */
const KIND_PAIRS: Readonly<Record<string, string>> = {
  Toegevoegd: 'Added',
  Gewijzigd: 'Changed',
  Opgelost: 'Fixed',
  Verwijderd: 'Removed',
  Documentatie: 'Documentation',
  'Bij een update': 'When updating',
};

// What `releasesUit` returns on the base: version, date and number of update notes per release.
const BASE_RELEASES = [
  { versie: '0.4.0', datum: '2026-12-03', notities: 2 },
  { versie: '0.3.0', datum: '2026-12-03', notities: 76 },
  { versie: '0.2.0', datum: '2026-11-18', notities: 8 },
  { versie: '0.1.0', datum: '2026-11-15', notities: 21 },
];

// The headings of the fragment README, in order (the planned English names).
const README_HEADINGS = ['# Changelog fragments', '## Name', '## Shape'];

// The example fragment of the README stays byte-equal to the base (D13: fenced blocks verbatim; the release writes these
// forms until phase 6). Pinned as the SHA-256 of the lines inside the fence, so this file holds no Dutch copy of it (D19).
const BASE_EXAMPLE_SHA256 = 'ab94e06f8bda47bdab2912da48e9fc0b364ad96bdeb745ca7803fbfd695cb1f4';
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const UNRELEASED_PATH = 'docs/template-changelog.d/';

/** The fence marker character a line opens or closes, or null. */
const fenceOf = (line: string): string | null => {
  const marker = /^\s*(`{3,}|~{3,})/.exec(line);
  return marker ? (marker[1] ?? '').charAt(0) : null;
};

/** The lines outside fenced blocks that start with `#`, in order. */
function headingsOf(text: string): string[] {
  const found: string[] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    const mark = fenceOf(line);
    if (mark !== null) {
      if (fence === null) fence = mark;
      else if (fence === mark) fence = null;
      continue;
    }
    if (fence === null && line.startsWith('#')) found.push(line.trimEnd());
  }
  return found;
}

/** The content of the first fenced block of a text, without the fence lines; null when there is none. */
function firstFence(text: string): string | null {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => fenceOf(line) !== null);
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && fenceOf(line) !== null);
  return end < 0 ? null : lines.slice(start + 1, end).join('\n');
}

/** The lines under `## [Unreleased]` up to the next `## ` heading, without empty lines. */
function unreleasedLines(text: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf('## [Unreleased]');
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => line.startsWith('## '));
  return (next < 0 ? rest : rest.slice(0, next)).filter((line) => line.trim() !== '');
}

/** The reasons the Unreleased block is wrong; empty when it is one English line naming the fragment folder. */
function unreleasedProblems(text: string, english: (line: string) => boolean): string[] {
  const lines = unreleasedLines(text);
  if (lines.length !== 1) return [`the Unreleased block holds ${String(lines.length)} non-empty lines, expected 1`];
  const line = lines[0] ?? '';
  const problems: string[] = [];
  if (!english(line)) problems.push(`the Unreleased line is not English: ${line}`);
  if (!line.includes(UNRELEASED_PATH)) problems.push(`the Unreleased line does not name ${UNRELEASED_PATH}`);
  return problems;
}

/** The release headings of a changelog (`## [x.y.z] - date`), in order. */
const releaseHeadings = (text: string): string[] =>
  headingsOf(text).filter((line) => line.startsWith('## [') && line !== '## [Unreleased]');

/** The reasons the base release headings are not the tail of the head list; empty when they are. */
function releaseHeadingProblems(actual: readonly string[], base: readonly string[]): string[] {
  const tail = actual.slice(actual.length - base.length);
  if (actual.length >= base.length && tail.every((line, index) => line === base[index])) return [];
  return base.filter((line, index) => tail[index] !== line).map((line) => `release heading missing or changed: ${line}`);
}

/** The `###` headings (without the marks) per release of a changelog, in file order. */
function kindsPerRelease(text: string): Map<string, string[]> {
  const kinds = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of headingsOf(text)) {
    const release = /^## \[(\d+\.\d+\.\d+)\]/.exec(line);
    if (release) {
      current = [];
      kinds.set(release[1] ?? '', current);
    } else if (line.startsWith('## ')) current = null;
    else if (line.startsWith('### ') && current) current.push(line.slice(4));
  }
  return kinds;
}

/** The reasons the `###` headings of a release do not map one to one onto the base sequence. */
function kindProblems(version: string, actual: readonly string[], base: readonly string[]): string[] {
  const expected = base.map((kind) => KIND_PAIRS[kind] ?? `no pair for ${kind}`);
  if (actual.length === expected.length && actual.every((kind, index) => kind === expected[index])) return [];
  return [`[${version}] kind headings are ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`];
}

/** The `###` headings anywhere in the text that are an old base kind or the old update heading. */
const oldKindHeadings = (text: string): string[] =>
  headingsOf(text).filter((line) => line.startsWith('### ') && line.slice(4) in KIND_PAIRS);

/** The reasons a fragment README is wrong in headings or example block. */
function readmeProblems(text: string): string[] {
  const problems: string[] = [];
  const headings = headingsOf(text);
  if (headings.length !== README_HEADINGS.length || !headings.every((line, index) => line === README_HEADINGS[index]))
    problems.push(`headings are ${JSON.stringify(headings)}, expected ${JSON.stringify(README_HEADINGS)}`);
  if (sha256(firstFence(text) ?? '') !== BASE_EXAMPLE_SHA256) problems.push('the example fragment block is not byte-equal to the base block');
  return problems;
}

/** The reasons the app changelog is wrong. */
function appChangelogProblems(text: string): string[] {
  const problems: string[] = [];
  if (!text.startsWith('# Changelog\n')) problems.push('does not start with the heading `# Changelog`');
  if (!text.includes('docs/template-changelog.md')) problems.push('does not link docs/template-changelog.md');
  if (text.split('\n').some((line) => line.startsWith('## [')))
    problems.push('holds a release heading `## [`: the app keeps its own changes here');
  return problems;
}

const read = (file: string): string => readFileSync(file, 'utf8');
const english = (line: string): boolean => isEnglish(line, readParserKeywords(ROOT));

/** A heading list sample with the base releases and one newer release on top. */
const WITH_NEWER = ['## [0.5.0] - 2027-01-01', ...BASE_VERSION_HEADINGS];

describe('docs/template-changelog.md in English', () => {
  test(`${ID}: the Unreleased block is one English line naming ${UNRELEASED_PATH}`, () => {
    expect(unreleasedProblems(read(CHANGELOG), english)).toEqual([]);
  });

  test(`${ID}: the release headings of the base stay byte-equal and in order`, () => {
    expect(releaseHeadingProblems(releaseHeadings(read(CHANGELOG)), BASE_VERSION_HEADINGS)).toEqual([]);
  });

  test(`${ID}: no old update heading remains and the update notes stay one per base release`, () => {
    const text = read(CHANGELOG);
    expect(oldKindHeadings(text)).toEqual([]);
    const kinds = kindsPerRelease(text);
    for (const [version, base] of Object.entries(BASE_KINDS)) {
      const wanted = base.filter((kind) => kind === 'Bij een update').length;
      const found = (kinds.get(version) ?? []).filter((kind) => kind === 'When updating').length;
      expect(found, `[${version}] count of "When updating" headings`).toBe(wanted);
    }
  });

  test(`${ID}: the kind headings per base release map one to one onto the base sequence`, () => {
    const kinds = kindsPerRelease(read(CHANGELOG));
    const problems = Object.entries(BASE_KINDS).flatMap(([version, base]) =>
      kindProblems(version, kinds.get(version) ?? [], base),
    );
    expect(problems).toEqual([]);
  });

  test(`${ID}: releasesUit reads the same versions, dates and number of update notes as at the base`, () => {
    const released = releasesUit(read(CHANGELOG)).map((release) => ({
      versie: release.versie,
      datum: release.datum,
      notities: release.notities.length,
    }));
    expect(released.slice(released.length - BASE_RELEASES.length)).toEqual(BASE_RELEASES);
  });

  // The check compares the working tree with the merge-base with origin/main, which is the base of the PR. Without
  // origin/main in the clone it has nothing to compare and reports nothing, so this test is green there without proof.
  test(`${ID}: changelog-behoud reports no released section that changed beyond a translation`, async () => {
    const violations = (await docsKrimp(ROOT)).filter(({ key }) => key.startsWith('docs:changelog-behoud:'));
    expect(violations).toEqual([]);
  });

  test(`${ID}: the verbatim files of the two template changelog sources exist`, () => {
    for (const name of VERBATIM_FILES) {
      expect(existsSync(path.join(VERBATIM_DIR, name)), `missing verbatim file ${name}`).toBe(true);
    }
  });
});

describe('docs/template-changelog.d/README.md in English', () => {
  test(`${ID}: the headings are the three English names and the example block is byte-equal to the base`, () => {
    expect(readmeProblems(read(README))).toEqual([]);
  });
});

describe('CHANGELOG.md in English', () => {
  test(`${ID}: it starts with the title, links the template changelog and holds no release heading, or the app form`, () => {
    const text = read(APP_CHANGELOG);
    if (IS_TEMPLATE) expect(appChangelogProblems(text)).toEqual([]);
    else {
      expect(text.startsWith('# Changelog\n')).toBe(true);
      expect(text.split('\n')).toContain('## [Unreleased]');
    }
  });

  test(`${ID}: in the template its body is English and holds no Dutch line`, () => {
    const text = read(APP_CHANGELOG);
    // In an app the body is the start line app:init writes (Dutch until phase 6); its form is asserted in the test above.
    if (!IS_TEMPLATE) return;
    expect(english(text.split('\n').slice(1).join(' '))).toBe(true);
    expect(dutchLines(text, readParserKeywords(ROOT))).toEqual([]);
  });
});

// Red samples (D15): the same helpers must reject a sample that breaks the rule. The samples use made-up non-Dutch
// sentences so this file adds no Dutch unit (D19).
describe('the changelog assertions reject a sample that breaks the rule', () => {
  const GOOD_UNRELEASED = '## [Unreleased]\n\nChanges not yet released are kept as fragments in `docs/template-changelog.d/`.\n\n## [0.4.0] - 2026-12-03\n';

  test(`${ID}: the Unreleased check accepts one English line and rejects two lines`, () => {
    expect(unreleasedProblems(GOOD_UNRELEASED, english)).toEqual([]);
    const twoLines = GOOD_UNRELEASED.replace('\n\n## [0.4.0]', '\nAnother line.\n\n## [0.4.0]');
    expect(unreleasedProblems(twoLines, english)).toEqual(['the Unreleased block holds 2 non-empty lines, expected 1']);
  });

  test(`${ID}: the Unreleased check rejects a line that is not English or does not name the folder`, () => {
    const notEnglish = '## [Unreleased]\n\n`docs/template-changelog.d/` 0.4.0 → 0.5.0.\n';
    expect(unreleasedProblems(notEnglish, english).join('\n')).toContain('is not English');
    const nameless = '## [Unreleased]\n\nChanges not yet released are kept as fragments elsewhere.\n';
    expect(unreleasedProblems(nameless, english)).toEqual([`the Unreleased line does not name ${UNRELEASED_PATH}`]);
  });

  test(`${ID}: the release heading check accepts newer releases on top and rejects a changed heading`, () => {
    expect(releaseHeadingProblems(WITH_NEWER, BASE_VERSION_HEADINGS)).toEqual([]);
    const changed = WITH_NEWER.map((line) => line.replace('2026-11-15', '2026-11-16'));
    expect(releaseHeadingProblems(changed, BASE_VERSION_HEADINGS)).toEqual([
      'release heading missing or changed: ## [0.1.0] - 2026-11-15',
    ]);
    expect(releaseHeadingProblems(WITH_NEWER.slice(0, 3), BASE_VERSION_HEADINGS).length).toBeGreaterThan(0);
  });

  test(`${ID}: the old kind and update headings are found, also after a fenced block`, () => {
    const sample = ['## [0.4.0] - 2026-12-03', '', '### Fixed', '', '```', '### Not a heading', '```', '', '### Bij een update'].join('\n');
    expect(oldKindHeadings(sample)).toEqual(['### Bij een update']);
    expect(oldKindHeadings(sample.replace('### Bij een update', '### When updating'))).toEqual([]);
  });

  test(`${ID}: the kind check rejects a Dutch kind heading that remains and a wrong order`, () => {
    const base = ['Opgelost', 'Bij een update'];
    expect(kindProblems('0.4.0', ['Fixed', 'When updating'], base)).toEqual([]);
    expect(kindProblems('0.4.0', ['Fixed', 'Bij een update'], base)).toHaveLength(1);
    expect(kindProblems('0.4.0', ['When updating', 'Fixed'], base)).toHaveLength(1);
    expect(kindProblems('0.4.0', ['Fixed'], base)).toHaveLength(1);
  });

  test(`${ID}: the kinds are read per release from a two-release sample`, () => {
    const sample = ['## [Unreleased]', '### Hidden', '## [0.2.0] - 2026-01-01', '### Added', '## [0.1.0] - 2025-01-01', '### Fixed', '### When updating'].join('\n');
    expect([...kindsPerRelease(sample)]).toEqual([
      ['0.2.0', ['Added']],
      ['0.1.0', ['Fixed', 'When updating']],
    ]);
  });

  test(`${ID}: the README check rejects other headings and a changed example block`, () => {
    const block = firstFence(read(README)) ?? '';
    const good = ['# Changelog fragments', '', '## Name', '', '## Shape', '', '```markdown', block, '```'].join('\n');
    expect(readmeProblems(good)).toEqual([]);
    const renamed = good.replace('## Shape', '## Form');
    expect(readmeProblems(renamed)).toHaveLength(1);
    const edited = good.replace('soort: toegevoegd', 'soort: added');
    expect(readmeProblems(edited)).toEqual(['the example fragment block is not byte-equal to the base block']);
    expect(readmeProblems('# Changelog fragments\n\n## Name\n\n## Shape\n')).toHaveLength(1);
  });

  test(`${ID}: the app changelog check rejects a missing title, a missing link and a release heading`, () => {
    const good = '# Changelog\n\nSee [docs/template-changelog.md](docs/template-changelog.md).\n';
    expect(appChangelogProblems(good)).toEqual([]);
    expect(appChangelogProblems(good.replace('# Changelog', '# Other'))).toHaveLength(1);
    expect(appChangelogProblems(good.replaceAll('docs/template-changelog.md', 'elsewhere'))).toHaveLength(1);
    expect(appChangelogProblems(`${good}\n## [1.0.0] - 2027-01-01\n`)).toHaveLength(1);
  });
});
