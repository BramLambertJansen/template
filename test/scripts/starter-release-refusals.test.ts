// Spec starter-release (ADR 0130): what `pnpm starter:release` refuses, and that only the tag on GitHub counts.
import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { ASSEMBLER_FILES } from '../../scripts/kit/starter-release.mjs';
import { commit, git, write } from '../support/github-route-fixture.ts';
import {
  assembly,
  BRANCH,
  changelog,
  CHANGELOG_FILE,
  commitOn,
  executable,
  ghCalls,
  ghWrites,
  gitCalls,
  intercept,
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
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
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
    const expected = starterCommit(kit, assembly(kit, released, TAG), { parents: [main] });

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
    const gates = git(kit.work, ['show', `HEAD:${file}`]).replace(/"maintenance": \{[^}]*\},/, '');
    expect(gates).not.toContain('"maintenance": {');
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

/** `template-v0.5.1` on `main` of the kit with these extra files. */
function next(kit: Kit, files: Readonly<Record<string, string>>): string {
  const sha = commitOn(kit, kit.kit, {
    parent: revision(kit.kit, 'refs/heads/main'),
    files: { [VERSION_FILE]: version('0.5.1'), [CHANGELOG_FILE]: changelog('0.5.1', '0.5.0', '0.4.0'), ...files },
  });
  setRef(kit.kit, 'refs/heads/main', sha);
  setRef(kit.kit, `refs/tags/${NEXT}`, sha);
  return sha;
}

test('starter-release/AC-7: another assembler at the tag refuses with the SHA from GitHub, not of the local tag', () => {
  const kit = newKit();
  const file = 'scripts/kit/starter-error.mjs';
  const source = readFileSync(path.join(kit.work, file), 'utf8');
  const sha = next(kit, { [file]: `${source}// changed\n` });
  git(kit.work, ['tag', NEXT, 'HEAD']);
  expect(revision(path.join(kit.work, '.git'), NEXT)).not.toBe(sha);
  expectNoWrite(
    kit,
    [NEXT],
    `${file} differs from ${NEXT}; run it in a worktree there: git fetch origin main, then git worktree add --detach <dir> ${sha}`,
  );
});

/** Every file that `entry` reaches through relative imports, with itself. */
function closure(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const source = ts.createSourceFile(entry, readFileSync(entry, 'utf8'), ts.ScriptTarget.Latest, true);
  const follow = (specifier: ts.Node | undefined): void => {
    if (specifier !== undefined && ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.'))
      closure(path.posix.join(path.posix.dirname(entry), specifier.text), seen);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) follow(node.moduleSpecifier);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) follow(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return seen;
}

test('starter-release/AC-8: ASSEMBLER_FILES is the assembler with everything it imports', () => {
  const found = [...closure('scripts/kit/starter-assemble.mjs')].sort();
  expect(found).toContain('scripts/kit/starter-release-notes.mjs');
  expect([...ASSEMBLER_FILES].sort()).toStrictEqual(found);
});

describe('a repository that cannot be read', () => {
  test.each([
    ['the kit', 'kit', KIT],
    ['the starter', 'starter', STARTER],
  ] as const)('starter-release/AC-31: %s cannot be reached', (_kind, side, repository) => {
    const kit = newKit();
    const moved = `${kit[side]}.gone`;
    renameSync(kit[side], moved);
    expect(release(kit, [TAG])).toStrictEqual(refused(`cannot read ${repository}`));
    expect(pushes(kit)).toStrictEqual([]);
    expect(ghCalls(kit)).toStrictEqual([]);
    rmSync(moved, { recursive: true });
  });

  test.each([
    ['a release', ' fetch ', () => [TAG]],
    // The child keeps the error output open, which the command reads for this call only.
    ['the commit of a trial', ' fetch * SHA ', (sha: string) => ['--trial', sha]],
  ])('starter-release/AC-31: a git call that passes its time limit: %s', (_, when, args) => {
    const kit = newKit();
    const sha = revision(kit.kit, 'refs/heads/main');
    const pattern = `*"${when.replace('SHA', sha).replaceAll('*', '"*"')}"*`;
    const file = path.join(kit.base, 'bin/git');
    renameSync(file, `${file}.real`);
    executable(file, `#!/bin/sh\ncase " $* " in ${pattern}) sleep 30; exit 1;; esac\nexec '${file}.real' "$@"\n`);
    const script = pathToFileURL(path.join(kit.work, 'scripts/kit/starter-release.mjs')).href;
    const code = `const { release } = await import('${script}');
      try { release(${JSON.stringify(args(sha))}, { timeoutMs: 1500 }); } catch (error) { process.stdout.write(error.message); }`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: kit.work,
      env: kit.env,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(result.stdout).toBe(`starter:release: cannot read ${KIT}`);
    expect(ghCalls(kit)).toStrictEqual([]);
  });
});

test('starter-release/AC-33: a manifest that leaves a file without a class refuses with the message of the assembler', () => {
  const kit = newKit();
  next(kit, { '.kit/starter.json': JSON.stringify({ files: ['README.md', 'run.sh'], classes: { kit: ['run.sh'] } }) });
  const before = refs(kit.starter);
  const result = release(kit, [NEXT]);
  expect([result.status, result.stdout]).toStrictEqual([1, '']);
  expect(result.stderr).toMatch(
    /^starter:release: the assembly refuses: \.kit\/starter\.json: "classes" gives no class: [^\n]*README\.md[^\n]*\n$/,
  );
  expect(refs(kit.starter)).toBe(before);
  expect(pushes(kit)).toStrictEqual([]);
});

test('starter-release/AC-34: a starter that refuses the push gives no PR', () => {
  const kit = newKit();
  executable(path.join(kit.starter, 'hooks/pre-receive'), '#!/bin/sh\nexit 1\n');
  const before = refs(kit.starter);
  expect(release(kit, [TAG])).toStrictEqual(refused(`the push of ${BRANCH} failed`));
  expect(refs(kit.starter)).toBe(before);
  expect(ghWrites(kit)).toStrictEqual([]);
});

test('starter-release/AC-4: a git that cannot tell whether the tag is on main is an error, not a no', () => {
  const kit = newKit();
  intercept(kit, 'git', 'case " $* " in *" merge-base "*) exit 128;; esac');
  expect(release(kit, [TAG])).toStrictEqual({ status: 2, stdout: '', stderr: 'starter:release: failed (Error)\n' });
  expect(pushes(kit)).toStrictEqual([]);
});
