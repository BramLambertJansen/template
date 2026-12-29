import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unknownWorktreeFiles, werkmapNegeer } from '../../scripts/kit/pr-verify.mjs';
import { gitFixtureEnv } from '../support/git-env.ts';

// ADR 0045 point 23: pr:verify refuses a dirty worktree, except untracked files under `werkmapNegeer`
// (from origin/main). Pure function: onbekendeWerkmapBestanden(statusPorcelain, negeer) → the paths that block.
const IGNORE = ['.claude/launch.json', '.claude/loop.md', '.claude/output-styles/', '.claude/routines/'];
const REPO = path.resolve(import.meta.dirname, '../..');

describe('onbekendeWerkmapBestanden: untracked under the list does not count', () => {
  test.each([
    '?? .claude/launch.json',
    '?? .claude/loop.md',
    '?? .claude/routines/dagelijks.md',
    '?? .claude/routines/diep/x.md',
    '?? .claude/output-styles/kort.md',
    '?? .claude/routines/',
  ])('%s: passes', (line) => {
    expect(unknownWorktreeFiles(`${line}\n`, IGNORE)).toStrictEqual([]);
  });

  test('an empty status is clean', () => {
    expect(unknownWorktreeFiles('', IGNORE)).toStrictEqual([]);
  });

  test('only the blocking path remains in a mix', () => {
    const status = '?? .claude/launch.json\n?? .mcp.json\n?? .claude/routines/a.md\n';

    expect(unknownWorktreeFiles(status, IGNORE)).toStrictEqual(['.mcp.json']);
  });
});

describe('onbekendeWerkmapBestanden: everything else refuses', () => {
  test.each([
    ['.mcp.json', '?? .mcp.json'],
    ['.claude/commands/deploy.md', '?? .claude/commands/deploy.md'],
    ['src/nieuw.ts', '?? src/nieuw.ts'],
    ['.vitest/results.json', '?? .vitest/results.json'],
  ])('untracked elsewhere: %s', (path, line) => {
    expect(unknownWorktreeFiles(`${line}\n`, IGNORE)).toStrictEqual([path]);
  });

  test.each([
    [' M', '.claude/launch.json'],
    ['M ', '.claude/launch.json'],
    ['A ', '.claude/routines/x.md'],
    ['AM', '.claude/routines/x.md'],
    [' D', '.claude/loop.md'],
    ['D ', '.claude/output-styles/kort.md'],
    ['MM', '.claude/routines/x.md'],
  ])('tracked changed (%j) under an ignored path: %s', (code, path) => {
    expect(unknownWorktreeFiles(`${code} ${path}\n`, IGNORE)).toStrictEqual([path]);
  });

  test('a rename to an ignored path is tracked and refuses', () => {
    const blocking = unknownWorktreeFiles('R  old.md -> .claude/routines/x.md\n', IGNORE);

    expect(blocking.length).toBeGreaterThan(0);
  });

  test.each(['.claude/launch.json.x', '.claude/launch.jsonx', '.claude/loop.md/extra', '.claude/LAUNCH.json'])(
    'no exact match of a file path: %s',
    (path) => {
      expect(unknownWorktreeFiles(`?? ${path}\n`, IGNORE)).toStrictEqual([path]);
    },
  );

  test.each([
    '../buiten.md',
    '.claude/routines/../../src/x.ts',
    '.claude/routines/../launch.json.x',
    '../.claude/routines/x.md',
  ])('path with ../ refuses: %s', (path) => {
    expect(unknownWorktreeFiles(`?? ${path}\n`, IGNORE)).toStrictEqual([path]);
  });
});

describe('onbekendeWerkmapBestanden: a directory prefix matches at the directory boundary', () => {
  test('.claude/routines/x is a file in a subdirectory: passes', () => {
    expect(unknownWorktreeFiles('?? .claude/routines/x\n', IGNORE)).toStrictEqual([]);
  });

  test.each(['.claude/routinesX', '.claude/routines-oud/x.md', '.claude/output-stylesheet.css', '.claude/routines'])(
    '%s falls outside the directory: refuse',
    (path) => {
      expect(unknownWorktreeFiles(`?? ${path}\n`, IGNORE)).toStrictEqual([path]);
    },
  );

  test('without a list every file is refused', () => {
    expect(unknownWorktreeFiles('?? .claude/launch.json\n', [])).toStrictEqual(['.claude/launch.json']);
  });
});

