import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// New work always starts from a fresh main: a command that creates a local branch is allowed only in the form
// `git fetch origin [main] && git switch -c <naam> origin/main` (or the checkout, branch and worktree variant). The
// role gate uses no network; the `&&` makes sure a failed fetch creates no branch.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const STARTVORM = 'git fetch origin main && git switch --no-track -c';
const ROLLEN = ['main session', 'developer'] as const;

function decision(command: string, role: (typeof ROLLEN)[number]) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === 'developer' ? { agent_type: role } : {}) },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
}

function verdict(command: string, role: (typeof ROLLEN)[number]): 'allow' | 'ask' | 'deny' {
  const result = decision(command, role);
  if (result.deny.length > 0) return 'deny';
  return result.ask.length > 0 ? 'ask' : 'allow';
}

describe('fresh main: a new branch starts from a just-fetched origin/main', () => {
  test.each([
    { name: 'switch -c after fetch origin main', command: 'git fetch origin main && git switch -c feat/x origin/main' },
    { name: 'checkout -b after fetch origin', command: 'git fetch origin && git checkout -b fix/y origin/main' },
    {
      name: 'switch --create on refs/remotes/origin/main after fetch --quiet',
      command: 'git fetch --quiet origin main && git switch --create feat/x refs/remotes/origin/main',
    },
    { name: 'branch after fetch', command: 'git fetch origin main && git branch feat/x origin/main' },
    {
      name: 'worktree add -b after fetch',
      command: 'git fetch origin main && git worktree add -b feat/x ../x origin/main',
    },
  ])('allowed: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });

  test.each([
    { name: 'switch -c without fetch and without a start point', command: 'git switch -c feat/x' },
    { name: 'switch -c without fetch', command: 'git switch -c feat/x origin/main' },
    { name: 'fetch with ; instead of &&', command: 'git fetch origin main; git switch -c feat/x origin/main' },
    { name: 'fetch with || instead of &&', command: 'git fetch origin main || git switch -c feat/x origin/main' },
    { name: 'start on local main', command: 'git fetch origin main && git switch -c feat/x main' },
    { name: 'start on another branch', command: 'git fetch origin main && git switch -c feat/x feat/y' },
    { name: 'fetch from another remote', command: 'git fetch fork main && git switch -c feat/x origin/main' },
    { name: 'fetch without main', command: 'git fetch origin feat/z && git switch -c feat/x origin/main' },
    { name: 'checkout -b without fetch and start point', command: 'git checkout -b feat/x' },
    { name: 'branch without fetch and start point', command: 'git branch feat/x' },
    { name: 'worktree add -b without fetch and start point', command: 'git worktree add -b feat/x ../x' },
    { name: 'fetch after the switch', command: 'git switch -c feat/x origin/main && git fetch origin main' },
    { name: 'switch -C without fetch', command: 'git switch -C feat/x origin/main' },
    { name: 'switch --force-create without fetch', command: 'git switch --force-create feat/x origin/main' },
    { name: 'switch abbreviated --cr', command: 'git switch --cr feat/x' },
    { name: 'switch abbreviated --force-c', command: 'git switch --force-c feat/x' },
    { name: 'switch cluster -qc', command: 'git switch -qc feat/x' },
    { name: 'switch cluster -cname', command: 'git switch -cfeat/x' },
    { name: 'checkout -B without fetch', command: 'git checkout -B feat/x origin/main' },
    { name: 'checkout --orphan', command: 'git checkout --orphan feat/x' },
    { name: 'checkout cluster -qb', command: 'git checkout -qb feat/x' },
    { name: 'branch -f without fetch', command: 'git branch -f feat/x origin/main' },
    { name: 'branch --track with local main', command: 'git fetch origin main && git branch --track feat/x main' },
    { name: 'worktree add -B without fetch', command: 'git worktree add -B feat/x ../x origin/main' },
  ])('refused: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['deny', 'deny']);
  });

  test.each([
    'git switch -c feat/x',
    'git fetch origin main; git switch -c feat/x origin/main',
    'git checkout -b feat/x',
    'git branch feat/x',
    'git worktree add -b feat/x ../x',
  ])('the refusal names the right start form: %s', (command) => {
    for (const role of ROLLEN) {
      expect(decision(command, role).deny.join('\n')).toContain(STARTVORM);
    }
  });

  test.each([
    'git switch feat/x',
    'git switch main',
    'git switch --detach origin/main',
    'git checkout feat/x',
    'git checkout -- file',
    'git branch',
    'git branch -a',
    'git branch --list',
    'git branch -D feat/x',
    'git branch -m old new',
    'git branch -u origin/feat/x',
    'git branch --show-current',
    'git worktree add --detach path origin/main',
  ])('stays allowed (creates no branch): %s', (command) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });
});

