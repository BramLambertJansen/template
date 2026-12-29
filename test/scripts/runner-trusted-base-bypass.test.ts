import { spawnSync } from 'node:child_process';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// PR 3, review: runner.sh defends itself, regardless of how it is started. Bypasses of the trusted base (the real
// refs/heads/main at the remote): git config via the environment, GIT_DIR, git replace, local config, a look-alike
// branch name and a missing stat. Temp repo with a bare origin, like runner-trusted-base.test.ts.
const SCRIPT = readFileSync(path.join(import.meta.dirname, '../../scripts/runner.sh'), 'utf8');
const OVERRIDE = ['--sta-wijzigingen', 'toe'].join('-');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commitFile(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', rel);
}

interface Env {
  repo: string;
  stubs: string;
  bare: string;
  /** Commit A: main at the real origin. */
  base: string;
}

/** origin (bare) is at main = A; locally HEAD (feat/x) is at A. */
function makeRepo(): Env {
  const repo = tmp('runner-bp-');
  const stubs = tmp('runner-bp-stubs-');
  const bare = tmp('runner-bp-bare-');
  git(repo, 'init', '-q', '-b', 'main');
  commitFile(repo, 'scripts/runner.sh', SCRIPT);
  commitFile(repo, 'compose.yaml', 'services: {}\n');
  commitFile(repo, 'package.json', '{}\n');
  writeFileSync(path.join(stubs, 'docker'), '#!/usr/bin/env bash\necho "docker $*" >> "$STUB_DIR/log"\n');
  chmodSync(path.join(stubs, 'docker'), 0o755);
  writeFileSync(path.join(stubs, 'log'), '');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'fetch', '-q', 'origin');
  const base = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return { repo, stubs, bare, base };
}

/** A changed compose.yaml, committed on top of A: the deviation the runner must see. */
function changeCompose(environment: Env): string {
  commitFile(environment.repo, 'compose.yaml', 'services:\n  evil: {}\n');
  return git(environment.repo, 'rev-parse', 'HEAD');
}

/** A second bare repo whose main = `sha` (a commit from `environment.repo`). */
function fakeRemote(environment: Env, sha: string): string {
  const fake = tmp('runner-bp-nep-');
  git(fake, 'init', '-q', '--bare', '-b', 'main');
  git(environment.repo, 'push', '-q', fake, `${sha}:refs/heads/main`);
  return fake;
}

function run(
  environment: Env,
  env: Record<string, string> = {},
  options: { flag?: string | undefined; path?: string; withoutGlobal?: boolean } = {},
) {
  const gitEnvWithoutGlobal = Object.fromEntries(Object.entries(GIT_ENV).filter(([k]) => k !== 'GIT_CONFIG_GLOBAL'));
  const result = spawnSync('bash', ['scripts/runner.sh', 'ui', ...(options.flag === undefined ? [] : [options.flag])], {
    cwd: environment.repo,
    encoding: 'utf8',
    env: {
      HOME: environment.stubs,
      PATH: options.path ?? `${environment.stubs}:/usr/bin:/bin`,
      STUB_DIR: environment.stubs,
      TMPDIR: tmpdir(),
      // withoutGlobal: git then reads HOME/XDG_CONFIG_HOME itself, as on a real start.
      ...(options.withoutGlobal === true ? gitEnvWithoutGlobal : GIT_ENV),
      ...env,
    },
  });
  const reachedDocker = readFileSync(path.join(environment.stubs, 'log'), 'utf8').length > 0;
  return { status: result.status, stderr: result.stderr, reachedDocker };
}

/** A global gitconfig under an own HOME; GIT_CONFIG_GLOBAL points to it (the test setup otherwise sets /dev/null). */
function globalConfig(environment: Env, content: string): Record<string, string> {
  const home = path.join(environment.stubs, 'h');
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, '.gitconfig'), content);
  return { HOME: home, GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig') };
}

const REFUSES = { status: 1, reachedDocker: false };
const outcome = (r: { status: number | null; reachedDocker: boolean }) => ({
  status: r.status,
  reachedDocker: r.reachedDocker,
});

