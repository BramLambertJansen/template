import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { geenBasisTekst } from '../../scripts/kit/basis.mjs';
import { classify } from '../../scripts/kit/docs-lane.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// Spec docs-lane (docs/template/specs/docs-lane.md): which changes count as docs-only, and what the CLI writes.
const CLI = path.join(import.meta.dirname, '../../scripts/kit/docs-lane.mjs');
const BUDGET = '.kit/budget.json';
const GONE = '000000';
const PLAIN = '100644';

type Change = { path: string; oldMode: string; newMode: string };

const changed = (file: string, oldMode = PLAIN, newMode = PLAIN): Change => ({ path: file, oldMode, newMode });
const added = (file: string): Change => changed(file, GONE, PLAIN);
const deleted = (file: string): Change => changed(file, PLAIN, GONE);
const notDocs = (file: string): string => `docs-lane: full (${JSON.stringify(file)} is not a docs-only change)`;

describe('docs-lane/AC-1: only Markdown under docs/', () => {
  test.each([
    ['a new file', [added('docs/template/specs/new.md')]],
    ['a changed file', [changed('docs/framework.md')]],
    ['a deleted file', [deleted('docs/adr/0001-old.md')]],
    ['new, changed and deleted together', [added('docs/a.md'), changed('docs/deep/er/b.md'), deleted('docs/c.md')]],
    ['names beside docs/operations/', [changed('docs/operations.md'), changed('docs/operations-old/a.md')]],
    ['a name with a space and an accent', [added('docs/een ontwerp né.md')]],
  ])('docs-lane/AC-1 %s gives the docs lane with the number of files', (_case, changes) => {
    expect(classify(changes)).toStrictEqual({
      lane: 'docs',
      line: `docs-lane: docs (${String(changes.length)} changed files, all documents)`,
    });
  });

  test.each([
    ['changed', changed(BUDGET)],
    ['new', added(BUDGET)],
    ['deleted', deleted(BUDGET)],
  ])('docs-lane/AC-1 a %s .kit/budget.json may come along, before or after the document', (_case, budget) => {
    const document = changed('docs/a.md');
    for (const changes of [
      [budget, document],
      [document, budget],
    ]) {
      const result = classify(changes);

      expect(result.lane).toBe('docs');
      expect(result.line).toMatch(/^docs-lane: docs \(\d+ changed files, all documents\)$/);
    }
  });
});

describe('docs-lane/AC-2: one other path makes the lane full', () => {
  test.each([
    'src/api/server.ts',
    'test/scripts/docs-lane.test.ts',
    'scripts/kit/docs-lane.mjs',
    '.github/workflows/ci.yml',
    'AGENTS.md',
    'README.md',
    'test/docs/readme.md',
    'src/docs/a.md',
    'docsx/a.md',
    'docs/ontwerp/tokens.json',
    'docs/a.mdx',
    'docs/a.md.sh',
    '.kit/other.json',
    'docs/.kit/budget.json',
  ])('docs-lane/AC-2 %s next to a document: full, and the reason names it', (file) => {
    expect(classify([changed('docs/a.md'), changed(file), changed(BUDGET)])).toStrictEqual({
      lane: 'full',
      line: notDocs(file),
    });
  });

  test.each([added('src/new.ts'), deleted('src/old.ts')])(
    'docs-lane/AC-2 a new or deleted code file counts too: $path',
    (change) => {
      expect(classify([change, changed('docs/a.md')])).toStrictEqual({ lane: 'full', line: notDocs(change.path) });
    },
  );

  test('docs-lane/AC-2 the reason names the first such path', () => {
    const changes = [changed('docs/a.md'), changed('src/z.ts'), changed('src/a.ts')];

    expect(classify(changes).line).toBe(notDocs('src/z.ts'));
  });

  test('docs-lane/AC-2 a line break in the name stays on one line, escaped', () => {
    const file = 'src/a\r\n::error::injected.ts';

    const result = classify([changed('docs/a.md'), changed(file)]);

    expect(result).toStrictEqual({ lane: 'full', line: notDocs(file) });
    expect(result.line.split(/[\r\n]/)).toHaveLength(1);
  });
});

