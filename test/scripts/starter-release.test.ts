// Spec starter-release (ADR 0129): `pnpm starter:release <tag>` pushes one release branch to the starter and opens one PR.
import { renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { git } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  commitOn,
  executable,
  ghWrites,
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
  STARTER,
  starterCommit,
  TAG,
  version,
  VERSION_FILE,
  changelog,
  CHANGELOG_FILE,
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

/** Tags `template-v0.5.1` on `main` of the kit with these extra files. */
function nextRelease(kit: Kit, files: Readonly<Record<string, string>> = {}): string {
  const sha = commitOn(kit, kit.kit, {
    parent: revision(kit.kit, 'refs/heads/main'),
    files: { [VERSION_FILE]: version('0.5.1'), [CHANGELOG_FILE]: changelog('0.5.1', '0.5.0', '0.4.0'), ...files },
  });
  setRef(kit.kit, 'refs/heads/main', sha);
  setRef(kit.kit, 'refs/tags/template-v0.5.1', sha);
  return 'template-v0.5.1';
}

const body = (kit: Kit): string => posted.parse(JSON.parse(ghWrites(kit)[0]?.input ?? 'null')).body;

describe('the content of the release', () => {
  test('starter-release/AC-2: a file of the starter that is not in the assembly goes, and is listed under Deleted', () => {
    const kit = newKit();
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    expect(git(kit.starter, ['ls-tree', '-r', '--name-only', `refs/heads/${BRANCH}`]).split('\n')).not.toContain(
      'old-file.txt',
    );
    expect(body(kit)).toContain('1 deleted.');
    expect(body(kit)).toContain('Deleted:\n```\nold-file.txt\n```\n');
  });

  test('starter-release/AC-3: an assembled file that the assembled .gitignore ignores is in the pushed tree', () => {
    const kit = newKit();
    const manifest = { files: ['.gitignore', 'run.sh', VERSION_FILE], classes: { kit: ['**'] } };
    const tag = nextRelease(kit, { '.kit/starter.json': JSON.stringify(manifest), '.gitignore': 'run.sh\n.kit/\n' });
    expect(release(kit, [tag])).toStrictEqual(printed(PR_LINE));
    const pushed = git(kit.starter, ['ls-tree', '-r', '--name-only', `refs/heads/release/${tag}`]).split('\n');
    expect(pushed).toEqual(expect.arrayContaining(['run.sh', '.kit/release-notes.md']));
  });
});

describe('a second run before landing', () => {
  test('starter-release/AC-12: pushes nothing, opens no second PR and prints the open one', () => {
    const kit = newKit();
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    expect(pushes(kit)).toHaveLength(1);
    expect(ghWrites(kit)).toHaveLength(1);
  });

  test('starter-release/AC-12: opens the PR for a branch that has none', () => {
    const kit = newKit();
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    rmSync(path.join(kit.base, 'pulls.json'));
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    expect(pushes(kit)).toHaveLength(1);
    expect(ghWrites(kit)).toHaveLength(2);
  });
});

const SECRET = 'ghp_secretvalue';
const NOISE = `echo 'fatal: https://x-access-token:${SECRET}@github.com/x {"message":"body"}' >&2\necho '    at main (x.js:1:1)' >&2\n`;

/** A `gh` or `git` on PATH that prints secrets; `real` runs for every call that the case does not break. */
function noisy(kit: Kit, name: 'gh' | 'git', script: { when: string; then: string }): void {
  const file = path.join(kit.base, 'bin', name);
  const real = `${file}.real`;
  renameSync(file, real);
  executable(
    file,
    `#!/bin/sh\ncase " $* " in\n  *"${script.when}"*)\n${NOISE}${script.then};;\nesac\nexec '${real}' "$@"\n`,
  );
}

function expectClean(result: ReturnType<typeof release>): void {
  const lines = `${result.stdout}${result.stderr}`;
  expect(lines.endsWith('\n') && lines.indexOf('\n') === lines.length - 1, lines).toBe(true);
  expect(Buffer.byteLength(lines)).toBeLessThanOrEqual(512);
  for (const leak of [SECRET, '@github.com/x', '"message"', '    at ']) expect(lines).not.toContain(leak);
}

describe('the output', () => {
  const cases: { kind: string; args: string[]; arrange: (kit: Kit) => void }[] = [
    { kind: 'a PR', args: [TAG], arrange: () => {} },
    { kind: 'a trial', args: ['--trial', ''], arrange: () => {} },
    { kind: 'wrong arguments', args: [SECRET], arrange: () => {} },
    {
      kind: 'a failing fetch',
      args: [TAG],
      arrange: (kit) => {
        noisy(kit, 'git', { when: ' fetch ', then: 'exit 128' });
      },
    },
    {
      kind: 'a failing push',
      args: [TAG],
      arrange: (kit) => {
        noisy(kit, 'git', { when: ' push ', then: 'exit 1' });
      },
    },
    {
      kind: 'an HTTP error of gh',
      args: [TAG],
      arrange: (kit) => {
        noisy(kit, 'gh', { when: 'pulls', then: "echo 'gh: boom (HTTP 500)' >&2; exit 1" });
      },
    },
    {
      kind: 'a gh that fails without a status',
      args: [TAG],
      arrange: (kit) => {
        noisy(kit, 'gh', { when: 'api', then: 'exit 4' });
      },
    },
  ];
  test.each(cases)('starter-release/AC-19: $kind gives one clean line', ({ args, arrange }) => {
    const kit = newKit();
    arrange(kit);
    const given = args.map((word) => (word === '' ? revision(kit.kit, TAG) : word));
    expectClean(release(kit, given));
  });

  test('starter-release/AC-19: an origin with credentials that cannot be read gives one clean line', () => {
    const kit = newKit();
    git(kit.work, ['config', 'remote.origin.url', `https://x-access-token:${SECRET}@github.com/${KIT}.git`]);
    const result = release(kit, [TAG]);
    expect(result.status).toBe(1);
    expectClean(result);
  });
});