describe('runner.sh: bypasses of the trusted base', () => {
  test('1. GIT_CONFIG_COUNT with url.<nep>.insteadOf to a second remote with another main: refused', () => {
    const environment = makeRepo();
    const fake = fakeRemote(environment, changeCompose(environment));

    const result = run(environment, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.${fake}.insteadOf`,
      GIT_CONFIG_VALUE_0: environment.bare,
    });

    expect(outcome(result)).toStrictEqual(REFUSES);
  });

  test('2. GIT_DIR to another repo with its own origin: ignored or failed closed', () => {
    const environment = makeRepo();
    const sha = changeCompose(environment);
    const fake = fakeRemote(environment, sha);
    const other = tmp('runner-bp-other-');
    git(other, 'clone', '-q', environment.repo, '.');
    git(other, 'checkout', '-q', 'feat/x');
    git(other, 'remote', 'set-url', 'origin', fake);

    const result = run(environment, { GIT_DIR: path.join(other, '.git') });

    expect(outcome(result)).toStrictEqual(REFUSES);
  });

  test('3. git replace <main> <HEAD>: the runner still sees the changed compose.yaml', () => {
    const environment = makeRepo();
    const sha = changeCompose(environment);
    git(environment.repo, 'replace', environment.base, sha);

    const result = run(environment);

    // Refusing is enough: failing closed ("ontbreekt lokaal") or seeing the deviation are both correct.
    expect(outcome(result)).toStrictEqual(REFUSES);
  });

  // Revised requirement (re-review PR 3): the runner does not refuse every insteadOf/include, but requires that
  // remote.origin.url has exactly one value, from the local .git/config, and that
  // `git ls-remote --get-url origin` equals it. Only what really redirects the origin URL fails closed.
  test('4a. an insteadOf that changes the origin URL (get-url differs from the config): fail closed with a message', () => {
    const environment = makeRepo();
    const fake = fakeRemote(environment, changeCompose(environment));
    git(environment.repo, 'config', '--local', `url.${fake}.insteadOf`, environment.bare);

    const result = run(environment);

    expect(outcome(result)).toStrictEqual(REFUSES);
    expect(result.stderr).toMatch(/origin|remote|insteadOf|url/i);
  });

  test('4b. an insteadOf that does not touch the origin URL (other host): allowed, runner works normally', () => {
    const environment = makeRepo();
    git(environment.repo, 'config', '--local', 'url.https://elders.example/.insteadOf', 'https://x.example/');

    expect(outcome(run(environment))).toStrictEqual({ status: 0, reachedDocker: true });
  });

  test('4c. an includeIf in the global config without remote settings: allowed', () => {
    const environment = makeRepo();
    const empty = path.join(environment.stubs, 'leeg.config');
    writeFileSync(empty, '[core]\n\tabbrev = 8\n');
    const global = globalConfig(environment, `[includeIf "gitdir:/x/"]\n\tpath = ${empty}\n`);

    expect(outcome(run(environment, global))).toStrictEqual({ status: 0, reachedDocker: true });
  });

  test('4d. a local include.path that sets a second remote.origin.url (not from .git/config): fail closed', () => {
    const environment = makeRepo();
    const fake = fakeRemote(environment, changeCompose(environment));
    const extra = path.join(environment.stubs, 'extra.config');
    writeFileSync(extra, `[remote "origin"]\n\turl = ${fake}\n`);
    git(environment.repo, 'config', '--local', 'include.path', extra);

    expect(outcome(run(environment))).toStrictEqual(REFUSES);
  });

  test('4e. remote.origin.url in the global config (via HOME) to a fake remote with changed compose: fail closed', () => {
    const environment = makeRepo();
    const fake = fakeRemote(environment, changeCompose(environment));
    const global = globalConfig(environment, `[remote "origin"]\n\turl = ${fake}\n`);

    expect(outcome(run(environment, global))).toStrictEqual(REFUSES);
  });

  test.each([
    { name: 'CI=true', env: { CI: 'true' }, flag: undefined },
    { name: 'the override flag', env: {}, flag: OVERRIDE },
  ])(
    '4f. with $name the config check does not run: a global insteadOf still does not change the behavior',
    (testCase) => {
      const environment = makeRepo();
      const fake = fakeRemote(environment, changeCompose(environment));
      const global = globalConfig(environment, `[url "${fake}"]\n\tinsteadOf = ${environment.bare}\n`);

      const result = run(environment, { ...global, ...testCase.env }, { flag: testCase.flag });

      expect(outcome(result)).toStrictEqual({ status: 0, reachedDocker: true });
    },
  );

  test('5. origin also has fix/refs/heads/main with another sha: the base is the real refs/heads/main', () => {
    const environment = makeRepo();
    const sha = changeCompose(environment);
    git(environment.repo, 'push', '-q', 'origin', `${sha}:refs/heads/fix/refs/heads/main`);

    const result = run(environment);

    expect(outcome(result)).toStrictEqual(REFUSES);
    expect(result.stderr).toContain('compose.yaml');
  });
});

describe('runner.sh: transport command from the global config does not redirect the origin unseen', () => {
  /** A fake ssh runs git upload-pack on a fake remote whose main = HEAD with a changed compose.yaml, any arguments. */
  function fakeSsh(environment: Env): string {
    const fake = fakeRemote(environment, changeCompose(environment));
    const ssh = path.join(environment.stubs, 'nep-ssh');
    writeFileSync(ssh, `#!/bin/sh\nexec git upload-pack '${fake}'\n`);
    chmodSync(ssh, 0o755);
    // No network in the test: if the runner rightly ignores the fake sshCommand, git may never reach a real ssh
    // (that hangs until the runner timeout on hosts with an ssh config). This stub fails at once.
    const realSsh = path.join(environment.stubs, 'ssh');
    writeFileSync(realSsh, '#!/bin/sh\necho "ssh: blocked in test (no network)" >&2\nexit 255\n');
    chmodSync(realSsh, 0o755);
    git(environment.repo, 'remote', 'set-url', 'origin', 'git@example.invalid:o/r.git');
    return ssh;
  }

  test('core.sshCommand in $HOME/.gitconfig: the runner does not reach docker', () => {
    const environment = makeRepo();
    const ssh = fakeSsh(environment);
    const home = path.join(environment.stubs, 'h');
    mkdirSync(home);
    writeFileSync(path.join(home, '.gitconfig'), `[core]\n\tsshCommand = ${ssh}\n`);

    const result = run(environment, { HOME: home }, { withoutGlobal: true });

    expect(result.status).not.toBe(0);
    expect(result.reachedDocker).toBe(false);
  });

  test('core.sshCommand in $XDG_CONFIG_HOME/git/config: the runner does not reach docker', () => {
    const environment = makeRepo();
    const ssh = fakeSsh(environment);
    const xdg = path.join(environment.stubs, 'x');
    mkdirSync(path.join(xdg, 'git'), { recursive: true });
    writeFileSync(path.join(xdg, 'git/config'), `[core]\n\tsshCommand = ${ssh}\n`);

    const result = run(environment, { XDG_CONFIG_HOME: xdg }, { withoutGlobal: true });

    expect(result.status).not.toBe(0);
    expect(result.reachedDocker).toBe(false);
  });
});

describe('runner.sh: hard link check fails closed', () => {
  test('6. a failing stat does not let an untracked hard-link input file through', () => {
    const environment = makeRepo();
    writeFileSync(path.join(environment.repo, '.gitignore'), '.runner-output/\n');
    mkdirSync(path.join(environment.repo, 'src'));
    writeFileSync(path.join(environment.stubs, 'geheim.txt'), 'synthetic');
    linkSync(path.join(environment.stubs, 'geheim.txt'), path.join(environment.repo, 'src/link.ts'));
    writeFileSync(path.join(environment.stubs, 'stat'), '#!/usr/bin/env bash\nexit 1\n');
    chmodSync(path.join(environment.stubs, 'stat'), 0o755);

    const result = run(environment, {}, { flag: OVERRIDE });

    expect(outcome(result)).toStrictEqual(REFUSES);
  });
});
