// Spec starter-release (ADR 0130): `pnpm starter:release <tag>` pushes one release branch to the starter and opens one PR.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { commit, git, write } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  commitOn,
  ghWrites,
  intercept,
  leftBehind,
  type Kit,
  KIT,
  newKit,
  PR_LINE,
  printed,
  readCard,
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

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

const posted = z.looseObject({ title: z.string(), head: z.string(), base: z.string(), body: z.string() });

describe('a released tag that the starter does not have', () => {
  test('starter-release/AC-1: pushes only the release branch with the assembly on main of the starter and opens one PR', () => {
    const kit = newKit();
    const main = revision(kit.starter, 'refs/heads/main');
    const before = refs(kit.starter).split('\n');
    const expected = starterCommit(kit, assembly(kit, revision(kit.kit, TAG), TAG), { parents: [main] });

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

describe('the birth card of the release', () => {
  test.each([
    { kind: 'a lightweight tag', annotated: false },
    { kind: 'an annotated tag', annotated: true },
  ])('app-knows-its-kit/AC-10: $kind on GitHub, not the local tag', ({ annotated }) => {
    const kit = newKit();
    const released = revision(kit.kit, `${TAG}^{commit}`);
    if (annotated) git(kit.kit, ['tag', '-f', '-a', '-m', 'release', TAG, released]);
    write(kit.work, 'README.md', 'only local\n');
    git(kit.work, ['tag', '-f', TAG, commit(kit.work, ['README.md'])]);

    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));

    const { tag, commit: of, starter } = readCard(git(kit.starter, ['show', `refs/heads/${BRANCH}:.kit/owned.json`]));
    // The fixture sends this repository to the bare one that got the push.
    expect({ tag, of, starter }).toStrictEqual({ tag: TAG, of: released, starter: STARTER });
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

/** A `gh` or `git` that prints secrets and then does `then` for a call with `when` in its arguments. */
function noisy(kit: Kit, name: 'gh' | 'git', script: { when: string; then: string }): void {
  intercept(kit, name, `case " $* " in\n  *"${script.when}"*)\n${NOISE}${script.then};;\nesac`);
}

/** Puts the release on `main` of the starter, as the owner does. */
function land(kit: Kit): string {
  release(kit, [TAG]);
  const sha = revision(kit.starter, `refs/heads/${BRANCH}`);
  setRef(kit.starter, 'refs/heads/main', sha);
  return sha;
}

function expectClean(result: ReturnType<typeof release>): void {
  const lines = `${result.stdout}${result.stderr}`;
  expect(lines.endsWith('\n') && lines.indexOf('\n') === lines.length - 1, lines).toBe(true);
  expect(Buffer.byteLength(lines)).toBeLessThanOrEqual(512);
  for (const leak of [SECRET, '@github.com/x', '"message"', '    at ']) expect(lines).not.toContain(leak);
}

/** The exit status and the line of each outcome: a case that does not reach its situation is red. */
const OUTCOMES: { kind: string; args: string[]; arrange: (kit: Kit) => void; status: number; line: RegExp }[] = [
  { kind: 'a PR', args: [TAG], arrange: () => {}, status: 0, line: /^PR #1 / },
  { kind: 'a trial', args: ['--trial', ''], arrange: () => {}, status: 0, line: /^trial of / },
  { kind: 'wrong arguments', args: [SECRET], arrange: () => {}, status: 1, line: /usage: / },
  {
    kind: 'a failing fetch',
    args: [TAG],
    arrange: (kit) => {
      noisy(kit, 'git', { when: ' fetch ', then: 'exit 128' });
    },
    status: 1,
    line: /cannot read BramLambertJansen\/template$/m,
  },
  {
    kind: 'a failing push',
    args: [TAG],
    arrange: (kit) => {
      noisy(kit, 'git', { when: ' push ', then: 'exit 1' });
    },
    status: 1,
    line: /the push of release\/template-v0\.5\.0 failed$/m,
  },
  {
    kind: 'a landed release while every git call prints',
    args: [TAG],
    arrange: (kit) => {
      land(kit);
      noisy(kit, 'git', { when: ' ', then: ':' });
    },
    status: 0,
    line: /landed as [0-9a-f]{40}, equal to the assembly/,
  },
  {
    kind: 'a tagged release while every git call prints',
    args: [TAG],
    arrange: (kit) => {
      setRef(kit.starter, `refs/tags/${TAG}`, land(kit));
      noisy(kit, 'git', { when: ' ', then: ':' });
    },
    status: 0,
    line: /is released: the tag in the starter is on main/,
  },
  {
    kind: 'an HTTP error of gh',
    args: [TAG],
    arrange: (kit) => {
      noisy(kit, 'gh', { when: 'pulls', then: "echo 'gh: boom (HTTP 500)' >&2; exit 1" });
    },
    status: 2,
    line: /GitHub 500 on GET repos\/\{repo\}\/pulls$/m,
  },
  {
    kind: 'a gh that fails without a status',
    args: [TAG],
    arrange: (kit) => {
      noisy(kit, 'gh', { when: 'api', then: 'exit 4' });
    },
    status: 2,
    line: /failed \(Error\)$/m,
  },
];

describe('the output', () => {
  test.each(OUTCOMES)('starter-release/AC-19: $kind gives one clean line', ({ args, arrange, status, line }) => {
    const kit = newKit();
    arrange(kit);
    const result = release(
      kit,
      args.map((word) => (word === '' ? revision(kit.kit, TAG) : word)),
    );
    expect(result.status).toBe(status);
    expect(`${result.stdout}${result.stderr}`).toMatch(line);
    expectClean(result);
  });

  test('starter-release/AC-19: an origin with credentials that cannot be read gives one clean line', () => {
    const kit = newKit();
    git(kit.work, ['config', 'remote.origin.url', `https://x-access-token:${SECRET}@github.com/${KIT}.git`]);
    const result = release(kit, [TAG]);
    expect([result.status, result.stderr]).toStrictEqual([1, `starter:release: cannot read ${KIT}\n`]);
    expectClean(result);
  });
});

test('starter-release/AC-12: an open PR of the branch on another base does not count', () => {
  const kit = newKit();
  const other = { number: 1, html_url: 'https://github.com/other', head: { ref: BRANCH }, base: { ref: 'develop' } };
  write(kit.base, 'pulls.json', JSON.stringify([other]));
  expect(release(kit, [TAG])).toStrictEqual(printed(`PR #2 https://github.com/${STARTER}/pull/2\n`));
  expect(ghWrites(kit)).toHaveLength(1);
});

test('starter-release/AC-13: a branch that cannot be read back after the push is not called another commit', () => {
  const kit = newKit();
  intercept(kit, 'gh', `case " $* " in *git/ref/heads/*) echo 'gh: Not Found (HTTP 404)' >&2; exit 1;; esac`);
  expect(release(kit, [TAG])).toStrictEqual(refused(`${BRANCH} is pushed but cannot be read back yet; run this again`));
  expect(ghWrites(kit)).toStrictEqual([]);
});

test('starter-release/AC-13: a branch that is read back with another commit gives no PR', () => {
  const kit = newKit();
  const asked = path.join(kit.base, 'asked');
  // The first read finds no branch, the read after the push another commit.
  const answer = `{"sha":"${'0'.repeat(40)}"}`;
  intercept(
    kit,
    'gh',
    `case " $* " in *git/ref/heads/*)
  if [ -e '${asked}' ]; then echo '${answer}'; exit 0; fi
  : > '${asked}';;
esac`,
  );
  const another = `${BRANCH} in the starter is another commit; the owner closes its PR and deletes the branch, then run this again`;
  expect(release(kit, [TAG])).toStrictEqual(refused(another));
  expect(pushes(kit)).toHaveLength(1);
  expect(ghWrites(kit)).toStrictEqual([]);
});

test('starter-release/AC-1: the temporary directory is gone after a release and after a refusal', () => {
  const kit = newKit();
  expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
  expect(release(kit, ['template-v9.9.9']).status).toBe(1);
  expect(leftBehind(kit)).toStrictEqual([]);
});

test('starter-release/AC-19: a temporary directory that cannot be removed does not replace the result', () => {
  const kit = newKit();
  const script = pathToFileURL(path.join(kit.work, 'scripts/kit/starter-release.mjs')).href;
  const code = `import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    fs.rmSync = () => { throw new Error('busy'); };
    syncBuiltinESMExports();
    const { release } = await import('${script}');
    process.stdout.write(release(['${TAG}']));`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: kit.work,
    env: kit.env,
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect([result.status, result.stdout]).toStrictEqual([0, PR_LINE.trimEnd()]);
  expect(leftBehind(kit)).toHaveLength(1);
});
