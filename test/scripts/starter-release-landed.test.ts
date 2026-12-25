// Spec starter-release (ADR 0130): after the owner landed, the command gives the tag step only for exactly the assembly,
// and reads the tag in the starter back. None of these runs writes.
import { chmodSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { git, write } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  commitOn,
  ghWrites,
  type Kit,
  newKit,
  printed,
  pushes,
  refs,
  refused,
  release,
  removeKits,
  revision,
  setRef,
  STARTER,
  starterCommit,
  TAG,
  version,
  VERSION_FILE,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

const TAG_REF = `refs/tags/${TAG}`;
const link = (sha: string) => `https://github.com/${STARTER}/releases/new?tag=${TAG}&target=${sha}&title=${TAG}`;
const landedLine = (sha: string) => `${TAG} landed as ${sha}, equal to the assembly. The owner tags it: ${link(sha)}\n`;

/** A starter whose old `main` got one commit with the assembly of the tag, after `change` to its files. */
function landed(change: (dir: string) => void = () => {}) {
  const kit = newKit();
  const old = revision(kit.starter, 'refs/heads/main');
  const dir = assembly(kit, revision(kit.kit, TAG), TAG);
  change(dir);
  const sha = starterCommit(kit, dir, { parents: [old] });
  setRef(kit.starter, 'refs/heads/main', sha);
  return { kit, old, dir, sha };
}

function run(kit: Kit) {
  const before = refs(kit.starter);
  const result = release(kit, [TAG]);
  expect(refs(kit.starter)).toBe(before);
  expect(pushes(kit)).toStrictEqual([]);
  expect(ghWrites(kit)).toStrictEqual([]);
  return result;
}

describe('the tag is in the starter on main with the tree of the assembly', () => {
  const kinds = [
    { kind: 'a lightweight tag', annotated: false, movedOn: false },
    { kind: 'an annotated tag', annotated: true, movedOn: false },
    { kind: 'main has moved on', annotated: false, movedOn: true },
  ];
  test.each(kinds)('starter-release/AC-9: released, $kind', ({ annotated, movedOn }) => {
    const { kit, sha } = landed();
    if (annotated) git(kit.starter, ['tag', '-a', '-m', 'release', TAG, sha]);
    else setRef(kit.starter, TAG_REF, sha);
    if (movedOn) {
      const next = commitOn(kit, kit.starter, { parent: sha, files: { 'later.txt': 'later\n' } });
      setRef(kit.starter, 'refs/heads/main', next);
    }
    expect(run(kit)).toStrictEqual(
      printed(`${TAG} is released: the tag in the starter is on main (${sha}) and equal to the assembly\n`),
    );
  });
});

describe('main of the starter holds exactly the assembly', () => {
  test('starter-release/AC-10: landed by squash', () => {
    const { kit, sha } = landed();
    expect(run(kit)).toStrictEqual(printed(landedLine(sha)));
  });

  test('starter-release/AC-10: landed by a merge commit', () => {
    const { kit, old, dir, sha } = landed();
    const merged = starterCommit(kit, dir, { parents: [old, sha], message: 'merge release' });
    setRef(kit.starter, 'refs/heads/main', merged);
    expect(run(kit)).toStrictEqual(printed(landedLine(merged)));
  });
});

/** Exit 1 with exactly this line, so no link and no `tags it` anywhere in the output. */
function expectNoTagStep(kit: Kit, line: string): void {
  const result = run(kit);
  expect(result).toStrictEqual(refused(line));
  expectAbsent(`${result.stdout}${result.stderr}`, /releases\/new|tags it/, {
    recognizes: [link('0'), 'The owner tags it: <link>'],
  });
}

describe('main of the starter with another tree gives no tag step', () => {
  const trees: { kind: string; change: (dir: string) => void }[] = [
    {
      kind: 'one changed file',
      change: (dir) => {
        write(dir, 'README.md', 'edited by hand\n');
      },
    },
    {
      kind: 'one added file',
      change: (dir) => {
        write(dir, 'extra.txt', 'extra\n');
      },
    },
    {
      kind: 'one deleted file',
      change: (dir) => {
        rmSync(path.join(dir, 'README.md'));
      },
    },
    {
      kind: 'one file no longer executable',
      change: (dir) => {
        chmodSync(path.join(dir, 'run.sh'), 0o644);
      },
    },
  ];
  test.each(trees)('starter-release/AC-11: the version of the tag and $kind', ({ change }) => {
    const { kit } = landed(change);
    expectNoTagStep(
      kit,
      'main of the starter has 0.5.0 with another tree than the assembly (1 files); do not tag it: make a new release',
    );
  });

  const versions = [
    { kind: 'a higher version', text: version('0.6.0'), shown: '0.6.0' },
    { kind: 'an unreadable version', text: 'no version here\n', shown: 'unreadable' },
  ];
  test.each(versions)('starter-release/AC-11: $kind on main', ({ text, shown }) => {
    const { kit } = landed((dir) => {
      write(dir, VERSION_FILE, text);
    });
    expectNoTagStep(kit, `main of the starter has version ${shown}; an older release does not go over it`);
  });
});

describe('a tag in the starter that does not stand as released', () => {
  test('starter-release/AC-28: on a commit of main with another tree than the assembly', () => {
    const kit = newKit();
    setRef(kit.starter, TAG_REF, revision(kit.starter, 'refs/heads/main'));
    expect(run(kit)).toStrictEqual(
      refused(
        `${TAG} in the starter holds another tree than the assembly; a release tag never moves: make a new release`,
      ),
    );
  });

  test('starter-release/AC-29: on the commit of the release branch while main got the same tree by squash', () => {
    const { kit, old, dir } = landed();
    const branch = starterCommit(kit, dir, { parents: [old], message: `chore: release ${TAG}` });
    setRef(kit.starter, `refs/heads/${BRANCH}`, branch);
    setRef(kit.starter, TAG_REF, branch);
    expect(revision(kit.starter, `${branch}^{tree}`)).toBe(revision(kit.starter, 'refs/heads/main^{tree}'));
    expect(run(kit)).toStrictEqual(
      refused(
        `${TAG} in the starter is on ${branch}, which is not in the history of its main; a release tag never moves: make a new release`,
      ),
    );
  });
});

/** Puts the kit tag on a next commit of `main` with the same files. */
function moveKitTag(kit: Kit): void {
  const next = commitOn(kit, kit.kit, { parent: revision(kit.kit, 'refs/heads/main'), files: {} });
  setRef(kit.kit, 'refs/heads/main', next);
  setRef(kit.kit, TAG_REF, next);
  expect(revision(kit.kit, `${next}^{tree}`)).toBe(revision(kit.kit, `${next}~1^{tree}`));
}

describe('the kit tag moves to another commit with the same files', () => {
  test('app-knows-its-kit/AC-25: after the tag in the starter, the release is refused as another tree', () => {
    const { kit, sha } = landed();
    setRef(kit.starter, TAG_REF, sha);
    moveKitTag(kit);
    expect(run(kit)).toStrictEqual(
      refused(
        `${TAG} in the starter holds another tree than the assembly; a release tag never moves: make a new release`,
      ),
    );
  });

  test('app-knows-its-kit/AC-26: after landing and before the tag in the starter, there is no tag step', () => {
    const { kit } = landed();
    moveKitTag(kit);
    expectNoTagStep(
      kit,
      'main of the starter has 0.5.0 with another tree than the assembly (1 files); do not tag it: make a new release',
    );
  });
});

test('starter-release/AC-28: a tag on a tree is there, with the assembly on main', () => {
  const { kit, sha } = landed();
  setRef(kit.starter, TAG_REF, revision(kit.starter, `${sha}^{tree}`));
  expect(run(kit)).toStrictEqual(
    refused(
      `${TAG} in the starter holds another tree than the assembly; a release tag never moves: make a new release`,
    ),
  );
});