describe('docs-lane/AC-3: docs/operations/ is never docs-only', () => {
  const operations = ['docs/operations/agent-doorloop.md', 'docs/operations/deep/er.md', 'docs/operations/x.json'];

  test.each(operations)('docs-lane/AC-3 %s alone, next to documents, new and deleted: full', (file) => {
    for (const changes of [
      [changed(file)],
      [added(file)],
      [deleted(file)],
      [changed('docs/a.md'), changed(file), changed(BUDGET)],
    ]) {
      expect(classify(changes)).toStrictEqual({ lane: 'full', line: notDocs(file) });
    }
  });
});

describe('docs-lane/AC-4: other modes, nothing, or only the budget', () => {
  const modes: [string, string, string][] = [
    ['a new symlink', GONE, '120000'],
    ['a deleted symlink', '120000', GONE],
    ['a file that became a symlink', PLAIN, '120000'],
    ['a symlink that became a file', '120000', PLAIN],
    ['a new executable', GONE, '100755'],
    ['a file that became executable', PLAIN, '100755'],
    ['an executable that became plain', '100755', PLAIN],
    ['a new submodule', GONE, '160000'],
    ['a removed submodule', '160000', GONE],
  ];

  test.each(modes)('docs-lane/AC-4 %s on a docs path: full', (_case, oldMode, newMode) => {
    const changes = [changed('docs/a.md'), changed('docs/b.md', oldMode, newMode)];

    expect(classify(changes)).toStrictEqual({ lane: 'full', line: notDocs('docs/b.md') });
  });

  test.each(modes)('docs-lane/AC-4 %s on .kit/budget.json does not come along', (_case, oldMode, newMode) => {
    const changes = [changed('docs/a.md'), changed(BUDGET, oldMode, newMode)];

    expect(classify(changes)).toStrictEqual({ lane: 'full', line: notDocs(BUDGET) });
  });

  test('docs-lane/AC-4 an empty list: full', () => {
    expect(classify([])).toStrictEqual({ lane: 'full', line: 'docs-lane: full (no changed files)' });
  });

  test('docs-lane/AC-4 only .kit/budget.json: full', () => {
    expect(classify([changed(BUDGET)])).toStrictEqual({
      lane: 'full',
      line: 'docs-lane: full (only .kit/budget.json changed)',
    });
  });
});

// AC-5: the CLI on real temporary repositories. Each case stays in its own directory.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function newDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-lane-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'repo'));
  return dir;
}

// Not process.env: in CI it holds the GITHUB_OUTPUT and GITHUB_STEP_SUMMARY of the job that runs this test.
const baseEnv = (dir: string): Record<string, string> => ({
  ...GIT_ENV,
  PATH: process.env['PATH'] ?? '/usr/bin:/bin',
  HOME: dir,
});

function git(dir: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd: path.join(dir, 'repo'),
    encoding: 'utf8',
    env: baseEnv(dir),
  });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}

function write(dir: string, file: string, content = `${file}\n`): void {
  const target = path.join(dir, 'repo', file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function commit(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'change');
}

const START = ['src/code.ts', 'docs/a.md', 'docs/old.md', BUDGET];

/** A repository with `origin/main` at a first commit and a feature branch checked out. */
function branch(): string {
  const dir = newDir();
  git(dir, 'init', '-q', '-b', 'main');
  for (const file of START) write(dir, file);
  commit(dir);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  return dir;
}

type Run = { code: number | null; stdout: string; stderr: string; output: string; summary: string };

const read = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function run(dir: string, env: Record<string, string | undefined> = {}): Run {
  const output = path.join(dir, 'output');
  const summary = path.join(dir, 'summary');
  const merged: Record<string, string | undefined> = {
    ...baseEnv(dir),
    EVENT: 'pull_request',
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary,
    ...env,
  };
  const r = spawnSync(process.execPath, [CLI], {
    cwd: path.join(dir, 'repo'),
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)),
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, output: read(output), summary: read(summary) };
}

