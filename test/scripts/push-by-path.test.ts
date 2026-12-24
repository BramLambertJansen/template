import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { byPathTests } from '../../scripts/kit/push-by-path.mjs';

// Spec push-gate-by-path (ticket 76): the tests that read a changed file by its path, chosen from the fixtures.
const REPO = path.join(import.meta.dirname, '../..');
const FIXTURES = 'test/scripts/fixtures/english-conversion';
const CLASSES = 'test/scripts/starter-classes.test.ts';
const RULEBOOK = 'test/docs/rulebook-english.test.ts';
const DOCS = ['test/docs/english-docs-a.test.ts', 'test/docs/english-docs-b.test.ts', RULEBOOK];
const TOOLBOX = 'src/web/features/design-system/toolbox.test.tsx';
const strings = (letter: string): string => `test/scripts/english-strings-${letter}.test.ts`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The strings fixtures in their real shape: one part per list, one that names nothing, and the v and z extras. */
const PARTS: Readonly<Record<string, unknown>> = {
  d: { part: 'd', files: ['src/in-files.ts'], kept: [], deferred: [] },
  e: { part: 'e', files: [], kept: [{ file: 'src/in-kept.ts', text: 'volg', class: 'parsed-dutch' }] },
  f: { part: 'f', files: [], deferred: [{ file: 'src/in-deferred.ts', reason: 'r', ac: { ns: 'x', ac: 1 } }] },
  i: { part: 'i', files: [], removed: [{ file: 'src/in-removed.ts', reason: 'r' }] },
  v: { part: 'v', files: [] },
  z: { part: 'z', files: [] },
};

function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

/** The fixtures that rules 2 and 3 read, without any of the tests. */
function fixtures(): Record<string, string> {
  const files: Record<string, string> = {
    [`${FIXTURES}/strings/v-doctor.json`]: '{}',
    [`${FIXTURES}/strings/z-form-en.yml`]: 'name: x\n',
    [`${FIXTURES}/rulebook/verbatim/guides__x.md.json`]: '{ "units": [] }',
    [`${FIXTURES}/rulebook/verbatim/.claude__agents__reviewer.md.json`]: '{ "units": [] }',
  };
  for (const [letter, part] of Object.entries(PARTS))
    files[`${FIXTURES}/strings/${letter}.json`] = JSON.stringify(part);
  return files;
}

/** A small repo with the fixtures and every test that a rule can choose. */
function fakeRepo(extra: Readonly<Record<string, string>> = {}, tests = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'push-by-path-'));
  dirs.push(root);
  write(root, fixtures());
  const all = [CLASSES, ...DOCS, 'test/docs/other.test.ts', TOOLBOX, ...Object.keys(PARTS).map(strings)];
  if (tests) write(root, Object.fromEntries(all.map((file) => [file, ''])));
  write(root, extra);
  return root;
}

/** byPathTests for changed paths; `added` are the ones among them that are new. */
function choose(root: string, changed: readonly string[], added: readonly string[] = []) {
  expect(() => byPathTests(root, { changed, added })).not.toThrow();
  return byPathTests(root, { changed, added });
}

const chosen = (root: string, changed: readonly string[], added: readonly string[] = []): string[] =>
  choose(root, changed, added).tests ?? [];
const stringsTests = (tests: readonly string[]): string[] => tests.filter((file) => file.includes('english-strings-'));
const docTests = (tests: readonly string[]): string[] => tests.filter((file) => file.startsWith('test/docs/'));

describe('by-path rule 1: an added path', () => {
  test('push-gate-by-path/AC-1: an added path chooses starter-classes, changed or deleted paths do not', () => {
    const root = fakeRepo({ 'src/changed.ts': '' });

    expect(chosen(root, ['src/new.ts'], ['src/new.ts'])).toContain(CLASSES);
    expect(chosen(root, ['src/changed.ts', 'src/deleted.ts'])).not.toContain(CLASSES);
  });
});