describe('fresh main: forms from the review', () => {
  test.each([
    {
      name: 'worktree add with only a path (git creates a branch from HEAD itself)',
      command: 'git worktree add ../feat-x',
    },
    { name: 'worktree add --orphan', command: 'git worktree add --orphan ../feat-x' },
    {
      name: 'worktree add with cluster -qb',
      command: 'git fetch origin main && git worktree add -qb feat/x ../x feat/y',
    },
    {
      name: 'fetch --dry-run does not update origin/main',
      command: 'git fetch --dry-run origin main && git switch -c feat/x origin/main',
    },
    {
      name: 'fetch with an empty refmap',
      command: 'git fetch --refmap= origin main && git switch -c feat/x origin/main',
    },
    { name: 'branch behind timeout', command: 'timeout 9 git switch -c feat/x feat/y' },
    { name: 'branch --create-reflog without fetch', command: 'git branch --create-reflog feat/x' },
    { name: 'branch --no-color without fetch', command: 'git branch --no-color feat/x' },
    { name: 'switch --force- (abbreviation of --force-create)', command: 'git switch --force- feat/x' },
    { name: 'checkout --orp (abbreviation of --orphan)', command: 'git checkout --orp feat/x' },
  ])('refused: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['deny', 'deny']);
  });

  test.each([
    {
      name: 'fetch behind timeout (common under WSL)',
      command: 'timeout 60 git fetch origin main && git switch -c feat/x origin/main',
    },
    {
      name: 'fetch with --depth and a separate value',
      command: 'git fetch --depth 1 origin main && git switch -c feat/x origin/main',
    },
    { name: 'worktree add --detach', command: 'git worktree add --detach ../x origin/main' },
    { name: 'worktree add of an existing branch', command: 'git worktree add ../x feat/y' },
    { name: 'branch --format reading', command: "git branch --format='%(refname)' --list" },
    { name: 'branch -vv', command: 'git branch -vv' },
    {
      name: 'branch --force after fetch from origin/main',
      command: 'git fetch origin main && git branch --force feat/x origin/main',
    },
  ])('allowed: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });
});

describe('fresh main: timeout behind an assignment', () => {
  test('allowed: fetch with GIT_TERMINAL_PROMPT=0 timeout', () => {
    const command = 'GIT_TERMINAL_PROMPT=0 timeout 60 git fetch origin main && git switch -c feat/x origin/main';
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });

  test('refused: branch behind A=1 timeout', () => {
    expect(ROLLEN.map((role) => verdict('A=1 timeout 9 git switch -c feat/x feat/y', role))).toStrictEqual([
      'deny',
      'deny',
    ]);
  });
});

describe('fresh main: forms from the review of the fresh-main rule', () => {
  test.each([
    {
      name: 'fetch that can be skipped after ||',
      command: 'true || git fetch origin main && git switch -c feat/x origin/main',
    },
    {
      name: 'fetch --prefetch does not update origin/main',
      command: 'git fetch --prefetch origin main && git switch -c feat/x origin/main',
    },
    { name: 'fetch --dry (abbreviation)', command: 'git fetch --dry origin main && git switch -c feat/x origin/main' },
    { name: 'branch --abbrev=8 creates a branch', command: 'git branch --abbrev=8 feat/x' },
    { name: 'branch --sort=refname creates a branch', command: 'git branch --sort=refname feat/x' },
    { name: 'branch --column creates a branch', command: 'git branch --column feat/x' },
    { name: 'branch -i creates a branch', command: 'git branch -i feat/x' },
  ])('refused: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['deny', 'deny']);
  });

  test.each([
    { name: '&& followed by a line break', command: 'git fetch origin main &&\n  git switch -c feat/x origin/main' },
    { name: '&& followed by a subshell', command: 'git fetch origin main && (git switch -c feat/x origin/main)' },
  ])('allowed: $name', ({ command }) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });
});

describe('fresh main: keywords before the command', () => {
  test.each([
    '{ git switch -c feat/x feat/y; }',
    '! git switch -c feat/x feat/y',
    'if git switch -c feat/x feat/y; then :; fi',
  ])('refused: %s', (command) => {
    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['deny', 'deny']);
  });
});

// rolhek-vooraf/AC-6: the start form with --no-track passes, and the message names only that form.
describe('rolhek-vooraf/AC-6: fresh main: the form with --no-track', () => {
  test('allowed: switch --no-track -c after fetch origin main', () => {
    const command = 'git fetch origin main && git switch --no-track -c x origin/main';

    expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
  });

  test('the refusal no longer names the variants (checkout -b, git branch, worktree add -b), the role gate does allow them', () => {
    for (const role of ROLLEN) {
      const melding = decision('git switch -c feat/x', role).deny.join('\n');

      expect(melding).not.toContain('checkout -b');
      expect(melding).not.toContain('git branch');
      expect(melding).not.toContain('worktree add');
    }
    expect(verdict('git fetch origin main && git checkout -b feat/x origin/main', 'developer')).toBe('allow');
  });
});

describe('gate-launchers/AC-13: fresh main reads the same launchers', () => {
  test.each(['nice -n 5', 'time -p', 'env -i', 'setsid', 'flock /tmp/l'])(
    'gate-launchers/AC-13 refused: a new branch behind %s without a fetch',
    (launcher) => {
      const command = `${launcher} git switch -c feat/x origin/main`;

      for (const role of ROLLEN) expect(decision(command, role).deny.join('\n'), role).toContain(STARTVORM);
    },
  );

  test.each(['timeout 60', 'timeout -k 5 60', 'nice -n 5'])(
    'gate-launchers/AC-13 allowed: a fetch behind %s counts as the fetch',
    (launcher) => {
      const command = `${launcher} git fetch origin main && git switch -c feat/x origin/main`;

      expect(ROLLEN.map((role) => verdict(command, role))).toStrictEqual(['allow', 'allow']);
    },
  );

  test('gate-launchers/AC-13 refused: a fetch behind env -C ../x does not count', () => {
    const command = 'env -C ../x git fetch origin main && git switch -c feat/x origin/main';

    for (const role of ROLLEN) expect(decision(command, role).deny.join('\n'), role).toContain(STARTVORM);
  });

  test.each(['setsid', 'setsid -w', '/usr/bin/setsid', 'nice -n 5 setsid'])(
    'gate-launchers/AC-13 refused: a fetch behind %s does not count',
    (launcher) => {
      const command = `${launcher} git fetch origin main && git switch -c feat/x origin/main`;

      for (const role of ROLLEN) expect(decision(command, role).deny.join('\n'), role).toContain(STARTVORM);
    },
  );
});
