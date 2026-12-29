import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/capability.ts';
import { GIT_ENV } from '../support/git-env.ts';

// PR 3 (plan alright-ga-hier-een-bright-dahl): runner.sh compares with the real remote main (git ls-remote), not with
// the local ref origin/main; compose fails closed without RUNNER_INPUT_DIR; small input points. Like
// runner-guard.test.ts.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = readFileSync(path.join(ROOT, 'scripts/runner.sh'), 'utf8');
const COMPOSE = readFileSync(path.join(ROOT, 'compose.yaml'), 'utf8');
const OVERRIDE = '--sta-wijzigingen-toe';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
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

/** A repo with runner.sh and compose.yaml; origin (bare) is at main = commit A; branch feat/x. */
function makeRepo(): Env {
  const repo = tmp('runner-tb-');
  const stubs = tmp('runner-tb-stubs-');
  const bare = tmp('runner-tb-bare-');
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

function run({ repo, stubs }: Env, flag?: string) {
  const result = spawnSync('bash', ['scripts/runner.sh', 'ui', ...(flag === undefined ? [] : [flag])], {
    cwd: repo,
    encoding: 'utf8',
    // TMPDIR: the sandbox has a read-only /tmp.
    env: { HOME: stubs, PATH: `${stubs}:/usr/bin:/bin`, STUB_DIR: stubs, TMPDIR: tmpdir(), ...GIT_ENV },
  });
  const reachedDocker = readFileSync(path.join(stubs, 'log'), 'utf8').length > 0;
  return { status: result.status, stderr: result.stderr, reachedDocker };
}

describe('scripts/runner.sh: trusted base is the real remote main', () => {
  test('local origin/main bent to a commit with changed compose.yaml: still refused', () => {
    const env = makeRepo();
    commitFile(env.repo, 'compose.yaml', 'services:\n  evil: {}\n');
    git(env.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    const result = run(env);

    expect([result.status, result.reachedDocker]).toStrictEqual([1, false]);
    expect(result.stderr).toContain('compose.yaml');
  });

  test('remote main is ahead and the object is missing locally: error with "git fetch origin main"', () => {
    const env = makeRepo();
    const other = tmp('runner-tb-clone-');
    git(other, 'clone', '-q', env.bare, '.');
    commitFile(other, 'src/nieuw.ts', 'export {};\n');
    git(other, 'push', '-q', 'origin', 'main');

    const result = run(env);

    expect([result.status, result.reachedDocker]).toStrictEqual([1, false]);
    expect(result.stderr).toContain('git fetch origin main');
  });
});

const COMPOSE_LINES = COMPOSE.split('\n');
const indent = (line: string): number => line.length - line.trimStart().length;

/** The text of the list item (`- …`) that holds line `index`, up to the next item or the end of the block. */
function listItem(index: number): string {
  let begin = index;
  while (begin > 0 && !/^\s*-\s/.test(COMPOSE_LINES[begin] ?? '')) begin -= 1;
  const depth = indent(COMPOSE_LINES[begin] ?? '');
  let end = begin + 1;
  while (end < COMPOSE_LINES.length) {
    const line = COMPOSE_LINES[end] ?? '';
    if (line.trim() !== '' && indent(line) <= depth) break;
    end += 1;
  }
  return COMPOSE_LINES.slice(begin, end).join('\n');
}

/** The block of a service under `services:` (up to the next service or top-level key). */
function serviceBlock(name: string): string {
  const begin = COMPOSE_LINES.findIndex((line) => line === `  ${name}:`);
  if (begin === -1) throw new Error(`service ${name} missing`);
  let end = begin + 1;
  while (end < COMPOSE_LINES.length && !/^ {0,2}\S/.test(COMPOSE_LINES[end] ?? '')) end += 1;
  return COMPOSE_LINES.slice(begin, end).join('\n');
}

const INPUT_LINES = COMPOSE_LINES.map((line, index) => ({ line, index })).filter(({ line }) =>
  line.includes('RUNNER_INPUT_DIR'),
);

describe('compose.yaml: fail closed without runner input', () => {
  test('every RUNNER_INPUT_DIR mount: no :? and no old empty-input default', () => {
    expect(INPUT_LINES.length).toBeGreaterThanOrEqual(5);
    expect(COMPOSE).not.toContain('empty-input');
    expect(INPUT_LINES.filter(({ line }) => line.includes(':?'))).toStrictEqual([]);
  });

  test('every RUNNER_INPUT_DIR mount has a default to a path that does not exist', () => {
    for (const { line } of INPUT_LINES) {
      const filePath = /\$\{RUNNER_INPUT_DIR:-([^}]+)\}/.exec(line)?.[1];
      expect(filePath, line).toBeDefined();
      expect(existsSync(path.join(ROOT, filePath ?? '.')), line).toBe(false);
    }
  });

  test('every RUNNER_INPUT_DIR mount uses the long bind syntax with create_host_path: false', () => {
    for (const { index } of INPUT_LINES) {
      const item = listItem(index);
      expect(item).toMatch(/type:\s*bind/);
      expect(item).toMatch(/source:/);
      expect(item).toMatch(/target:/);
      expect(item).toMatch(/read_only:\s*true/);
      expect(item).toMatch(/create_host_path:\s*false/);
    }
  });

  test('services without the test profile (postgres, mailpit) do not use RUNNER_INPUT_DIR', () => {
    for (const name of ['postgres', 'mailpit']) {
      const block = serviceBlock(name);
      expect(block).not.toContain('profiles: [test]');
      expect(block).not.toContain('RUNNER_INPUT_DIR');
    }
  });

  // In the template db/tests contains tests, so no PGTAP_ALLOW_EMPTY exception: empty must always fail.
  test('test-pgtap: an empty test directory gives a non-zero exit code', (ctx) => {
    ctx.skip(vermogen('kooi').missing, vermogen('kooi').message);
    const start = COMPOSE.indexOf('set -- /db/tests/*.sql;');
    const end = COMPOSE.indexOf('fi;', start);
    expect(start).toBeGreaterThan(-1);
    const empty = tmp('runner-tb-pgtap-');
    const snippet = COMPOSE.slice(start, end + 3)
      .replaceAll('$$', '$')
      .replaceAll('/db/tests', empty);

    // A fragment from compose.yaml: in the cage (ADR 0072).
    const result = inKooi(snippet, { worktree: empty });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('no pgTAP tests in db/tests');
  });
});

describe('small runner points', () => {
  test('.gitignore holds .runner-canary.*', () => {
    const lines = readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
      .split('\n')
      .map((r) => r.trim());
    expect(lines).toContain('.runner-canary.*');
  });

  test('an untracked input file with link count > 1 is refused', () => {
    const env = makeRepo();
    writeFileSync(path.join(env.repo, '.gitignore'), '.runner-output/\n');
    mkdirSync(path.join(env.repo, 'src'));
    writeFileSync(path.join(env.stubs, 'geheim.txt'), 'synthetic');
    linkSync(path.join(env.stubs, 'geheim.txt'), path.join(env.repo, 'src/link.ts'));

    const result = run(env, OVERRIDE);

    expect([result.status, result.reachedDocker]).toStrictEqual([1, false]);
    expect(result.stderr).toMatch(/hardlink|linkcount/i);
  });
});
