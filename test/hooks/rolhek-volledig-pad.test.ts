import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// V-13 (spec agent-merge, "Known gaps"): a program with a path (`/usr/bin/gh`, `./gh`) escaped the refusals, which
// looked only at the bare name. Refusals and write targets now look at the name without the path; a permission (the
// read commands of the reviewer) stays the word itself, so an arbitrary program named `gh` releases nothing.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const FILES: Record<string, string> = {
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
};

function verdict(command: string, agent?: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => FILES[rel] ?? null,
      committed: (rel: string) => rel in FILES,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

describe('V-13: a full path to the program does not escape the refusal', () => {
  test.each([
    { name: '/usr/bin/gh pr merge', command: '/usr/bin/gh pr merge 12 --squash' },
    { name: './gh pr merge', command: './gh pr merge 12' },
    { name: '/usr/bin/env gh pr merge', command: '/usr/bin/env gh pr merge 12' },
    { name: '/usr/bin/gh api …/merge', command: '/usr/bin/gh api -X PUT repos/o/r/pulls/1/merge' },
    { name: '/usr/bin/gh pr review', command: '/usr/bin/gh pr review 1 --approve' },
    { name: '/usr/bin/git push --force', command: '/usr/bin/git push --force origin feat' },
    { name: '/usr/bin/git push to main', command: '/usr/bin/git push origin main' },
    { name: '/usr/bin/git commit --no-verify', command: "/usr/bin/git commit --no-verify -m 'x'" },
    { name: '/bin/rm of a committed migration', command: '/bin/rm db/migrations/20261009000000_baseline.sql' },
    { name: '/usr/bin/sed -i on a generated file', command: "/usr/bin/sed -i 's/a/b/' src/api/db/schema.ts" },
  ])('main session: $name → deny', ({ command }) => {
    expect(verdict(command)).toBe('deny');
  });

  test('developer: /bin/rm of an existing test → deny', () => {
    expect(verdict('/bin/rm src/api/routes/a.test.ts', 'developer')).toBe('deny');
  });

  test.each([
    { name: 'a program with a path named gh', command: '/tmp/x/gh pr view 1' },
    { name: 'a wrapper with a path named env', command: './env git status' },
    { name: 'a wrapper /tmp/x/env before a read command', command: '/tmp/x/env gh pr view 1' },
  ])('reviewer: $name does not free a read command', ({ command }) => {
    expect(verdict(command, 'reviewer')).toBe('deny');
  });

  test.each([
    { name: 'gh.exe pr merge (WSL)', command: '/mnt/c/tools/gh.exe pr merge 1' },
    { name: 'git.exe push --force (WSL)', command: 'git.exe push --force origin feat' },
    { name: 'GH.EXE pr merge (WSL, upper case)', command: '/mnt/c/tools/GH.EXE pr merge 1' },
    { name: "'/usr/bin/gh' pr merge", command: "'/usr/bin/gh' pr merge 1" },
    { name: '\\gh pr merge', command: '\\gh pr merge 1' },
  ])('main session: $name → deny', ({ command }) => {
    expect(verdict(command)).toBe('deny');
  });

  test.each([{ name: '/usr/bin/node new-resource', command: '/usr/bin/node scripts/kit/new-resource.mjs notes' }])(
    'developer: $name → deny (only the main session)',
    ({ command }) => {
      expect(verdict(command, 'developer')).toBe('deny');
    },
  );

  // AC-17: the label helper is gone; the main session no longer labels, not even with a full path to gh
  test.each([
    { name: '/usr/bin/gh pr edit --add-label', command: '/usr/bin/gh pr edit 1 --add-label bug' },
    { name: '/usr/bin/gh pr create --label', command: '/usr/bin/gh pr create --title t --body b --label bug' },
  ])('compacte-kennisbasis-rails/AC-17 main session: $name → deny', ({ command }) => {
    expect(verdict(command)).toBe('deny');
  });

  // github-route/AC-16 (R-TEST-02): `gh pr view` is refused for every role; `gh issue view` carries the case.
  // CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue view` is replaced; a `gh api` read carries the case.
  test.each(['gh api "repos/{owner}/{repo}/issues/1"', 'env git status'])(
    'reviewer: %s (without a path) stays allowed',
    (command) => {
      expect(verdict(command, 'reviewer')).toBe('allow');
    },
  );

  test.each([
    { name: '/usr/bin/gh api', command: '/usr/bin/gh api "repos/{owner}/{repo}/issues/1"' },
    { name: '/usr/bin/git push to a feature branch', command: '/usr/bin/git push origin feat/x' },
  ])('regression main session allowed: $name', ({ command }) => {
    expect(verdict(command)).toBe('allow');
  });
});
