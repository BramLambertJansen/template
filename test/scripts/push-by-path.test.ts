import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { byPathTests } from '../../scripts/kit/push-by-path.mjs';

// Spec push-gate-by-path (ticket 76): the tests that read a changed file by its path.
// REMOVED with owner approval (ADR 0132, 27 December 2026): AC-2, AC-3, AC-5, AC-6, AC-12 and AC-18, the rules that chose
// the part tests of the translation and the rulebook test.
// CHANGED (english-part-tests-retired, ADR 0132, R-TEST-02): no rule reads a fixture any more, so nothing can be
// unreadable and byPathTests returns the sorted list itself.
const CLASSES = 'test/scripts/starter-classes.test.ts';
const TOOLBOX = 'src/web/features/design-system/toolbox.test.tsx';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

/** A small repo with every test that a rule can choose, or without them. */
function fakeRepo(extra: Readonly<Record<string, string>> = {}, tests = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'push-by-path-'));
  dirs.push(root);
  if (tests) write(root, { [CLASSES]: '', [TOOLBOX]: '', 'test/docs/other.test.ts': '' });
  write(root, extra);
  return root;
}

/** byPathTests for changed paths; `added` are the ones among them that are new. */
const list = (root: string, changed: readonly string[], added: readonly string[] = []) =>
  byPathTests(root, { changed, added });

describe('by-path rule 1: an added path', () => {
  test('push-gate-by-path/AC-1: an added path chooses starter-classes, changed or deleted paths do not', () => {
    const root = fakeRepo({ 'src/changed.ts': '' });

    expect(list(root, ['src/new.ts'], ['src/new.ts'])).toStrictEqual([CLASSES]);
    expect(list(root, ['src/changed.ts', 'src/deleted.ts'])).toStrictEqual([]);
  });
});

describe('by-path rule 4: the toolbox', () => {
  test.each(['src/core/web/ui/lonely.tsx', 'src/web/ui/lonely.tsx'])(
    'push-gate-by-path/AC-7: a new component %s that nothing imports chooses the toolbox test',
    (file) => {
      const root = fakeRepo({ [file]: 'export function Lonely() { return null; }\n' });

      // Both rules, in one sorted list without duplicates.
      expect(list(root, [file, file], [file])).toStrictEqual([TOOLBOX, CLASSES]);
    },
  );

  test.each(['src/core/web/ui/toast.test.tsx', 'src/web/ui/index.test.tsx'])(
    'push-gate-by-path/AC-7: a changed test %s does not choose the toolbox test',
    (file) => {
      expect(list(fakeRepo(), [file])).toStrictEqual([]);
    },
  );
});

describe('by-path without the tests', () => {
  test('push-gate-by-path/AC-8: without the test files of the rules nothing is chosen and there is no fallback', () => {
    const changed = ['src/in-files.ts', 'guides/x.md', 'CHANGELOG.md', 'src/web/ui/new.tsx'];

    expect(list(fakeRepo({}, false), changed, ['src/web/ui/new.tsx'])).toStrictEqual([]);
    // With every test present, a changed source or doc that no rule matches chooses nothing either.
    expect(list(fakeRepo(), ['src/in-files.ts', 'guides/x.md', 'CHANGELOG.md'])).toStrictEqual([]);
  });
});
