// Spec starter-release (ADR 0129): what `pnpm starter:release` refuses, and that only the tag on GitHub counts.
import { afterAll, describe, expect, test, vi } from 'vitest';
import { commit, git, write } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  changelog,
  CHANGELOG_FILE,
  commitOn,
  ghCalls,
  ghWrites,
  gitCalls,
  type Kit,
  KIT,
  newKit,
  PR_LINE,
  printed,
  pushes,
  refs,
  refused,
  release,
  removeKits,
  revision,
  setRef,
  starterCommit,
  TAG,
  version,
  VERSION_FILE,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(removeKits);

const USAGE = 'usage: pnpm starter:release template-v<x.y.z> | --trial <40-character SHA>';
const ONLY_KIT = 'only in the kit, with its own origin';
const NEXT = 'template-v0.5.1';

/** The run ends with this line, the starter keeps every ref, and there is no push and no write through `gh`. */
function expectNoWrite(kit: Kit, args: readonly string[], line: string): void {
  const before = refs(kit.starter);
  expect(release(kit, args)).toStrictEqual(refused(line));
  expect(refs(kit.starter)).toBe(before);
  expect(pushes(kit)).toStrictEqual([]);
  expect(ghWrites(kit)).toStrictEqual([]);
}

/** A tag in the kit on a commit with these two versions, on `main` or beside it. */
function tagged(kit: Kit, given: { file: string; log: string; onMain: boolean }): void {
  const sha = commitOn(kit, kit.kit, {
    parent: revision(kit.kit, 'refs/heads/main'),
    files: { [VERSION_FILE]: version(given.file), [CHANGELOG_FILE]: changelog(given.log, '0.5.0', '0.4.0') },
  });
  setRef(kit.kit, given.onMain ? 'refs/heads/main' : 'refs/heads/side', sha);
  setRef(kit.kit, `refs/tags/${NEXT}`, sha);
}

describe('a tag that is no release', () => {
  test.each(['v0.5.0', 'template-v0.05.0', 'template-v0.5'])(
    'starter-release/AC-4: a tag of another form (%s)',
    (tag) => {
      const kit = newKit();
      setRef(kit.kit, `refs/tags/${tag}`, revision(kit.kit, TAG));
      expectNoWrite(kit, [tag], USAGE);
    },
  );

  test('starter-release/AC-4: no tag of that name on GitHub while there is one locally', () => {
    const kit = newKit();
    git(kit.work, ['tag', NEXT, 'HEAD']);
    expectNoWrite(kit, [NEXT], `${NEXT} is not a tag of ${KIT} on GitHub`);
  });

  test('starter-release/AC-4: a tag outside the history of main', () => {
    const kit = newKit();
    tagged(kit, { file: '0.5.1', log: '0.5.1', onMain: false });
    expectNoWrite(kit, [NEXT], `${NEXT} is not in the history of main`);
  });

  test('starter-release/AC-4: a tag without .kit/starter.json', () => {
    const kit = newKit();
    expectNoWrite(
      kit,
      ['template-v0.4.0'],
      'template-v0.4.0 has no starter; the first release with one comes after template-v0.4.0',
    );
  });

  test('starter-release/AC-4: a tag whose TEMPLATE_VERSION is another version', () => {
    const kit = newKit();
    tagged(kit, { file: '0.5.0', log: '0.5.1', onMain: true });
    expectNoWrite(
      kit,
      [NEXT],
      `${NEXT} is not a release: TEMPLATE_VERSION is 0.5.0, the newest release in the changelog 0.5.1`,
    );
  });

  test('starter-release/AC-4: a tag whose newest changelog release is another version', () => {
    const kit = newKit();
    tagged(kit, { file: '0.5.1', log: '0.5.0-none', onMain: true });
    expectNoWrite(
      kit,
      [NEXT],
      `${NEXT} is not a release: TEMPLATE_VERSION is 0.5.1, the newest release in the changelog 0.5.0`,
    );
  });
});

describe('a local tag', () => {
  test('starter-release/AC-5: releases the commit of the tag on GitHub, not that of the local tag', () => {
    const kit = newKit();
    const released = revision(kit.kit, TAG);
    write(kit.work, 'README.md', 'only local\n');
    git(kit.work, ['tag', '-f', TAG, commit(kit.work, ['README.md'])]);
    const main = revision(kit.starter, 'refs/heads/main');
    const expected = starterCommit(kit, assembly(kit, released), { parents: [main] });

    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    const pushed = revision(kit.starter, `refs/heads/${BRANCH}`);
    expect(revision(kit.starter, `${pushed}^{tree}`)).toBe(revision(kit.starter, `${expected}^{tree}`));
    expect(git(kit.starter, ['show', `${pushed}:README.md`])).toBe('the kit');
    expect(gitCalls(kit).some((line) => line.includes('app-starter'))).toBe(true);
  });
});

/** Nothing of the starter is fetched or pushed: no git call names it, `gh` is not called, and its refs stay. */
function expectStarterUntouched(kit: Kit, args: readonly string[], line: string): void {
  expectNoWrite(kit, args, line);
  expect(gitCalls(kit).filter((call) => call.includes('app-starter'))).toStrictEqual([]);
  expect(ghCalls(kit)).toStrictEqual([]);
}

describe('only the kit releases', () => {
  test('starter-release/AC-6: origin is another repository than the anchor names', () => {
    const kit = newKit();
    git(kit.work, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    expectStarterUntouched(kit, [TAG], ONLY_KIT);
  });

  test('starter-release/AC-6: the anchor names no repository (an app)', () => {
    const kit = newKit();
    const file = '.claude/gates.json';
    const gates = git(kit.work, ['show', `HEAD:${file}`]).replace(/"onderhoud": \{[^}]*\},/, '');
    expect(gates).not.toContain('"onderhoud": {');
    write(kit.work, file, gates);
    const app = commit(kit.work, [file]);
    git(kit.work, ['update-ref', 'refs/remotes/origin/main', app]);
    expectStarterUntouched(kit, [TAG], ONLY_KIT);
  });

  test('starter-release/AC-6: a second repository as extra argument', () => {
    const kit = newKit();
    expectStarterUntouched(kit, [TAG, 'other/widget'], USAGE);
  });
});