function expectDecision(result: Run, lane: 'docs' | 'full', line: string): void {
  expect(result.code, result.stdout + result.stderr).toBe(0);
  expect(result.output).toBe(`lane=${lane}\n`);
  expect(result.stdout).toBe(`${line}\n`);
  expect(result.summary).toBe(`${line}\n`);
}

const docsLine = (count: number): string => `docs-lane: docs (${String(count)} changed files, all documents)`;

describe('docs-lane/AC-5: the CLI on a real repository', () => {
  test('docs-lane/AC-5 a docs-only branch (new, changed, deleted): lane=docs', () => {
    const dir = branch();
    write(dir, 'docs/new.md');
    write(dir, 'docs/a.md', 'other\n');
    rmSync(path.join(dir, 'repo/docs/old.md'));
    commit(dir);

    expectDecision(run(dir), 'docs', docsLine(3));
  });

  test('docs-lane/AC-5 a code file renamed to docs/x.md: full, naming the code file', () => {
    const dir = branch();
    git(dir, 'config', 'diff.renames', 'true');
    renameSync(path.join(dir, 'repo/src/code.ts'), path.join(dir, 'repo/docs/x.md'));
    commit(dir);

    expectDecision(run(dir), 'full', notDocs('src/code.ts'));
  });

  test('docs-lane/AC-5 code in an earlier commit of the branch still counts after a docs commit', () => {
    const dir = branch();
    write(dir, 'src/code.ts', 'other\n');
    commit(dir);
    write(dir, 'docs/a.md', 'other\n');
    commit(dir);

    expectDecision(run(dir), 'full', notDocs('src/code.ts'));
  });

  test('docs-lane/AC-5 code that main gained after the branch point does not count', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    commit(dir);
    git(dir, 'checkout', '-q', 'main');
    write(dir, 'src/code.ts', 'moved on\n');
    commit(dir);
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'checkout', '-q', 'feat/x');

    expectDecision(run(dir), 'docs', docsLine(1));
  });

  test('docs-lane/AC-5 the output is appended to what GITHUB_OUTPUT holds', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    commit(dir);
    writeFileSync(path.join(dir, 'output'), 'earlier=1\n');

    const result = run(dir);

    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe('earlier=1\nlane=docs\n');
  });

  test('docs-lane/AC-5 without GITHUB_STEP_SUMMARY it still decides', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    commit(dir);

    const result = run(dir, { GITHUB_STEP_SUMMARY: undefined });

    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe('lane=docs\n');
  });
});

describe('docs-lane/AC-5: events and bases that give full', () => {
  test.each(['push', 'merge_group', 'pull_request_target', 'workflow_dispatch', '', undefined])(
    'docs-lane/AC-5 EVENT %s on a docs-only branch: full',
    (event) => {
      const dir = branch();
      write(dir, 'docs/a.md', 'other\n');
      commit(dir);

      expectDecision(run(dir, { EVENT: event }), 'full', 'docs-lane: full (not a pull request)');
    },
  );

  test('docs-lane/AC-5 a repository without origin/main: full with the message of basis.mjs', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    commit(dir);
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    expectDecision(run(dir), 'full', `docs-lane: full (${geenBasisTekst()})`);
  });

  test('docs-lane/AC-5 a first commit has nothing to compare with: full', () => {
    const dir = newDir();
    git(dir, 'init', '-q', '-b', 'main');
    write(dir, 'docs/a.md');
    commit(dir);
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    expectDecision(run(dir), 'full', 'docs-lane: full (no base: the first commit has nothing to compare with)');
  });

  test('docs-lane/AC-5 a branch whose commit changes nothing: full', () => {
    const dir = branch();
    commit(dir);

    expectDecision(run(dir), 'full', 'docs-lane: full (no changed files)');
  });
});

function addLink(dir: string): void {
  symlinkSync('a.md', path.join(dir, 'repo/docs/link.md'));
}

function makeExecutable(dir: string): void {
  chmodSync(path.join(dir, 'repo/docs/a.md'), 0o755);
}

