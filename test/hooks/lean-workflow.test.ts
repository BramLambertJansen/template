import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { changedFiles, subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function developer(changed: string[], failure = '') {
  const calls: string[] = [];
  const result = subagentStop(
    { agent_type: 'developer' },
    {
      changed: () => changed,
      read: () => null,
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        return { code: failure !== '' && line.includes(failure) ? 1 : 0, output: line };
      },
    },
  );
  return { calls, result };
}

test('developer gets targeted feedback without repeating a full end gate', () => {
  const { result, calls } = developer(['src/a.ts', 'docs/example.md']);
  expect(result).toStrictEqual({});
  expect(calls).toStrictEqual([
    'pnpm exec tsc -b',
    'pnpm exec eslint --max-warnings 0 --no-warn-ignored src/a.ts',
    'pnpm exec vitest related --run --project unit --project web src/a.ts',
  ]);
});

test.each(['tsc', 'eslint', 'vitest'])('developer cannot finish with a red targeted %s check', (failure) => {
  expect(developer(['src/a.ts'], failure).result.stdout).toContain('"decision":"block"');
});

test.each([{ changed: [] }, { changed: ['docs/example.md'] }])(
  'start no code feedback without changed code: $changed',
  ({ changed }) => {
    expect(developer(changed)).toStrictEqual({ calls: [], result: {} });
  },
);

// Git as a fake: the worktree (`status`, porcelain) and what the branch has committed since origin/main (`diff -z`).
function gitRun(committed: string[], options: { mergeBase?: number; diff?: number; status?: string } = {}) {
  return (command: string, args: readonly string[]) => {
    const line = [command, ...args].join(' ');
    if (command === 'git' && args.includes('status')) return { code: 0, output: options.status ?? '' };
    if (line.startsWith('git merge-base')) return { code: options.mergeBase ?? 0, output: 'abc123\n' };
    if (line.startsWith('git diff'))
      return { code: options.diff ?? 0, output: committed.map((file) => `${file}\0`).join('') };
    return { code: line.includes('tsc') ? 1 : 0, output: `${line}: error TS2322` };
  };
}

test('committed red code with a clean worktree: developer still gets feedback', () => {
  const run = gitRun(['src/a.ts', 'docs/b.md']);
  const result = subagentStop(
    { agent_type: 'developer' },
    { run, read: () => null, changed: () => changedFiles(run, () => true) },
  );

  expect(result.stdout).toContain('"decision":"block"');
  expect(result.stdout).toContain('TS2322');
});

test('changedFiles: worktree and branch diff deduplicated, deleted files left out, without origin/main only the worktree', () => {
  const both = gitRun(['src/a.ts', 'src/weg.ts', 'src/b.ts'], { status: '?? src/a.ts\n' });

  expect(changedFiles(both, (file) => file !== 'src/weg.ts')).toStrictEqual(['src/a.ts', 'src/b.ts']);
  expect(changedFiles(gitRun(['src/b.ts'], { mergeBase: 128 }), () => true)).toStrictEqual([]);
});

test('changedFiles: if git diff fails, the worktree stays', () => {
  const run = gitRun(['src/b.ts'], { diff: 128, status: ' M src/a.ts\n' });

  expect(changedFiles(run, () => true)).toStrictEqual(['src/a.ts']);
});

// Real git: paths with a space and non-ASCII come back unquoted, from the worktree and from the branch diff.
function realRun(dir: string) {
  return (command: string, args: readonly string[]) => {
    const result = spawnSync(command, [...args], { cwd: dir, encoding: 'utf8' });
    return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}` };
  };
}

test('changedFiles: paths with a space and non-ASCII characters from real git', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lean-paths-'));
  dirs.push(dir);
  const git = (...args: string[]) => {
    const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: dir });
    if (result.status !== 0) throw new Error(String(result.stderr));
  };
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'basis.md'), 'x\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(path.join(dir, 'gecommit met spatie é.ts'), 'export {};\n');
  git('add', '.');
  git('commit', '-qm', 'branch');
  writeFileSync(path.join(dir, 'nieuw ü.ts'), 'export {};\n');

  const files = changedFiles(realRun(dir), (file) => existsSync(path.join(dir, file)));

  expect(files.toSorted()).toStrictEqual(['gecommit met spatie é.ts', 'nieuw ü.ts']);
});

test('developer with stop_hook_active: no second round (the payload counts)', () => {
  const run = gitRun(['src/a.ts']);
  const deps = { run, read: () => null, changed: () => changedFiles(run, () => true) };

  expect(subagentStop({ agent_type: 'developer', stop_hook_active: true }, deps)).toStrictEqual({});
});

function prePush(status: number) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lean-pre-push-'));
  dirs.push(dir);
  const init = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
  if (init.status !== 0) throw new Error(init.stderr);
  copyFileSync('lefthook.yml', path.join(dir, 'lefthook.yml'));
  const add = spawnSync('git', ['add', 'lefthook.yml'], { cwd: dir, encoding: 'utf8' });
  if (add.status !== 0) throw new Error(add.stderr);
  const commit = spawnSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.test', 'commit', '-m', 'fixture'],
    {
      cwd: dir,
      encoding: 'utf8',
    },
  );
  if (commit.status !== 0) throw new Error(commit.stderr);
  const calls = path.join(dir, 'calls');
  writeFileSync(calls, '');
  const pnpm = path.join(dir, 'pnpm');
  writeFileSync(pnpm, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALLS_PATH"\nexit "$GATE_STATUS"\n');
  chmodSync(pnpm, 0o755);
  // The hook runs `mise exec -- pnpm …`; a real mise puts its own pnpm before this stub in PATH. The fake mise runs
  // only the command after `--`, so that the stub above counts.
  const mise = path.join(dir, 'mise');
  writeFileSync(mise, '#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n');
  chmodSync(mise, 0o755);
  const result = spawnSync(path.resolve('node_modules/.bin/lefthook'), ['run', 'pre-push', '--no-tty'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env['PATH'] ?? ''}`,
      CALLS_PATH: calls,
      GATE_STATUS: String(status),
    },
  });
  if (readFileSync(calls, 'utf8') === '') throw new Error(`${result.stdout}${result.stderr}`);
  return { status: result.status, calls: readFileSync(calls, 'utf8').trim().split('\n') };
}

// CHANGED (framework refactor, owner decision 16 December 2026): pre-push runs gate:push, gate:fast scoped to the
// branch's changes; CI runs the whole gate:fast.
test.each([0, 1])('the real pre-push config runs gate:push once and keeps result %i', (status) => {
  expect(prePush(status)).toStrictEqual({ status, calls: ['gate:push'] });
});
