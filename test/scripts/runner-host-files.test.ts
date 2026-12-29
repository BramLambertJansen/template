import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// docs/specs/taakmandaat-vervolg.md, B3: mandate-follow-up/AC-15 (two HOST_FILES lists stay equal), AC-16
// (compose.*.yaml as a pathspec), AC-17 and AC-24 (ignored and unsafe host files). Like runner-guard.test.ts: temporary
// repos with a docker stub; "past the guard" is observable because the stub logs every call.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = readFileSync(path.join(ROOT, 'scripts/runner.sh'), 'utf8');
const AUTHORITY_MODULE = ['../../rails/hooks/lib', 'runner-authority.mjs'].join('/');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// --- AC-15: the two lists stay equal -------------------------------------------------------------------------------

/** The `HOST_FILES=( … )` array verbatim from runner.sh: to the closing `)`, `#` comments ignored, quotes removed. */
function hostFilesFrom(script: string): string[] {
  const begin = script.indexOf('HOST_FILES=(');
  if (begin === -1) throw new Error('HOST_FILES=( missing');
  const rest = script.slice(begin + 'HOST_FILES=('.length);
  const body = rest.slice(0, rest.indexOf(')'));
  return body
    .split('\n')
    .map((line) => line.replace(/#.*$/, ''))
    .flatMap((line) => line.split(/\s+/))
    .filter((word) => word !== '')
    .map((word) => word.replace(/^(['"])(.*)\1$/, '$2'));
}

function equal(links: readonly string[], right: readonly string[]): boolean {
  return links.length === right.length && [...links].sort().join('\n') === [...right].sort().join('\n');
}

async function hostFilesOfHook(): Promise<string[]> {
  const loaded: unknown = await import(/* @vite-ignore */ AUTHORITY_MODULE);
  const list: unknown = typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, 'HOST_FILES') : undefined;
  if (!Array.isArray(list)) throw new Error('runner-authority.mjs does not export HOST_FILES as a list');
  const items: unknown[] = list;
  return items.map(String);
}

describe('mandate-follow-up/AC-15: HOST_FILES in runner.sh and in the hook are the same set', () => {
  test('the lists are equal (quotes stripped, as a set)', async () => {
    expect(equal(hostFilesFrom(SCRIPT), await hostFilesOfHook())).toBe(true);
  });

  test('the parser reads a multi-line array with comments and quotes', () => {
    const fixture = 'HOST_FILES=(scripts \'compose.*.yaml\' # comment\n  "db/test.env" package.json)\nrest=(x)\n';
    expect(hostFilesFrom(fixture)).toStrictEqual(['scripts', 'compose.*.yaml', 'db/test.env', 'package.json']);
  });

  test('a fixture with one entry missing is recognized as different', async () => {
    const withoutOne = SCRIPT.replace(/ playwright\.config\.ts/, '');
    expect(hostFilesFrom(withoutOne)).not.toContain('playwright.config.ts');
    expect(equal(hostFilesFrom(withoutOne), await hostFilesOfHook())).toBe(false);
  });
});

// --- runner.sh in temporary repos ----------------------------------------------------------------------------------

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

function write(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

function commit(repo: string, message: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
}

interface Env {
  repo: string;
  stubs: string;
}

/**
 * main (= origin/main) with runner.sh, host files and `base`; then the branch feat/x. `beforePush` changes the repo
 * before the commit.
 */
function makeRepo(beforePush: (repo: string) => void = () => undefined): Env {
  const repo = mkdtempSync(path.join(tmpdir(), 'runner-hosts-'));
  const stubs = mkdtempSync(path.join(tmpdir(), 'runner-stubs-'));
  const bare = mkdtempSync(path.join(tmpdir(), 'runner-bare-'));
  dirs.push(repo, stubs, bare);
  git(repo, 'init', '-q', '-b', 'main');
  write(repo, 'scripts/runner.sh', SCRIPT);
  write(repo, 'scripts/x.sh', 'echo old\n');
  write(repo, 'package.json', '{}\n');
  beforePush(repo);
  commit(repo, 'baseline');
  writeFileSync(path.join(stubs, 'docker'), '#!/usr/bin/env bash\necho "docker $*" >> "$STUB_DIR/log"\n');
  chmodSync(path.join(stubs, 'docker'), 0o755);
  writeFileSync(path.join(stubs, 'log'), '');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return { repo, stubs };
}

interface Outcome {
  status: number | null;
  stderr: string;
  reachedDocker: boolean;
}

function run(env: Env, options: { ci?: boolean; flag?: string; cwd?: string } = {}): Outcome {
  const cwd = options.cwd ?? env.repo;
  const result = spawnSync('bash', ['scripts/runner.sh', 'ui', ...(options.flag === undefined ? [] : [options.flag])], {
    cwd,
    encoding: 'utf8',
    env: {
      HOME: env.stubs,
      TMPDIR: tmpdir(),
      PATH: `${env.stubs}:/usr/bin:/bin`,
      STUB_DIR: env.stubs,
      PWD: cwd,
      ...GIT_ENV,
      ...(options.ci === true ? { CI: 'true' } : {}),
    },
  });
  const reachedDocker = readFileSync(path.join(env.stubs, 'log'), 'utf8').length > 0;
  return { status: result.status, stderr: result.stderr, reachedDocker };
}

const STOPS = { status: 1, reachedDocker: false };
const MODI = [
  ['local', false],
  ['with CI=true', true],
] as const;

describe('mandate-follow-up/AC-16: a removed compose.<x>.yaml does not drop out of the comparison', () => {
  test('compose.a.yaml removed relative to the merge-base: stops before docker with "differ from origin/main (merge-base)" and D line', () => {
    const env = makeRepo((repo) => {
      write(repo, 'compose.a.yaml', 'services: {}\n');
      write(repo, 'compose.b.yaml', 'services: {}\n');
    });
    git(env.repo, 'rm', '-q', 'compose.a.yaml');
    commit(env.repo, 'remove compose.a.yaml');

    const result = run(env);

    expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual(STOPS);
    expect(result.stderr).toContain('differ from origin/main (merge-base)');
    expect(result.stderr).toContain('D\tcompose.a.yaml');
  });
});

describe.each(MODI)('mandate-follow-up/AC-17: ignored and unsafe host files, %s', (_name, ci) => {
  test('(a) an ignored file under a host path: stops with the literal message', () => {
    const env = makeRepo((repo) => {
      write(repo, '.gitignore', '*.log\n');
    });
    write(env.repo, 'scripts/x.log', 'ignored\n');

    const result = run(env, { ci });

    expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual(STOPS);
    expect(result.stderr).toContain('✗ Ignored files in host paths; the host would use them unseen:');
    expect(result.stderr).toContain('scripts/x.log');
    expect(result.stderr).toContain('  → remove them or use the disposable CI (ADR 0044 point 6).');
  });

  test('(b) a host file committed in the base that is a symlink: stops with the literal message', () => {
    const env = makeRepo((repo) => {
      symlinkSync('elders.sh', path.join(repo, 'scripts/link.sh'));
    });

    const result = run(env, { ci });

    expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual(STOPS);
    expect(result.stderr).toContain('✗ Host path is a symlink or not a safe path: scripts/link.sh');
    expect(result.stderr).toContain('  → use the disposable CI (ADR 0044 point 6); no agent override.');
  });
});

describe('mandate-follow-up/AC-17: owner override keeps the read boundary of the runner', () => {
  test('an override for changed host code allows no symlink in the input', () => {
    const env = makeRepo((repo) => {
      write(repo, '.gitignore', '*.log\n');
      symlinkSync('elders.sh', path.join(repo, 'scripts/link.sh'));
    });
    write(env.repo, 'scripts/x.log', 'ignored\n');

    const result = run(env, { flag: '--sta-wijzigingen-toe' });

    expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual({
      status: 1,
      reachedDocker: false,
    });
    expect(result.stderr).toContain('symlink');
  });
});

describe.each(MODI)(
  'mandate-follow-up/AC-24: path outside the safe alphabet and a repository via a symlink, %s',
  (_name, ci) => {
    test('a host file with a space in the name: stops with "Host path is a symlink or not a safe path"', () => {
      const env = makeRepo((repo) => {
        write(repo, 'scripts/a b.sh', 'echo\n');
      });

      const result = run(env, { ci });

      expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual(STOPS);
      expect(result.stderr).toContain('Host path is a symlink or not a safe path');
    });

    test('the repository is called via a symlink (pwd -P differs from $PWD): stops with the same message', () => {
      const env = makeRepo();
      const outside = mkdtempSync(path.join(tmpdir(), 'runner-link-'));
      dirs.push(outside);
      const link = path.join(outside, 'repo-link');
      symlinkSync(env.repo, link);

      const result = run(env, { ci, cwd: link });

      expect({ status: result.status, reachedDocker: result.reachedDocker }).toStrictEqual(STOPS);
      expect(result.stderr).toContain('Host path is a symlink or not a safe path');
    });
  },
);
