import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';

// Lesson #837: a PR added a line to an already released section `## [x.y.z]` in docs/template-changelog.md instead of
// a fragment in docs/template-changelog.d/; `template:release` takes only fragments, so the change reached no release
// at all. A released section must stay unchanged against the merge base with origin/main.
const FILE = 'docs/template-changelog.md';
const WAY_OUT = 'docs/template-changelog.d/';
const KEY = 'docs:changelog-retention:';

const INTRODUCTION = '# Changelog\n\nAlle wijzigingen van de template.\n\n';
const UNRELEASED = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n\n';
const S010 = '## [0.1.0] - 2026-11-15\n\n### Toegevoegd\n\n- eerste feature\n\n';
const S001 = '## [0.0.1] - 2026-11-01\n\n### Toegevoegd\n\n- allereerste\n';
const changelog = (...parts: string[]) => parts.join('');
const BASE = changelog(INTRODUCTION, UNRELEASED, S010, S001);

const dirs: string[] = [];
afterEach(() => {
  for (const map of dirs.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const out = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
  });
  expect(out.status, out.stderr.toString()).toBe(0);
}

function write(root: string, name: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), content);
}

/** A fixture repo with a base commit that is origin/main; after that the test can make changes. */
function repo(files: Record<string, string>, withOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'changelog-behoud-'));
  dirs.push(root);
  git(root, 'init', '-q');
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  if (withOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
}

async function preservation(root: string) {
  const all = await docsShrink(root);
  return all.filter(({ key }) => key.startsWith(KEY));
}

const keys = async (root: string) => (await preservation(root)).map(({ key }) => key);

describe('docs:changelog-retention: a changed released section is a violation', () => {
  test('committed change in a line of section 0.1.0: key with version', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- eerste feature, aangevuld'));
    commit(root);

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('an uncommitted change in the worktree counts too', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- eerste feature, aangevuld'));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('a changed date in the heading line counts', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('## [0.1.0] - 2026-11-15', '## [0.1.0] - 2026-11-16'));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('a vanished section counts', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, changelog(INTRODUCTION, UNRELEASED, S001));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('two changed sections each give their own key', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast').replace('- allereerste', '- ook aangepast'));

    expect((await keys(root)).sort()).toStrictEqual([`${KEY}0.0.1`, `${KEY}0.1.0`]);
  });

  test('a removed changelog in the worktree: every released section of the base is gone', async () => {
    const root = repo({ [FILE]: BASE });
    rmSync(path.join(root, FILE));

    expect((await keys(root)).sort()).toStrictEqual([`${KEY}0.0.1`, `${KEY}0.1.0`]);
  });

  test('the message names the path, the version and the way out: a fragment in docs/template-changelog.d/', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast'));
    const notice = (await preservation(root)).map(({ message }) => message).join('\n');

    expect(notice).toContain(FILE);
    expect(notice).toContain('0.1.0');
    expect(notice).toContain(WAY_OUT);
  });
});

describe('docs:changelog-retention: no violation', () => {
  test('a new section [0.2.0] inserted above, 0.1.0 byte-equal (what template:release does)', async () => {
    const root = repo({ [FILE]: BASE });
    const fresh = '## [0.2.0] - 2026-11-20\n\n### Toegevoegd\n\n- tweede feature\n\n';
    write(root, FILE, changelog(INTRODUCTION, UNRELEASED, fresh, S010, S001));
    commit(root);

    expect(await keys(root)).toStrictEqual([]);
  });

  test('a change only in the introduction and under [Unreleased]', async () => {
    const root = repo({ [FILE]: BASE });
    const introduction = '# Changelog\n\nAlle wijzigingen van de template, aangevuld.\n\n';
    const unreleased = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n- en nog iets\n\n';
    write(root, FILE, changelog(introduction, unreleased, S010, S001));

    expect(await keys(root)).toStrictEqual([]);
  });

  test('extra blank lines at the end of a section do not count', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, `${BASE}\n\n`);

    expect(await keys(root)).toStrictEqual([]);
  });

  test('no merge-base (no origin/main): nothing from this check', async () => {
    const root = repo({ [FILE]: BASE }, false);
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast'));

    expect(await keys(root)).toStrictEqual([]);
  });

  test('the file is missing on the base', async () => {
    const root = repo({ 'docs/ander.md': 'a\n' });
    write(root, FILE, BASE);
    commit(root);

    expect(await keys(root)).toStrictEqual([]);
  });
});

const DUTCH_PROSE = 'De gate controleert nu elke wijziging in de map sinds versie 2.';
const DUTCH_ITEM = '- Een regel voor alle nieuwe bestanden in het project.';
const DUTCH_RELEASE = `## [0.1.0] - 2026-11-15\n\n### Toegevoegd\n\n${DUTCH_PROSE}\n\n${DUTCH_ITEM}\n\n`;
const released = (section: string) => changelog(INTRODUCTION, UNRELEASED, section, S001);

describe('english-conversion-contract/AC-14: a released section does not change at all', () => {
  test.each([
    [
      'a faithful translation of the Dutch prose',
      DUTCH_RELEASE.replace(DUTCH_PROSE, 'The gate now checks every change in the folder since version 2.'),
    ],
    ['one translated list item', DUTCH_RELEASE.replace(DUTCH_ITEM, '- A rule for all the new files in the project.')],
    ['a translated sub-heading', DUTCH_RELEASE.replace('### Toegevoegd', '### Added')],
  ])('english-conversion-contract/AC-14: %s in [0.1.0] is red', async (_case, section) => {
    const root = repo({ [FILE]: released(DUTCH_RELEASE) });
    write(root, FILE, released(section));
    commit(root);

    const messages = (await docsShrink(root)).map(({ message: text }) => text);

    expect(
      messages.filter((text) => text.includes('the released section [0.1.0]')),
      'translated released section [0.1.0] passes',
    ).toHaveLength(1);
  });
});
