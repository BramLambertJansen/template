import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// PR 3 (plan alright-ga-hier-een-bright-dahl): the trusted base origin/main may not be moved via git environment
// variables or a fetch with destination origin/main either. Addition to rolhek-vertrouwde-basis.test.ts.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const ROLLEN = [undefined, 'developer', 'tester', 'reviewer', 'architect'] as const;

function verdict(command: string, agent?: string): 'allow' | 'ask' | 'deny' {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) },
    { root: ROOT, cwd: ROOT, config, read: () => null, committed: () => false, isDir: () => false, branch: 'feat/x' },
  );
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
}

describe('trusted base: environment variables and fetch destination', () => {
  test.each([
    {
      name: 'GIT_CONFIG_COUNT/KEY/VALUE moves the remote url',
      command:
        'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.url GIT_CONFIG_VALUE_0=. git fetch origin HEAD:refs/remotes/origin/main',
    },
    { name: 'GIT_DIR before update-ref', command: 'GIT_DIR=x git update-ref refs/remotes/origin/main HEAD' },
    { name: 'GIT_WORK_TREE before git', command: 'GIT_WORK_TREE=. git status' },
    { name: 'fetch with destination origin/main', command: 'git fetch origin feat/x:refs/remotes/origin/main' },
    {
      name: 'GIT_CONFIG_* before pnpm test:db',
      command: 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=x GIT_CONFIG_VALUE_0=y pnpm test:db',
    },
    { name: 'GIT_DIR before bash scripts/runner.sh', command: 'GIT_DIR=x bash scripts/runner.sh db' },
    { name: 'GIT_DIR exported', command: 'GIT_DIR=x; export GIT_DIR' },
    { name: 'declare -x GIT_DIR', command: 'declare -x GIT_DIR=x' },
    { name: 'git replace', command: 'git replace abc def' },
    { name: 'git config include.path', command: 'git config include.path x' },
    { name: 'git config includeIf.*.path', command: 'git config includeIf.gitdir:/x.path y' },
  ])('forbidden for every role: $name', ({ command }) => {
    expect(ROLLEN.map((rol) => verdict(command, rol))).toStrictEqual(ROLLEN.map(() => 'deny'));
  });

  test('git replace --list (reading) stays allowed for main session and developer', () => {
    expect([verdict('git replace --list'), verdict('git replace --list', 'developer')]).toStrictEqual([
      'allow',
      'allow',
    ]);
  });

  test.each(['git fetch origin', 'git fetch origin main'])('regression, allowed for every role: %s', (command) => {
    // Only the roles that may use git fetch (see rolhek-vertrouwde-basis.test.ts): main session and developer.
    expect([verdict(command), verdict(command, 'developer')]).toStrictEqual(['allow', 'allow']);
  });
});