describe('werkmapNegeer: the list comes from origin/main, never from the worktree', () => {
  const ROOTS: string[] = [];
  const GIT_ENV = gitFixtureEnv('Test', 't@example.test');

  function git(root: string, args: string[]): string {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...GIT_ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  }

  function fixture(onMain: string | null, inWorkdir: string | null) {
    const root = mkdtempSync(path.join(tmpdir(), 'pr-verify-werkmap-'));
    ROOTS.push(root);
    git(root, ['init', '-q', '-b', 'main']);
    mkdirSync(path.join(root, '.claude'), { recursive: true });
    writeFileSync(path.join(root, 'README.md'), 'x\n');
    if (onMain !== null) writeFileSync(path.join(root, '.claude/gates.json'), onMain);
    git(root, ['add', '.']);
    git(root, ['commit', '-q', '-m', 'base']);
    const base = git(root, ['rev-parse', 'HEAD']);
    git(root, ['update-ref', 'refs/remotes/origin/main', base]);
    git(root, ['switch', '-q', '-c', 'feat/x']);
    if (inWorkdir !== null) writeFileSync(path.join(root, '.claude/gates.json'), inWorkdir);
    return { root, base };
  }

  afterEach(() => {
    for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  test('gives the list of origin/main', () => {
    const { root, base } = fixture(JSON.stringify({ werkmapNegeer: ['.claude/launch.json'] }), null);

    expect(werkmapNegeer(root, base)).toStrictEqual(['.claude/launch.json']);
  });

  test.each([
    { name: 'uncommitted change', step: 'worktree' },
    { name: 'committed change', step: 'commit' },
  ])('an extended list in the worktree version ($naam) is ignored', ({ step }) => {
    const main = JSON.stringify({ werkmapNegeer: ['.claude/launch.json'] });
    const local = JSON.stringify({ werkmapNegeer: ['.claude/launch.json', 'src/', '.mcp.json'] });
    const { root, base } = fixture(main, local);
    if (step === 'commit') {
      git(root, ['add', '.']);
      git(root, ['commit', '-q', '-m', 'local']);
    }

    expect(werkmapNegeer(root, base)).toStrictEqual(['.claude/launch.json']);
  });

  test('main without the key gives an empty list, even if the worktree has one', () => {
    const { root, base } = fixture(JSON.stringify({ autoRunner: true }), JSON.stringify({ werkmapNegeer: ['src/'] }));

    expect(werkmapNegeer(root, base)).toStrictEqual([]);
  });

  test.each([
    { name: 'broken JSON', main: '{"werkmapNegeer":[' },
    { name: 'not an array', main: '{"werkmapNegeer":".claude/launch.json"}' },
    { name: 'array with non-text', main: '{"werkmapNegeer":[1,null]}' },
    { name: 'gates.json missing on main', main: null },
  ])('unreadable or invalid ($naam): empty list', ({ main }) => {
    const { root, base } = fixture(main, JSON.stringify({ werkmapNegeer: ['src/'] }));

    expect(werkmapNegeer(root, base)).toStrictEqual([]);
  });
});

describe('repo facts: initial list and .gitignore', () => {
  test('.claude/gates.json contains exactly the initial list of ADR 0045 point 23', () => {
    const gates: unknown = JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8'));
    const list = typeof gates === 'object' && gates !== null && 'werkmapNegeer' in gates ? gates.werkmapNegeer : null;

    expect(list).toStrictEqual([
      '.claude/launch.json',
      '.claude/loop.md',
      '.claude/output-styles/',
      '.claude/routines/',
      '.claude/scheduled_tasks.json',
      '.claude/workflows/',
    ]);
  });

  test('.mcp.json and .claude/commands/ are not in the list', () => {
    const text = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');

    expect(text).not.toContain('.mcp.json');
    expect(text).not.toContain('.claude/commands');
  });

  test('.vitest/ is in .gitignore', () => {
    const lines = readFileSync(path.join(REPO, '.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim());

    expect(lines).toContain('.vitest/');
  });
});
