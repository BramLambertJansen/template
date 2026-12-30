import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import * as context from '../../rails/hooks/lib/role-gate-context.mjs';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide } from '../../rails/hooks/lib/role-gate.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// Lesson #927: a migration is committed when it is in the TIP of the anchor or of origin/main, never via HEAD.
// A developer can move HEAD (`checkout --orphan`, `reset --soft`); a migration of main must not become writable then.
const MAIN_MIGRATION = 'db/migrations/20260101000000_x.sql';
const BRANCH_MIGRATION = 'db/migrations/20260102000000_y.sql';
const dirs: string[] = [];

beforeEach(() => {
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commitFile(root: string, rel: string, content: string) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content);
  git(root, 'add', '--', rel);
  git(root, 'commit', '-q', '-m', rel);
}

/** Repo with gates.json (commit `before`), then main's migration (commit `main`); optionally also main on origin/main. */
function repo(origin: boolean) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-mig-basis-')));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  commitFile(root, '.claude/gates.json', readFileSync('.claude/gates.json', 'utf8'));
  const before = git(root, 'rev-parse', 'HEAD');
  commitFile(root, MAIN_MIGRATION, 'create table a();\n');
  const main = git(root, 'rev-parse', 'HEAD');
  if (origin) git(root, 'update-ref', 'refs/remotes/origin/main', main);
  return { root, before, main };
}

// The export is new: first check that it exists, so the base fails on an assertion and not on loading (lesson #892).
function migrationCommitted(root: string, base: string | null): (rel: string) => unknown {
  expect(context).toHaveProperty('migrationCommitted');
  const fn: unknown = Reflect.get(context, 'migrationCommitted');
  if (typeof fn !== 'function') throw new Error('migrationCommitted is not a function');
  const check: unknown = Reflect.apply(fn, undefined, [root, base]);
  if (typeof check !== 'function') throw new Error('migrationCommitted does not return a function');
  return (rel) => {
    const outcome: unknown = Reflect.apply(check, undefined, [rel]);
    return outcome;
  };
}

describe('migrationCommitted against real git: tip of the anchor and origin/main, never HEAD', () => {
  test('a migration of origin/main is committed, a migration that is only on the branch is not', () => {
    const { root } = repo(true);
    git(root, 'switch', '-q', '-c', 'feat');
    commitFile(root, BRANCH_MIGRATION, 'create table b();\n');
    const committed = migrationCommitted(root, null);
    expect(committed(MAIN_MIGRATION)).toBe(true);
    expect(committed(BRANCH_MIGRATION)).toBe(false);
  });

  test('moving HEAD (checkout --orphan) does not make the migration of main writable', () => {
    const { root } = repo(true);
    git(root, 'checkout', '-q', '--orphan', 'tmp');
    expect(migrationCommitted(root, null)(MAIN_MIGRATION)).toBe(true);
  });

  test('resetting HEAD (reset --soft to before the migration) does not make the migration of main writable', () => {
    const { root, before } = repo(true);
    git(root, 'switch', '-q', '-c', 'feat');
    git(root, 'reset', '-q', '--soft', before);
    expect(migrationCommitted(root, null)(MAIN_MIGRATION)).toBe(true);
  });

  test('review #927: a local branch origin/main does not shadow the remote-tracking ref', () => {
    const { root, before } = repo(true);
    git(root, 'update-ref', 'refs/heads/origin/main', before);
    expect(migrationCommitted(root, null)(MAIN_MIGRATION)).toBe(true);
  });

  test('without origin the anchor counts: the migration of main is committed, a branch migration is not', () => {
    const { root, main } = repo(false);
    git(root, 'switch', '-q', '-c', 'feat');
    commitFile(root, BRANCH_MIGRATION, 'create table b();\n');
    const committed = migrationCommitted(root, main);
    expect(committed(MAIN_MIGRATION)).toBe(true);
    expect(committed(BRANCH_MIGRATION)).toBe(false);
  });

  test('without origin and without an anchor: zonder-origin for a migration in HEAD or on disk, false for an unknown path', () => {
    const { root } = repo(false);
    const ON_DISK = 'db/migrations/20260103000000_z.sql';
    writeFileSync(path.join(root, ON_DISK), 'create table c();\n');
    const committed = migrationCommitted(root, null);
    expect(committed(MAIN_MIGRATION)).toBe('without-origin');
    expect(committed(ON_DISK)).toBe('without-origin');
    expect(committed('db/migrations/20269999000000_bestaat_niet.sql')).toBe(false);
  });
});

describe('decide with the real ctx of roleGateContext', () => {
  test('developer Edit on a migration of main after checkout --orphan: deny for a committed migration', () => {
    const { root } = repo(true);
    git(root, 'checkout', '-q', '--orphan', 'tmp');
    const d = decide(
      {
        tool_name: 'Edit',
        tool_input: { file_path: path.join(root, MAIN_MIGRATION), old_string: 'table a', new_string: 'table b' },
        agent_type: 'developer',
      },
      roleGateContext(root, root),
    );
    expect(d.deny.some((m) => m.includes('is a committed migration'))).toBe(true);
  });
});
