import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { worktreeChanges } from '../../rails/hooks/lib/worktree-changes.mjs';

// Spec reviewer-verdict AC-17: the changes of a worktree that block, on a temporary repository.
const root = process.cwd();
const temp = (name: string) => mkdtempSync(path.join(tmpdir(), name));

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A clean repository whose base commit (also origin/main) has `worktreeIgnore`. */
function repository() {
  const dir = temp('worktree-changes-');
  git(dir, 'init', '-b', 'feat/x');
  mkdirSync(path.join(dir, '.claude'));
  writeFileSync(path.join(dir, '.claude', 'gates.json'), JSON.stringify({ worktreeIgnore: ['.claude/loop-notes/'] }));
  writeFileSync(path.join(dir, '.gitignore'), '.reviewpakket/\n');
  writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { dir, base: git(dir, 'rev-parse', 'HEAD') };
}

function changes(context: { root: string; base: string }) {
  try {
    return worktreeChanges(context);
  } catch (error) {
    return expect.fail(`threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const after = (change: (dir: string) => void) => {
  const { dir, base } = repository();
  change(dir);
  return changes({ root: dir, base });
};

const write = (file: string, content: string) => (dir: string) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
};

describe('reviewer-verdict/AC-17: worktreeChanges', () => {
  test.each<[string, (dir: string) => void]>([
    ['a clean worktree', () => undefined],
    ['an untracked empty .bashrc', write('.bashrc', '')],
    ['an untracked path on worktreeIgnore of the base', write('.claude/loop-notes/x.md', 'x')],
    [
      'a node_modules symlink',
      (dir) => {
        symlinkSync(temp('modules-'), path.join(dir, 'node_modules'));
      },
    ],
  ])('reviewer-verdict/AC-17: [] for %s', (_name, change) => {
    expect(after(change)).toStrictEqual([]);
  });

  test.each<[string, (dir: string) => void, string]>([
    ['a changed tracked file', write('a.txt', 'b\n'), 'a.txt'],
    ['an untracked file', write('b.txt', 'b\n'), 'b.txt'],
    ['a .bashrc with content', write('.bashrc', 'x\n'), '.bashrc'],
  ])('reviewer-verdict/AC-17: the path for %s', (_name, change, file) => {
    expect(after(change)).toStrictEqual([file]);
  });

  test('reviewer-verdict/AC-17: worktreeIgnore comes from the base, not from the worktree', () => {
    const changed = after((dir) => {
      write('.claude/gates.json', JSON.stringify({ worktreeIgnore: ['b.txt'] }))(dir);
      write('b.txt', 'b\n')(dir);
    });

    expect(changed?.toSorted()).toStrictEqual(['.claude/gates.json', 'b.txt']);
  });

  test('reviewer-verdict/AC-17: a warning on stderr with exit 0 is no change', () => {
    const { dir, base } = repository();
    const loop = path.join(temp('loop-'), 'excludes');
    symlinkSync(loop, loop);
    git(dir, 'config', 'core.excludesFile', loop);
    const probe = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' });
    expect({ status: probe.status, warned: probe.stderr.includes('warning:') }).toStrictEqual({
      status: 0,
      warned: true,
    });

    expect(changes({ root: dir, base })).toStrictEqual([]);
  });

  test('reviewer-verdict/AC-17: null outside a repository', () => {
    expect(changes({ root: temp('no-repo-'), base: 'a'.repeat(40) })).toBeNull();
  });

  test('reviewer-verdict/AC-17: the real hook records an approval with the empty .bashrc in place', () => {
    const { dir, base } = repository();
    writeFileSync(path.join(dir, '.bashrc'), '');
    const pkg = '## Signals\n\n- tests changed: 0\n';
    mkdirSync(path.join(dir, '.reviewpakket'));
    writeFileSync(path.join(dir, '.reviewpakket', `feat-x-${base.slice(0, 7)}.md`), pkg);
    const payload = {
      agent_type: 'reviewer',
      agent_id: 'a1',
      cwd: dir,
      session_id: 'sess-verdict',
      last_assistant_message: `## Findings\nNo blocking findings.\nVerdict: approved ${base}\n`,
    };

    spawnSync('node', [path.join(root, 'rails/hooks/workflow.mjs'), 'subagent-stop'], {
      cwd: root,
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, METRICS_DIR: temp('verdict-meting-') },
    });

    const file = path.join(dir, '.git', 'werkstraat', 'verdicts', `${base}-a1.json`);
    const record: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    expect(record).toStrictEqual({ verdict: 'approved', package: createHash('sha256').update(pkg).digest('hex') });
  });
});