describe('by-path rule 2: the strings parts', () => {
  test.each([
    ['files', 'src/in-files.ts', 'd'],
    ['kept', 'src/in-kept.ts', 'e'],
    ['deferred', 'src/in-deferred.ts', 'f'],
    ['removed', 'src/in-removed.ts', 'i'],
  ])('push-gate-by-path/AC-2: a path named in %s chooses only the part of that fixture', (_list, changed, letter) => {
    expect(stringsTests(chosen(fakeRepo(), [changed]))).toStrictEqual([strings(letter)]);
  });

  test.each([
    ['d.json', 'd'],
    ['v-doctor.json', 'v'],
    ['z-form-en.yml', 'z'],
  ])('push-gate-by-path/AC-3: a changed fixture strings/%s chooses its part', (name, letter) => {
    expect(stringsTests(chosen(fakeRepo(), [`${FIXTURES}/strings/${name}`]))).toStrictEqual([strings(letter)]);
  });
});

describe('by-path rule 3: the guarded docs', () => {
  test.each([
    ['a changed path with a verbatim file', 'guides/x.md', true],
    ['a deleted path with a verbatim file', 'guides/x.md', false],
    ['a changed dot path with a verbatim file', '.claude/agents/reviewer.md', true],
  ])('push-gate-by-path/AC-5: %s chooses the rulebook test and all english-docs tests', (_name, changed, exists) => {
    const root = fakeRepo(exists ? { [changed]: 'text' } : {});

    expect(docTests(chosen(root, [changed]))).toStrictEqual(DOCS);
  });

  test.each([
    `${FIXTURES}/rulebook/deel-a/base.json`,
    `${FIXTURES}/docs/deel-s/base.json`,
    'docs/roadmap-archief.md',
    'CHANGELOG.md',
  ])('push-gate-by-path/AC-6: a changed %s chooses the same set', (changed) => {
    expect(docTests(chosen(fakeRepo(), [changed]))).toStrictEqual(DOCS);
  });
});

describe('by-path rule 4: the toolbox', () => {
  test.each(['src/core/web/ui/lonely.tsx', 'src/web/ui/lonely.tsx'])(
    'push-gate-by-path/AC-7: a new component %s that nothing imports chooses the toolbox test',
    (file) => {
      const root = fakeRepo({ [file]: 'export function Lonely() { return null; }\n' });

      expect(chosen(root, [file], [file])).toContain(TOOLBOX);
    },
  );

  test.each(['src/core/web/ui/toast.test.tsx', 'src/web/ui/index.test.tsx'])(
    'push-gate-by-path/AC-7: a changed test %s does not choose the toolbox test',
    (file) => {
      expect(chosen(fakeRepo(), [file])).not.toContain(TOOLBOX);
    },
  );
});

describe('by-path without the tests, and unreadable fixtures', () => {
  test('push-gate-by-path/AC-8: without the test files of rules 1 to 4 nothing is chosen and there is no fallback', () => {
    const changed = ['src/in-files.ts', 'src/in-kept.ts', 'guides/x.md', 'CHANGELOG.md', 'src/web/ui/new.tsx'];
    const root = fakeRepo({}, false);

    expect(choose(root, changed, ['src/web/ui/new.tsx'])).toStrictEqual({ tests: [], fout: null });
  });

  test.each([
    ['no files list', {}],
    ['files that is no list', { files: 'src/a.ts' }],
    ['a files entry that is no text', { files: [1] }],
    ['a kept entry without file', { files: [], kept: [{ text: 'x' }] }],
    ['a deferred entry without file', { files: [], deferred: [{ reason: 'r' }] }],
    ['a removed entry with a file that is no text', { files: [], removed: [{ file: 1 }] }],
  ])('push-gate-by-path/AC-12: a fixture with %s is unreadable', (_name, part) => {
    const root = fakeRepo({ [`${FIXTURES}/strings/d.json`]: JSON.stringify(part) });

    const result = choose(root, ['src/unrelated.ts']);

    expect(result.tests).toBeNull();
    expect(result.fout).toMatch(/strings\/d\.json is unreadable$/);
  });

  test('push-gate-by-path/AC-12: a fixture without kept, deferred and removed is valid', () => {
    const root = fakeRepo({ [`${FIXTURES}/strings/d.json`]: '{ "files": ["src/a.ts"] }' });

    expect(choose(root, ['src/a.ts'])).toMatchObject({ fout: null, tests: [strings('d')] });
  });

  test('push-gate-by-path/AC-18: the fixtures of this repository are all readable', () => {
    const changed = ['src/core/web/ui/toast.tsx', 'AGENTS.md', 'scripts/kit/bijhalen.mjs'];

    expect(choose(REPO, changed).fout).toBeNull();
  });
});
