// Spec starter-release (ADR 0129): `pnpm starter:release <tag>` pushes one release branch to the starter and opens one PR.
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { git } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  commitOn,
  ghWrites,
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
  STARTER,
  starterCommit,
  TAG,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(removeKits);

const posted = z.looseObject({ title: z.string(), head: z.string(), base: z.string(), body: z.string() });

describe('a released tag that the starter does not have', () => {
  test('starter-release/AC-1: pushes only the release branch with the assembly on main of the starter and opens one PR', () => {
    const kit = newKit();
    const main = revision(kit.starter, 'refs/heads/main');
    const before = refs(kit.starter).split('\n');
    const expected = starterCommit(kit, assembly(kit, revision(kit.kit, TAG)), { parents: [main] });

    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));

    const pushed = revision(kit.starter, `refs/heads/${BRANCH}`);
    expect(refs(kit.starter).split('\n').sort()).toStrictEqual([...before, `${pushed} refs/heads/${BRANCH}`].sort());
    expect(git(kit.starter, ['log', '-1', '--format=%P', pushed])).toBe(main);
    expect(revision(kit.starter, `${pushed}^{tree}`)).toBe(revision(kit.starter, `${expected}^{tree}`));
    expect(git(kit.starter, ['ls-tree', pushed, 'run.sh'])).toMatch(/^100755 /);

    expect(pushes(kit)).toHaveLength(1);
    const words = (pushes(kit)[0] ?? '').split(' ');
    expect(words.filter((word) => /^(?:-f$|--force|--mirror|--delete|\+)/.test(word))).toStrictEqual([]);
    expect(words).toContain(`${pushed}:refs/heads/${BRANCH}`);

    const writes = ghWrites(kit);
    expect(writes.map((call) => `${call.method} ${call.endpoint}`)).toStrictEqual([`POST repos/${STARTER}/pulls`]);
    const pull = posted.parse(JSON.parse(writes[0]?.input ?? 'null'));
    expect([pull.title, pull.head, pull.base]).toStrictEqual([`chore: release ${TAG}`, BRANCH, 'main']);
  });
});

describe('a release branch with another commit', () => {
  test('starter-release/AC-13: keeps that commit, opens no PR and refuses', () => {
    const kit = newKit();
    const main = revision(kit.starter, 'refs/heads/main');
    const other = commitOn(kit, kit.starter, { parent: main, files: { 'README.md': 'someone else\n' } });
    setRef(kit.starter, `refs/heads/${BRANCH}`, other);
    const before = refs(kit.starter);

    expect(release(kit, [TAG])).toStrictEqual(
      refused(
        `${BRANCH} in the starter is another commit; the owner closes its PR and deletes the branch, then run this again`,
      ),
    );
    expect(refs(kit.starter)).toBe(before);
    expect(ghWrites(kit)).toStrictEqual([]);
  });
});
