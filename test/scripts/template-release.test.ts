// Tests for scripts/kit/template-release.mjs (spec docs/template/specs/template-release.md, AC-2 and AC-3, plus
// `releasesFrom` with the messages of release-versie/AC-1), written before the build. No network, no docker: fixture
// templates in a temporary directory; the script runs via spawnSync with the fixture as working directory.
//
// The interface the developer builds:
//
//   export function releasesFrom(changelog: string): { versie: string; datum: string; notities: string[] }[]
//     the releases under `## [Unreleased]` in the order of the list (newest first); `notes` are the list items under
//     `### Bij een update` of that release. A note is the text of the item without `- `; an indented continuation line
//     belongs to the same item (the test normalizes whitespace and checks only the text). Throws with the messages of
//     `latestRelease` in test/scripts/template-version.test.ts: "the first heading is not …", "no release heading …",
//     "release heading without the form …".
//   CLI: `node scripts/kit/template-release.mjs <x.y.z> [--date YYYY-MM-DD]`, with the current directory as the root
//     of the template (as check-docs-drift.mjs uses `root = '.'`). Exit 0 on success; otherwise exit 1, a line
//     `✗ template:release: <reason>` on stdout or stderr, and not a single file changed. Runs its CLI only when the
//     script itself is called.
import { readdirSync, rmSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import {
  CHANGELOG,
  FRAGMENTS,
  GATES_APP,
  GATES_TEMPLATE,
  RELEASE_SCRIPT,
  UNRELEASED_SENTENCE,
  VERSION_FILE,
  changelogText,
  run,
  git,
  importModule,
  loadModule,
  read,
  dirContent,
  maintenanceMessage,
  cleanUp,
  write,
  temporaryDir,
  versionText,
} from './template-release-kit';

interface Note {
  version: string;
  date: string;
  notes: string[];
}
interface ReleaseModule {
  releasesFrom: (changelog: string) => Note[];
  fragmentError: (name: string, text: string) => string | null;
}
const MIST = 'scripts/kit/template-release.mjs does not exist: the developer builds it (spec template-release)';
const { releasesFrom, fragmentError } = await loadModule<ReleaseModule>(RELEASE_SCRIPT, {
  releasesFrom: () => expect.fail(MIST),
  fragmentError: () => expect.fail(MIST),
});

afterEach(cleanUp);

describe('english-part-tests-retired/AC-22: the error on a changelog fragment lists the kinds', () => {
  test.each([
    ['without front matter', '- A change.\n'],
    ['without a kind', '---\nkind: \n---\n\n- A change.\n'],
    ['with an unknown kind', '---\nkind: bugfix\n---\n\n- A change.\n'],
  ])('english-part-tests-retired/AC-22: a fragment %s gets the five kinds', (_case, text) => {
    expect(fragmentError('demo.md', text)).toContain('choose from added, changed, fixed, removed, documentation');
  });
});

const clean = (text: string): string => text.replace(/^-\s+/, '').replace(/\s+/g, ' ').trim();

// --- releasesFrom ---------------------------------------------------------------------------------------------------------

describe('release-versie/AC-1 via releasesFrom: the messages for an invalid list', () => {
  test.each([
    [
      'a release heading without a date',
      '# List\n\n## [Unreleased]\n\n## [0.1.0]\n',
      /release heading without the form/,
    ],
    [
      'an older release heading without a date',
      '# List\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-01\n\n## [0.1.0]\n',
      /release heading without the form/,
    ],
    ['no "## [Unreleased]"', '# List\n\n## [0.1.0] - 2026-11-15\n', /first heading is not/],
    [
      '"## [Unreleased]" not as first heading',
      '# List\n\n## [0.1.0] - 2026-11-15\n\n## [Unreleased]\n',
      /first heading is not/,
    ],
    ['only "## [Unreleased]"', '# List\n\n## [Unreleased]\n', /no release heading/],
  ])('release-versie/AC-1: %s throws', (_case, changelog, message) => {
    expect(() => releasesFrom(changelog)).toThrow(message);
  });
});

describe('template-release/AC-2: releasesFrom reads releases and notes', () => {
  test('template-release/AC-2: releases in the order of the list with version, date and only the notes under "When updating"', () => {
    const list = releasesFrom(
      changelogText([
        { version: '0.3.0', date: '2026-11-25', notes: ['First note.', 'Second note.'] },
        { version: '0.2.0', date: '2026-11-18', notes: [] },
        { version: '0.1.0', date: '2026-11-15', notes: ['Old note.'] },
      ]),
    );

    expect(list.map(({ version, date }) => ({ version, date }))).toStrictEqual([
      { version: '0.3.0', date: '2026-11-25' },
      { version: '0.2.0', date: '2026-11-18' },
      { version: '0.1.0', date: '2026-11-15' },
    ]);
    expect(list.map(({ notes }) => notes.map(clean))).toStrictEqual([
      ['First note.', 'Second note.'],
      [],
      ['Old note.'],
    ]);
  });

  test('template-release/AC-2: a "When updating" in the middle of a list item and text under [Unreleased] are no note', () => {
    const changelog = [
      '# List',
      '',
      '## [Unreleased]',
      '',
      '### When updating',
      '',
      '- Belongs to nothing.',
      '',
      '## [0.2.0] - 2026-11-18',
      '',
      '### Added',
      '',
      '- Something. When updating: do not take this as a note.',
      '',
    ].join('\n');

    expect(releasesFrom(changelog).map(({ version, notes }) => ({ version, notes }))).toStrictEqual([
      { version: '0.2.0', notes: [] },
    ]);
  });

  test('template-release/AC-2: a note that runs over two lines stays one note', () => {
    const changelog = [
      '# List',
      '',
      '## [Unreleased]',
      '',
      '## [0.2.0] - 2026-11-18',
      '',
      '### When updating',
      '',
      '- First part of the note',
      '  and the second part.',
      '- A second note.',
      '',
    ].join('\n');

    const [release] = releasesFrom(changelog);
    expect(release?.notes.map(clean)).toStrictEqual(['First part of the note and the second part.', 'A second note.']);
  });
});

// --- AC-2: composing a release ---------------------------------------------------------------------------------------

const ORIGINAL = changelogText([
  { version: '0.2.0', date: '2026-11-18', notes: ['Old note.'] },
  { version: '0.1.0', date: '2026-11-15', notes: [] },
]);

const fragment = (kind: string, items: string[], notes: string[] = []): string =>
  [
    '---',
    `kind: ${kind}`,
    '---',
    '',
    ...items.map((item) => `- ${item}`),
    ...(notes.length === 0 ? [] : ['', '### When updating', '', ...notes.map((n) => `- ${n}`)]),
    '',
  ].join('\n');

const FRAGMENT_A = fragment('fixed', ['Fix A.'], ['Do A.']);
const FRAGMENT_B = fragment('added', ['New B.']);
const FRAGMENT_C = fragment('added', ['New C.']);
const README = '# Fragments\n\nExplains the shape and is not a fragment itself.\n';

interface Setup {
  version?: string;
  fragments?: Record<string, string>;
  gates?: string;
  changelog?: string;
  withGit?: boolean;
}

function template({ version = '0.2.0', fragments, gates = GATES_TEMPLATE, changelog = ORIGINAL, withGit }: Setup = {}) {
  const root = temporaryDir('template-release');
  const files = Object.fromEntries(
    Object.entries(fragments ?? { 'a.md': FRAGMENT_A, 'b.md': FRAGMENT_B, 'c.md': FRAGMENT_C }).map(([name, text]) => [
      `${FRAGMENTS}/${name}`,
      text,
    ]),
  );
  write(root, {
    '.claude/gates.json': gates,
    [CHANGELOG]: changelog,
    [VERSION_FILE]: versionText(version),
    [`${FRAGMENTS}/README.md`]: README,
    ...files,
  });
  if (withGit === true) {
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'begin');
  }
  return root;
}

