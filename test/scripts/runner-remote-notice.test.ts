import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { GIT_ENV } from '../support/git-env.ts';

// claude-sandbox-werkstraat/AC-13 and AC-14 (lesson #658): the runner message for an unreadable remote names the bare
// form of the runner command, and the runner sets no git config itself via the environment. Set up like
// runner-trusted-base-bypass.
const SCRIPT_PATH = path.join(import.meta.dirname, '../../scripts/runner.sh');
const SCRIPT = readFileSync(SCRIPT_PATH, 'utf8');
const EXISTING_LINE =
  '✗ main at the remote cannot be read, so the host files cannot be compared: run git fetch origin main.';
const BARE_FORM =
  '  → Agent in Claude Code: run the runner command bare, as the only command in the call, from the root, without cd, &&, pipe, redirection or wrapper; otherwise it stays in the sandbox.';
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
}

function makeRepo(): Env {
  const repo = tmp('runner-rm-');
  const stubs = tmp('runner-rm-stubs-');
  const bare = tmp('runner-rm-bare-');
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
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return { repo, stubs, bare };
}

function run(environment: Env, env: Record<string, string> = {}, filePath?: string) {
  const result = spawnSync('bash', ['scripts/runner.sh', 'ui'], {
    cwd: environment.repo,
    encoding: 'utf8',
    env: {
      HOME: environment.stubs,
      PATH: filePath ?? `${environment.stubs}:/usr/bin:/bin`,
      STUB_DIR: environment.stubs,
      TMPDIR: tmpdir(),
      ...GIT_ENV,
      ...env,
    },
  });
  const reachedDocker = readFileSync(path.join(environment.stubs, 'log'), 'utf8').length > 0;
  return { status: result.status, stderr: result.stderr, reachedDocker };
}

/** A port of 127.0.0.1 that was bound a moment ago and is now closed: connecting gives 'connection refused' at once. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return address.port;
}

function expectMessage(stderr: string): void {
  const lines = stderr.split('\n');
  const index = lines.indexOf(EXISTING_LINE);
  expect(index, `existing line missing in:\n${stderr}`).toBeGreaterThanOrEqual(0);
  expect(lines[index + 1]).toBe(BARE_FORM);
}

describe('claude-sandbox-werkstraat/AC-13: runner message for an unreadable remote', () => {
  test('AC-13 test 1: origin on a closed port of 127.0.0.1: exit 1, existing line and right after it the bare-form line', async () => {
    const environment = makeRepo();
    const port = await closedPort();
    git(environment.repo, 'remote', 'set-url', 'origin', `https://127.0.0.1:${String(port)}/repo.git`);

    const result = run(environment);

    expect(result.status).toBe(1);
    expect(result.reachedDocker).toBe(false);
    expectMessage(result.stderr);
  });

  test('AC-13 test 2: a timeout stub that stops at once with exit 124 gives the same two lines', () => {
    const environment = makeRepo();
    writeFileSync(path.join(environment.stubs, 'timeout'), '#!/usr/bin/env bash\nexit 124\n');
    chmodSync(path.join(environment.stubs, 'timeout'), 0o755);

    const result = run(environment);

    expect(result.status).toBe(1);
    expect(result.reachedDocker).toBe(false);
    expectMessage(result.stderr);
  });
});

describe('claude-sandbox-werkstraat/AC-14: runner sets no git config via the environment', () => {
  test('AC-14 GIT_CONFIG_PARAMETERS of the caller with another remote.origin.url changes neither exit code nor base', () => {
    const environment = makeRepo();
    const fake = tmp('runner-rm-nep-');
    git(fake, 'init', '-q', '--bare', '-b', 'main');
    commitFile(environment.repo, 'compose.yaml', 'services:\n  evil: {}\n');
    git(environment.repo, 'push', '-q', fake, 'HEAD:refs/heads/main');

    const without = run(environment);
    const withIt = run(environment, { GIT_CONFIG_PARAMETERS: `'remote.origin.url=${fake}'` });

    // The real main at origin is the previous commit; the changed compose.yaml must stay visible (refused), with and
    // without.
    expect({ status: withIt.status, reachedDocker: withIt.reachedDocker }).toStrictEqual({
      status: without.status,
      reachedDocker: without.reachedDocker,
    });
    expect(without.status).toBe(1);
    expect(without.reachedDocker).toBe(false);
  });

  test('AC-14 GIT_CONFIG_PARAMETERS with HEAD equal to main at origin: same accepted outcome as without', () => {
    const environment = makeRepo();
    const fake = tmp('runner-rm-nep-');
    git(fake, 'init', '-q', '--bare', '-b', 'main');
    git(environment.repo, 'push', '-q', fake, 'HEAD:refs/heads/main');

    const without = run(environment);
    const withIt = run(environment, { GIT_CONFIG_PARAMETERS: `'remote.origin.url=${fake}'` });

    // Without, the run is accepted. If the runner does not remove the GIT_* variables, check_origin_url counts two
    // values for remote.origin.url and stops with exit 1: this check then turns red.
    expect({ status: without.status, reachedDocker: without.reachedDocker }).toStrictEqual({
      status: 0,
      reachedDocker: true,
    });
    expect({ status: withIt.status, reachedDocker: withIt.reachedDocker }).toStrictEqual({
      status: 0,
      reachedDocker: true,
    });
  });

  test('AC-14 scripts/runner.sh holds no assignment to GIT_CONFIG_*, no git -c and no --config-env', () => {
    const code = SCRIPT.split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');

    const forms = (...examples: [string, ...string[]]) => ({ recognizes: examples });
    expectAbsent(
      code,
      /\bGIT_CONFIG_PARAMETERS\s*=/,
      forms('GIT_CONFIG_PARAMETERS=x', 'export GIT_CONFIG_PARAMETERS="x"', 'GIT_CONFIG_PARAMETERS=x git status'),
    );
    expectAbsent(
      code,
      /\bGIT_CONFIG_COUNT\s*=/,
      forms('GIT_CONFIG_COUNT=1', 'export GIT_CONFIG_COUNT=1', 'env GIT_CONFIG_COUNT=1 git fetch'),
    );
    expectAbsent(code, /\bGIT_CONFIG_KEY_\w*\s*=/, forms('GIT_CONFIG_KEY_0=a.b', 'export GIT_CONFIG_KEY_12=a.b'));
    expectAbsent(code, /\bGIT_CONFIG_VALUE_\w*\s*=/, forms('GIT_CONFIG_VALUE_0=x', 'export GIT_CONFIG_VALUE_3=x'));
    expectAbsent(code, /\bgit\b[^\n]*\s-c\b/, {
      recognizes: ['git -c a.b=c fetch', 'git -C /x -c a.b=c fetch'],
      allows: ['git ls-remote origin', 'git status --porcelain --cached'],
    });
    expectAbsent(code, /--config-env/, forms('git --config-env=a.b=VAR fetch'));
    expect(code).toMatch(/GIT_CONFIG_NOSYSTEM=1/);
  });
});
