// Spec starter-release (ADR 0130): `pnpm starter:release --trial <sha>` compares a commit with the starter and writes
// nothing on GitHub or in the worktree.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { commit, git, write } from '../support/github-route-fixture.ts';
import {
  assembly,
  commitOn,
  ghCalls,
  KIT,
  intercept,
  newKit,
  readCard,
  refs,
  refused,
  release,
  removeKits,
  revision,
  setRef,
  snapshot,
  starterCommit,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

test('starter-release/AC-14: a trial of an untagged commit writes nothing and keeps the tree and the diff', () => {
  const kit = newKit();
  const sha = commitOn(kit, kit.kit, {
    parent: revision(kit.kit, 'refs/heads/main'),
    files: { 'README.md': 'the kit after the release\n' },
  });
  setRef(kit.kit, 'refs/heads/main', sha);
  expect(git(kit.kit, ['tag', '--points-at', sha])).toBe('');
  const main = revision(kit.starter, 'refs/heads/main');
  const expected = starterCommit(kit, assembly(kit, sha), { parents: [main] });
  const status = git(kit.starter, ['diff', '--no-renames', '--name-status', main, expected]).split('\n');
  const count = (letter: string) => status.filter((line) => line.startsWith(letter)).length;
  const before = [refs(kit.kit), refs(kit.starter), ...snapshot(kit.work)];

  const result = release(kit, ['--trial', sha]);

  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
  const found =
    /^trial of (\w+): (\d+) added, (\d+) changed, (\d+) deleted against the starter; tree (.+)\/tree, diff (.+)\/release\.diff\n$/.exec(
      result.stdout,
    );
  expect(found, result.stdout).not.toBeNull();
  const [, of = '', added, changed, deleted, dir = '', diffDir] = found ?? [];
  expect([of, added, changed, deleted]).toStrictEqual([
    sha,
    String(count('A')),
    String(count('M')),
    String(count('D')),
  ]);
  expect(diffDir).toBe(dir);
  expect([refs(kit.kit), refs(kit.starter), ...snapshot(kit.work)]).toStrictEqual(before);
  expect(ghCalls(kit)).toStrictEqual([]);

  expect(readFileSync(path.join(dir, 'tree/README.md'), 'utf8')).toBe('the kit after the release\n');
  expect(existsSync(path.join(dir, 'tree/run.sh'))).toBe(true);
  const diff = readFileSync(path.join(dir, 'release.diff'), 'utf8');
  // What git said during the fetch can hold a URL with credentials: it is not kept.
  expect(readdirSync(dir).sort()).toStrictEqual(['index', 'release.diff', 'source', 'tree']);
  // From the starter to the release: the direction shows in the file headers.
  const header = (file: string) => diff.split('diff --git ').find((part) => part.startsWith(`a/${file} `)) ?? '';
  expect(header('run.sh')).toContain('new file mode 100755');
  expect(header('old-file.txt')).toContain('deleted file mode');
  expect(header('README.md')).toContain('+the kit after the release');
});

test('app-knows-its-kit/AC-11: the card in the kept tree has no tag and the commit of the trial', () => {
  const kit = newKit();
  const sha = revision(kit.kit, 'refs/heads/main');
  const result = release(kit, ['--trial', sha]);
  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
  const tree = /; tree (.+), diff /.exec(result.stdout)?.[1] ?? '';
  const card = readCard(readFileSync(path.join(tree, '.kit/owned.json'), 'utf8'));
  expect([card.tag, card.commit]).toStrictEqual([null, sha]);
});

describe('a trial of a commit with another assembler', () => {
  const file = 'scripts/kit/starter-error.mjs';

  function changed(onMain: boolean) {
    const kit = newKit();
    const source = readFileSync(path.join(kit.work, file), 'utf8');
    const sha = commitOn(kit, kit.kit, {
      parent: revision(kit.kit, 'refs/heads/main'),
      files: { [file]: `${source}// changed\n` },
    });
    setRef(kit.kit, onMain ? 'refs/heads/main' : 'refs/heads/side', sha);
    return { kit, sha };
  }

  test('starter-release/AC-30: in the history of main', () => {
    const { kit, sha } = changed(true);
    expect(release(kit, ['--trial', sha])).toStrictEqual(
      refused(
        `${file} differs from ${sha}; run it in a worktree there: git fetch origin main, then git worktree add --detach <dir> ${sha}`,
      ),
    );
  });

  test('starter-release/AC-30: outside the history of main', () => {
    const { kit, sha } = changed(false);
    expect(release(kit, ['--trial', sha])).toStrictEqual(
      refused(
        `${file} differs from ${sha}, which is not on main: a trial is possible after landing; its tree alone: node scripts/kit/starter-assemble.mjs <dir> --trial in a checkout of it`,
      ),
    );
  });
});

test('starter-release/AC-32: a trial of a commit that is only local writes nothing and refuses', () => {
  const kit = newKit();
  write(kit.work, 'README.md', 'only local\n');
  const sha = commit(kit.work, ['README.md']);
  const before = [refs(kit.kit), refs(kit.starter)];
  expect(release(kit, ['--trial', sha])).toStrictEqual(refused(`${sha} is not a commit of ${KIT} on GitHub`));
  expect([refs(kit.kit), refs(kit.starter)]).toStrictEqual(before);
  expect(ghCalls(kit)).toStrictEqual([]);
});

test('starter-release/AC-31: a trial whose fetch of the commit fails for another reason says it cannot read', () => {
  const kit = newKit();
  const sha = revision(kit.kit, 'refs/heads/main');
  intercept(kit, 'git', `case " $* " in *" fetch "*" ${sha} ") echo 'fatal: unable to access' >&2; exit 128;; esac`);
  expect(release(kit, ['--trial', sha])).toStrictEqual(refused(`cannot read ${KIT}`));
  expect(ghCalls(kit)).toStrictEqual([]);
});