const today = (): string[] => {
  const now = new Date();
  const local = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return [now.toISOString().slice(0, 10), local];
};

/** The lines of the new section between the [Unreleased] block and the old releases, without empty lines. */
function newSection(original: string, fresh: string): string[] {
  const limit = original.indexOf('## [0.2.0]');
  const before = original.slice(0, limit);
  const after = original.slice(limit);
  expect(fresh.slice(0, before.length), 'the [Unreleased] block changed').toBe(before);
  expect(fresh.slice(fresh.length - after.length), 'older releases changed').toBe(after);
  return fresh
    .slice(before.length, fresh.length - after.length)
    .split('\n')
    .filter((line) => line.trim() !== '');
}

describe('template-release/AC-2: pnpm template:release merges the fragments', () => {
  test('template-release/AC-2: three fragments become one release section under [Unreleased], without empty subheadings', () => {
    const root = template();

    const out = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(0);
    expect(newSection(ORIGINAL, read(root, CHANGELOG))).toStrictEqual([
      '## [0.3.0] - 2026-12-01',
      '### Added',
      '- New B.',
      '- New C.',
      '### Fixed',
      '- Fix A.',
      '### When updating',
      '- Do A.',
    ]);
  });

  test('template-release/AC-2: TEMPLATE_VERSION becomes 0.3.0, the fragments are gone and README.md stays', () => {
    const root = template();

    run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(read(root, VERSION_FILE)).toBe(versionText('0.3.0'));
    expect(readdirSync(`${root}/${FRAGMENTS}`)).toStrictEqual(['README.md']);
  });

  test('template-release/AC-2: releasesFrom on the new list gives 0.3.0 with exactly the note of a first', () => {
    const root = template();

    run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    const list = releasesFrom(read(root, CHANGELOG));
    expect(list.map(({ version, date }) => ({ version, date }))).toStrictEqual([
      { version: '0.3.0', date: '2026-12-01' },
      { version: '0.2.0', date: '2026-11-18' },
      { version: '0.1.0', date: '2026-11-15' },
    ]);
    expect(list[0]?.notes.map(clean)).toStrictEqual(['Do A.']);
  });

  test('template-release/AC-2: the order of the items follows the file name, also when the names are arranged differently', () => {
    const root = template({
      fragments: { 'z-last.md': fragment('added', ['Z.']), 'a-first.md': fragment('added', ['A.']) },
    });

    run(RELEASE_SCRIPT, ['0.2.1', '--date', '2026-12-01'], { cwd: root });

    expect(newSection(ORIGINAL, read(root, CHANGELOG))).toStrictEqual([
      '## [0.2.1] - 2026-12-01',
      '### Added',
      '- A.',
      '- Z.',
    ]);
  });

  test('template-release/AC-2: all five kinds come in the fixed order, without --date with the date of today', () => {
    const root = template({
      fragments: {
        'a-documentation.md': fragment('documentation', ['Doc.']),
        'b-removed.md': fragment('removed', ['Gone.']),
        'c-fixed.md': fragment('fixed', ['Solved.']),
        'd-changed.md': fragment('changed', ['Different.']),
        'e-added.md': fragment('added', ['Extra.']),
      },
    });

    const out = run(RELEASE_SCRIPT, ['0.2.1'], { cwd: root });

    expect(out.status, out.out).toBe(0);
    const section = newSection(ORIGINAL, read(root, CHANGELOG));
    expect(today().map((date) => `## [0.2.1] - ${date}`)).toContain(section[0]);
    expect(section.slice(1)).toStrictEqual([
      '### Added',
      '- Extra.',
      '### Changed',
      '- Different.',
      '### Fixed',
      '- Solved.',
      '### Removed',
      '- Gone.',
      '### Documentation',
      '- Doc.',
    ]);
  });

  test('template-release/AC-2: the script does not commit, tag or push; it changes only the list, the version and the fragments', () => {
    const root = template({ withGit: true });
    const commitsFor = git(root, 'rev-list', '--all', '--count');

    const out = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(0);
    expect(git(root, 'rev-list', '--all', '--count')).toBe(commitsFor);
    expect(git(root, 'tag')).toBe('');
    // `git()` trims the output, so the first porcelain line loses its leading space: compare line by line, trimmed.
    const status = git(root, 'status', '--porcelain')
      .split('\n')
      .map((line) => line.trim())
      .toSorted();
    expect(status).toStrictEqual([
      `D ${FRAGMENTS}/a.md`,
      `D ${FRAGMENTS}/b.md`,
      `D ${FRAGMENTS}/c.md`,
      `M ${CHANGELOG}`,
      `M ${VERSION_FILE}`,
    ]);
  });

  test('template-release/AC-2: the [Unreleased] block stays the sentence without a list item', () => {
    const root = template();

    run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(read(root, CHANGELOG)).toContain(`## [Unreleased]\n\n${UNRELEASED_SENTENCE}\n\n## [0.3.0] - 2026-12-01`);
  });

  test('template-release/AC-2: only a patch raise without a note is allowed', () => {
    const root = template({ fragments: { 'b.md': FRAGMENT_B } });

    const out = run(RELEASE_SCRIPT, ['0.2.1', '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(0);
    expect(read(root, VERSION_FILE)).toBe(versionText('0.2.1'));
  });

  test('template-release/AC-2: importing the script does nothing, not even with fragments in the worktree', () => {
    const root = template();
    const before = dirContent(root);

    const out = importModule(RELEASE_SCRIPT, root);

    expect(out.status, out.out).toBe(0);
    expect(dirContent(root)).toStrictEqual(before);
  });
});

// --- AC-3: refusing without changing anything ------------------------------------------------------------------------

const BROKEN = JSON.stringify({ maintenance: 'broken', template: { repository: 'acme/template' } });
const ONLY_NOTE = { 'a.md': FRAGMENT_A };

interface TestCase {
  name: string;
  version: string;
  setup: Setup;
  /** Text that must be in the message, or a pattern. */
  message: RegExp | string;
}

describe('template-release/AC-3: refusing with exit 1 and not a single file changed', () => {
  test.each<TestCase>([
    { name: 'no semver', version: 'abc', setup: {}, message: /version/i },
    { name: 'a version with only two parts', version: '0.3', setup: {}, message: /version/i },
    { name: 'a version with a prefix', version: 'v0.3.0', setup: {}, message: /version/i },
    { name: 'a version equal to TEMPLATE_VERSION', version: '0.2.0', setup: {}, message: /version/i },
    { name: 'a lower version', version: '0.1.9', setup: {}, message: /version/i },
    {
      name: 'only the patch number raised for a fragment with "When updating"',
      version: '0.2.1',
      setup: { fragments: ONLY_NOTE },
      message: /When updating/,
    },
    { name: 'no fragments', version: '0.3.0', setup: { fragments: {} }, message: /fragment/i },
    {
      name: 'a fragment with an unknown kind',
      version: '0.3.0',
      setup: { fragments: { 'broken.md': '---\nkind: new\n---\n\n- Something.\n' } },
      message: 'broken.md',
    },
    {
      name: 'a fragment without a list item',
      version: '0.3.0',
      setup: { fragments: { 'empty.md': '---\nkind: fixed\n---\n\nText.\n' } },
      message: 'empty.md',
    },
    {
      name: 'a fragment without front matter',
      version: '0.3.0',
      setup: { fragments: { 'bare.md': '- Something.\n' } },
      message: 'bare.md',
    },
    {
      name: 'run in an app (no maintenance)',
      version: '0.3.0',
      setup: { gates: GATES_APP },
      message: 'only in the template: .claude/gates.json has no maintenance (this is an app)',
    },
    {
      name: 'a maintenance with an invalid shape',
      version: '0.3.0',
      setup: { gates: BROKEN },
      message: maintenanceMessage('broken'),
    },
    // Taken over from the test of the removed `template:status` (old-app-route-removed, ADR 0133).
    {
      name: 'a gates.json that is no JSON',
      version: '0.3.0',
      setup: { gates: '{' },
      message: 'gates.json cannot be read',
    },
  ])('template-release/AC-3: $name', ({ version, setup, message }) => {
    const root = template(setup);
    const before = dirContent(root);

    const out = run(RELEASE_SCRIPT, [version, '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(1);
    expect(out.out).toContain('✗ template:release:');
    if (typeof message === 'string') expect(out.out).toContain(message);
    else expect(out.out).toMatch(message);
    expect(dirContent(root)).toStrictEqual(before);
  });

  test('template-release/AC-3: without a gates.json it refuses and does not take the directory for an app', () => {
    const root = template();
    rmSync(`${root}/.claude/gates.json`);

    const out = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(1);
    expect(out.out).toContain('gates.json cannot be read');
  });

  test('template-release/AC-3: a fragment directory with only a README counts as no fragments', () => {
    const root = template({ fragments: {} });
    expect(readdirSync(`${root}/${FRAGMENTS}`)).toStrictEqual(['README.md']);

    const out = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(out.status, out.out).toBe(1);
  });
});

// CHANGED (spec schaduwmodus-weg, owner approval 2026-12-20): schaduwmodus/AC-10 and AC-18 (the release refused a filled
// or broken .kit/schaduw.json) are gone with shadow mode; the release no longer reads that file.
describe('schaduwmodus-weg/AC-5: template:release does not read .kit/schaduw.json', () => {
  test.each([
    ['without the file', undefined],
    ['with a filled register', '[{"naam":"trial"}]\n'],
    ['with a register that is no JSON list', '{'],
  ])('schaduwmodus-weg/AC-5: %s the release goes through', (_name, content) => {
    const root = template();
    if (content !== undefined) write(root, { '.kit/schaduw.json': content });

    const by = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

    expect(by.status, by.out).toBe(0);
    expect(read(root, VERSION_FILE)).toBe(versionText('0.3.0'));
  });
});

const item = '\n- Something.\n';
const DUTCH_FRAGMENTS: readonly (readonly [word: string, text: string])[] = [
  ['soort:', `---\nsoort: fixed\n---\n${item}`],
  ['opgelost', `---\nkind: opgelost\n---\n${item}`],
  ['toegevoegd', `---\nkind: toegevoegd\n---\n${item}`],
  ['### Bij een update', `---\nkind: fixed\n---\n${item}\n### Bij een update\n${item}`],
];

describe('english-conversion-contract/AC-18: a Dutch fragment is refused', () => {
  test.each(DUTCH_FRAGMENTS)('english-conversion-contract/AC-18: %s is an error for check-docs', (word, text) => {
    expect(fragmentError('demo.md', text), `Dutch word ${word} passes`).not.toBeNull();
  });

  test.each(DUTCH_FRAGMENTS)(
    'english-conversion-contract/AC-18: with %s template:release writes nothing',
    (word, text) => {
      const root = template({ fragments: { 'demo.md': text } });
      const before = dirContent(root);

      const out = run(RELEASE_SCRIPT, ['0.3.0', '--date', '2026-12-01'], { cwd: root });

      expect(out.status, `Dutch word ${word} is released: ${out.out}`).toBe(1);
      expect(out.out).toContain('demo.md');
      expect(dirContent(root)).toStrictEqual(before);
    },
  );
});
