// Spec starter-release (ADR 0129): `pnpm starter:release --trial <sha>` compares a commit with the starter and writes
// nothing on GitHub or in the worktree.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { git } from '../support/github-route-fixture.ts';
import {
  assembly,
  commitOn,
  ghCalls,
  newKit,
  refs,
  release,
  removeKits,
  revision,
  setRef,
  snapshot,
  starterCommit,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000 });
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
  for (const file of ['run.sh', 'README.md', 'old-file.txt']) expect(diff).toContain(file);
});
