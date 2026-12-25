// Spec starter-release (ADR 0130, "Isolation"): the configuration and the environment of the caller change nothing and run
// nothing, and nothing of the tag is executed.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { git, write } from '../support/github-route-fixture.ts';
import {
  BRANCH,
  changelog,
  CHANGELOG_FILE,
  commitOn,
  executable,
  type Kit,
  newKit,
  PR_LINE,
  printed,
  release,
  removeKits,
  revision,
  setRef,
  TAG,
  version,
  VERSION_FILE,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

/** Programs that leave a marker, and the settings that would start them. */
function traps(kit: Kit) {
  const marker = path.join(kit.base, 'ran');
  const program = `#!/bin/sh\necho "$0" >> '${marker}'\n`;
  const hooks = path.join(kit.base, 'traps/hooks');
  executable(path.join(hooks, 'pre-push'), program);
  executable(path.join(hooks, 'post-checkout'), program);
  const fsmonitor = path.join(kit.base, 'traps/fsmonitor');
  const gpg = path.join(kit.base, 'traps/gpg');
  executable(fsmonitor, program);
  executable(gpg, `${program}exit 1\n`);
  const settings = [
    ['core.hooksPath', hooks],
    ['core.fsmonitor', fsmonitor],
    ['core.autocrlf', 'true'],
    ['commit.gpgSign', 'true'],
    ['gpg.program', gpg],
  ] as const;
  return { marker, settings };
}

/** The pushed commit of an undisturbed run. */
function plainSha(): string {
  const kit = newKit();
  expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
  return revision(kit.starter, `refs/heads/${BRANCH}`);
}

/** Every trap leaves its marker under plain git, so an empty marker after the release means something. */
function proveTraps(kit: Kit, marker: string): void {
  const plain = (args: string[]) => {
    spawnSync('git', args, { cwd: kit.work, env: kit.env, stdio: 'ignore' });
  };
  git(kit.base, ['init', '-q', '--bare', 'traps/sink.git']);
  const proofs: [string, string[]][] = [
    // First: git asks the monitor only while the index does not have its answer yet.
    ['fsmonitor', ['update-index', '--refresh']],
    ['post-checkout', ['checkout', '-q', '--detach']],
    ['pre-push', ['push', '-q', path.join(kit.base, 'traps/sink.git'), 'HEAD:refs/heads/probe']],
    // `gpg` exits 1, so no commit is made.
    ['gpg', ['-c', 'user.name=p', '-c', 'user.email=p@example.test', 'commit', '-q', '--allow-empty', '-m', 'probe']],
  ];
  for (const [name, args] of proofs) {
    rmSync(marker, { force: true });
    plain(args);
    expect(existsSync(marker) ? readFileSync(marker, 'utf8') : '', `plain git fires ${name}`).toContain(name);
  }
  expect(git(kit.work, ['show', '-s', '--format=%s', TAG])).toBe('replaced');
  plain(['-c', 'core.hooksPath=/dev/null', 'checkout', '-q', 'main']);
  rmSync(marker, { force: true });
}

/** A replace ref on the tagged commit, in the repository of the caller. */
function replaceTagged(kit: Kit): void {
  write(kit.work, 'README.md', 'replaced\n');
  git(kit.work, ['add', 'README.md']);
  const tree = git(kit.work, ['write-tree']);
  git(kit.work, ['reset', '-q', '--hard']);
  const other = git(kit.work, ['commit-tree', tree, '-p', `${TAG}^`, '-m', 'replaced']);
  git(kit.work, ['replace', revision(kit.kit, TAG), other]);
}

describe('the configuration and environment of the caller', () => {
  test.each(['repository', 'global'])(
    'starter-release/AC-15: hooks, programs and settings in the %s configuration change and run nothing',
    (place) => {
      const expected = plainSha();
      const kit = newKit();
      const { marker, settings } = traps(kit);
      replaceTagged(kit);
      for (const [name, value] of settings) {
        if (place === 'repository') git(kit.work, ['config', name, value]);
        else
          appendFileSync(
            path.join(kit.base, 'home/.gitconfig'),
            `[${name.split('.')[0] ?? ''}]\n\t${name.split('.')[1] ?? ''} = ${value}\n`,
          );
      }
      const gitDir = path.join(kit.work, '.git');
      const env = {
        GIT_DIR: gitDir,
        GIT_INDEX_FILE: path.join(kit.base, 'traps/index'),
        GIT_AUTHOR_NAME: 'someone else',
      };
      proveTraps(kit, marker);

      expect(release(kit, [TAG], env)).toStrictEqual(printed(PR_LINE));
      expect(existsSync(marker) ? readFileSync(marker, 'utf8') : '').toBe('');
      expect(revision(kit.starter, `refs/heads/${BRANCH}`)).toBe(expected);
    },
  );
});

/** The assembler and what it reaches by relative imports: those files must stay equal to the code that runs. */
function assemblerFiles(root: string, file = 'scripts/kit/starter-assemble.mjs', seen = new Set<string>()) {
  seen.add(file);
  const source = readFileSync(path.join(root, file), 'utf8');
  for (const [, specifier = ''] of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.[^'"]+)['"]/g)) {
    const next = path.posix.join(path.posix.dirname(file), specifier);
    if (!seen.has(next) && existsSync(path.join(root, next))) assemblerFiles(root, next, seen);
  }
  return seen;
}

/** Every other script of a kit tree, with a first statement that leaves a marker. */
function poisonedScripts(root: string, marker: string): Record<string, string> {
  const trusted = assemblerFiles(root);
  const scripts = ['scripts', 'rails'].flatMap((dir) =>
    readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.mjs'))
      .map((name) => `${dir}/${name}`),
  );
  const trap = `(await import('node:fs')).writeFileSync(${JSON.stringify(marker)}, 'ran');\n`;
  return Object.fromEntries(
    scripts
      .filter((file) => !trusted.has(file))
      .map((file) => {
        const source = readFileSync(path.join(root, file), 'utf8');
        const shebang = source.startsWith('#!') ? source.slice(0, source.indexOf('\n') + 1) : '';
        return [file, `${shebang}${trap}${source.slice(shebang.length)}`];
      }),
  );
}

describe('the content of the tag', () => {
  test('starter-release/AC-16: changed scripts and package.json scripts of the tag do not run', () => {
    const kit = newKit();
    const marker = path.join(kit.base, 'ran');
    const next = 'template-v0.5.1';
    const run = `node -e "require('node:fs').writeFileSync('${marker}', 'ran')"`;
    const names = ['preinstall', 'install', 'postinstall', 'prepare', 'starter:release', 'build', 'test'];
    const files = poisonedScripts(kit.work, marker);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['scripts/kit/starter-release.mjs', 'scripts/kit/github-rest.mjs']),
    );
    const sha = commitOn(kit, kit.kit, {
      parent: revision(kit.kit, 'refs/heads/main'),
      files: {
        ...files,
        'package.json': JSON.stringify({ name: 'kit', scripts: Object.fromEntries(names.map((n) => [n, run])) }),
        [VERSION_FILE]: version('0.5.1'),
        [CHANGELOG_FILE]: changelog('0.5.1', '0.5.0', '0.4.0'),
      },
    });
    setRef(kit.kit, 'refs/heads/main', sha);
    setRef(kit.kit, `refs/tags/${next}`, sha);
    const proof = path.join(kit.base, 'proof.mjs');
    writeFileSync(proof, files['scripts/kit/starter-release.mjs']?.split('\n')[0] ?? '');
    execFileSync(process.execPath, ['--input-type=module', '-e', `await import('${pathToFileURL(proof).href}')`]);
    expect(existsSync(marker), 'the trap leaves a marker').toBe(true);
    rmSync(marker);

    expect(release(kit, [next])).toStrictEqual(printed(PR_LINE));
    expect(existsSync(marker)).toBe(false);
    expect(git(kit.starter, ['show', `release/${next}:package.json`])).toContain('postinstall');
  });
});
