import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import * as context from '../../rails/hooks/lib/rolhek-context.mjs';
import { rolhekContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide } from '../../rails/hooks/lib/rolhek.mjs';

// Lesson #927: a migration is committed when it is in the TIP of the anchor or of origin/main, never via HEAD.
// A developer can move HEAD (`checkout --orphan`, `reset --soft`); a migration of main must not become writable then.
const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};
const MAIN_MIGRATIE = 'db/migrations/20260101000000_x.sql';
const BRANCH_MIGRATIE = 'db/migrations/20260102000000_y.sql';
const dirs: string[] = [];

beforeEach(() => {
  Reflect.deleteProperty(process.env, 'RAILS_ANKER');
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commitBestand(root: string, rel: string, inhoud: string) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), inhoud);
  git(root, 'add', '--', rel);
  git(root, 'commit', '-q', '-m', rel);
}

/** Repo with gates.json (commit `voor`), then main's migration (commit `main`); optionally also main on origin/main. */
function repo(origin: boolean) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-mig-basis-')));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  commitBestand(root, '.claude/gates.json', readFileSync('.claude/gates.json', 'utf8'));
  const voor = git(root, 'rev-parse', 'HEAD');
  commitBestand(root, MAIN_MIGRATIE, 'create table a();\n');
  const main = git(root, 'rev-parse', 'HEAD');
  if (origin) git(root, 'update-ref', 'refs/remotes/origin/main', main);
  return { root, voor, main };
}

// The export is new: first check that it exists, so the base fails on an assertion and not on loading (lesson #892).
function migratieGecommit(root: string, basis: string | null): (rel: string) => unknown {
  expect(context).toHaveProperty('migratieGecommit');
  const functie: unknown = Reflect.get(context, 'migratieGecommit');
  if (typeof functie !== 'function') throw new Error('migratieGecommit is not a function');
  const toets: unknown = Reflect.apply(functie, undefined, [root, basis]);
  if (typeof toets !== 'function') throw new Error('migratieGecommit does not return a function');
  return (rel) => {
    const uitkomst: unknown = Reflect.apply(toets, undefined, [rel]);
    return uitkomst;
  };
}

describe('migratieGecommit against real git: tip of the anchor and origin/main, never HEAD', () => {
  test('a migration of origin/main is committed, a migration that is only on the branch is not', () => {
    const { root } = repo(true);
    git(root, 'switch', '-q', '-c', 'feat');
    commitBestand(root, BRANCH_MIGRATIE, 'create table b();\n');
    const gecommit = migratieGecommit(root, null);
    expect(gecommit(MAIN_MIGRATIE)).toBe(true);
    expect(gecommit(BRANCH_MIGRATIE)).toBe(false);
  });

  test('moving HEAD (checkout --orphan) does not make the migration of main writable', () => {
    const { root } = repo(true);
    git(root, 'checkout', '-q', '--orphan', 'tmp');
    expect(migratieGecommit(root, null)(MAIN_MIGRATIE)).toBe(true);
  });

  test('resetting HEAD (reset --soft to before the migration) does not make the migration of main writable', () => {
    const { root, voor } = repo(true);
    git(root, 'switch', '-q', '-c', 'feat');
    git(root, 'reset', '-q', '--soft', voor);
    expect(migratieGecommit(root, null)(MAIN_MIGRATIE)).toBe(true);
  });

  test('review #927: a local branch origin/main does not shadow the remote-tracking ref', () => {
    const { root, voor } = repo(true);
    git(root, 'update-ref', 'refs/heads/origin/main', voor);
    expect(migratieGecommit(root, null)(MAIN_MIGRATIE)).toBe(true);
  });

  test('without origin the anchor counts: the migration of main is committed, a branch migration is not', () => {
    const { root, main } = repo(false);
    git(root, 'switch', '-q', '-c', 'feat');
    commitBestand(root, BRANCH_MIGRATIE, 'create table b();\n');
    const gecommit = migratieGecommit(root, main);
    expect(gecommit(MAIN_MIGRATIE)).toBe(true);
    expect(gecommit(BRANCH_MIGRATIE)).toBe(false);
  });

  test('without origin and without an anchor: zonder-origin for a migration in HEAD or on disk, false for an unknown path', () => {
    const { root } = repo(false);
    const OP_SCHIJF = 'db/migrations/20260103000000_z.sql';
    writeFileSync(path.join(root, OP_SCHIJF), 'create table c();\n');
    const gecommit = migratieGecommit(root, null);
    expect(gecommit(MAIN_MIGRATIE)).toBe('zonder-origin');
    expect(gecommit(OP_SCHIJF)).toBe('zonder-origin');
    expect(gecommit('db/migrations/20269999000000_bestaat_niet.sql')).toBe(false);
  });
});

describe('decide with the real ctx of rolhekContext', () => {
  test('developer Edit on a migration of main after checkout --orphan: deny for a committed migration', () => {
    const { root } = repo(true);
    git(root, 'checkout', '-q', '--orphan', 'tmp');
    const d = decide(
      {
        tool_name: 'Edit',
        tool_input: { file_path: path.join(root, MAIN_MIGRATIE), old_string: 'table a', new_string: 'table b' },
        agent_type: 'developer',
      },
      rolhekContext(root, root),
    );
    expect(d.deny.some((m) => m.includes('is a committed migration'))).toBe(true);
  });
});