describe('docs-lane/AC-2 and AC-4: what git reports for real', () => {
  test('docs-lane/AC-2 a file name with a line break gives one line and no workflow command', () => {
    const dir = branch();
    const file = 'src/a\n::error::injected.ts';
    write(dir, file);
    commit(dir);

    expectDecision(run(dir), 'full', notDocs(file));
  });

  test.each([
    ['a symlink', addLink, 'docs/link.md'],
    ['an executable file', makeExecutable, 'docs/a.md'],
  ])('docs-lane/AC-4 %s under docs/: full', (_case, change, file) => {
    const dir = branch();
    change(dir);
    commit(dir);

    expectDecision(run(dir), 'full', notDocs(file));
  });

  test('docs-lane/AC-4 a submodule on a docs path counts, also with diff.ignoreSubmodules=all', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    git(dir, 'add', '-A');
    git(dir, 'update-index', '--add', '--cacheinfo', `160000,${git(dir, 'rev-parse', 'HEAD')},docs/sub.md`);
    git(dir, 'commit', '-q', '--no-verify', '-m', 'submodule');
    git(dir, 'config', 'diff.ignoreSubmodules', 'all');

    expectDecision(run(dir), 'full', notDocs('docs/sub.md'));
  });
});

// Every failure case first proves on the same repository that the CLI does decide, so that "it failed" says something.
function docsBranch(): string {
  const dir = branch();
  write(dir, 'docs/a.md', 'other\n');
  commit(dir);
  expectDecision(run(dir), 'docs', docsLine(1));
  rmSync(path.join(dir, 'output'));
  return dir;
}

describe('docs-lane/AC-5: errors end without a lane', () => {
  test('docs-lane/AC-5 a missing GITHUB_OUTPUT: exit code other than 0', () => {
    const dir = docsBranch();

    const result = run(dir, { GITHUB_OUTPUT: undefined });

    expect(result.code, result.stdout + result.stderr).not.toBe(0);
    expect(result.output).toBe('');
  });

  test('docs-lane/AC-5 a failing git diff (the tree of the base is gone): exit code other than 0, no lane', () => {
    const dir = docsBranch();
    const tree = git(dir, 'rev-parse', 'origin/main^{tree}');
    rmSync(path.join(dir, 'repo/.git/objects', tree.slice(0, 2), tree.slice(2)), { force: true });

    const result = run(dir);

    expect(result.code, result.stdout + result.stderr).not.toBe(0);
    expect(result.output).toBe('');
  });

  test('docs-lane/AC-5 an unknown line in the diff: exit code other than 0, no lane', () => {
    const dir = docsBranch();
    const real = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    // A git that answers only the raw diff with something else; every other call is the real git.
    writeFileSync(
      path.join(bin, 'git'),
      `#!/bin/sh\nfor a in "$@"; do [ "$a" = "--raw" ] && { printf 'not a diff line\\0docs/a.md\\0'; exit 0; }; done\nexec '${real}' "$@"\n`,
    );
    chmodSync(path.join(bin, 'git'), 0o755);

    const result = run(dir, { PATH: `${bin}:${process.env['PATH'] ?? ''}` });

    expect(result.code, result.stdout + result.stderr).not.toBe(0);
    expect(result.output).toBe('');
  });
});

describe('budget-per-pr/AC-6: the budget file is gone and is no document', () => {
  test('budget-per-pr/AC-6: .kit/budget.json does not exist', () => {
    expect(existsSync(path.join(import.meta.dirname, '../..', BUDGET))).toBe(false);
  });

  test.each([added(BUDGET), changed(BUDGET), deleted(BUDGET)])(
    'budget-per-pr/AC-6: the file next to a document gives full (%o)',
    (change) => {
      expect(classify([changed('docs/a.md'), change])).toStrictEqual({ lane: 'full', line: notDocs(BUDGET) });
    },
  );

  test('budget-per-pr/AC-6: the file alone gives full and is named like any other file', () => {
    expect(classify([changed(BUDGET)])).toStrictEqual({ lane: 'full', line: notDocs(BUDGET) });
  });

  test('budget-per-pr/AC-6: a branch that deletes the file next to a document: lane=full', () => {
    const dir = branch();
    write(dir, 'docs/a.md', 'other\n');
    rmSync(path.join(dir, 'repo', BUDGET));
    commit(dir);

    expectDecision(run(dir), 'full', notDocs(BUDGET));
  });
});
