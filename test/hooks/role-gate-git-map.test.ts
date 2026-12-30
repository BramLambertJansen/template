import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// ADR 0045 (anchor and maintenance mode): remote URL, refs and objects are in `.git`; the trust base may never be
// changed by an Edit/Write of any role, in or outside maintenance mode.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const base = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
};

const write = (file: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: file, content: 'x\n' },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

describe('writing in .git is forbidden for every role', () => {
  test.each([undefined, 'developer', 'tester', 'architect', 'reviewer', 'unknown'])(
    'role %s: Write on .git/config gives a deny',
    (agent) => {
      const decision = decide(write(`${ROOT}/.git/config`, agent), base);

      expect(decision.deny.join('\n')).toMatch(/\.git is forbidden/);
    },
  );

  test.each([
    `${ROOT}/.git/refs/remotes/origin/main`,
    `${ROOT}/.git/objects/ab/cdef`,
    `${ROOT}/.GIT/config`,
    `${ROOT}/.Git/config`,
    `${ROOT}/sub/.git/config`,
    `${ROOT}\\.git\\config`,
  ])('%s gives a deny', (file) => {
    expect(decide(write(file), base).deny).not.toStrictEqual([]);
  });

  test.each([`${ROOT}/.github/CODEOWNERS`, `${ROOT}/.gitignore`, `${ROOT}/docs/.gitkeep`, `${ROOT}/src/x.git.ts`])(
    '%s is not a .git directory and gives no .git deny',
    (file) => {
      expect(decide(write(file), base).deny.join('\n')).not.toMatch(/\.git is forbidden/);
    },
  );

  test('with maintenance mode on the deny stays', () => {
    const decision = decide(write(`${ROOT}/.git/config`), { ...base, maintenance: true });

    expect(decision.deny.join('\n')).toMatch(/\.git is forbidden/);
  });
});

// Maintenance mode applies only in the template repo: there the agent may do framework work, in an app `.claude/**`
// stays closed.
describe('template versus app: .claude/settings.local.json', () => {
  const local = (agent?: string) => write(`${ROOT}/.claude/settings.local.json`, agent);

  test('in an app (mode off) the role gate asks the main session', () => {
    expect(decide(local(), { ...base, maintenance: false }).ask).not.toStrictEqual([]);
  });

  test('in an app (mode off) the role gate refuses the developer', () => {
    expect(decide(local('developer'), { ...base, maintenance: false }).deny).not.toStrictEqual([]);
  });

  test('in the template (mode on) the role gate gives the main session and the developer only a notice', () => {
    for (const agent of [undefined, 'developer']) {
      const decision = decide(local(agent), { ...base, maintenance: true });

      expect([decision.ask, decision.deny]).toStrictEqual([[], []]);
    }
  });
});

// The same boundary via Bash: a command that writes in `.git` is a deny for every role, also the main session.
describe('writing in .git via Bash is forbidden for every role', () => {
  const bash = (command: string, agent?: string) => ({
    tool_name: 'Bash',
    tool_input: { command },
    ...(agent === undefined ? {} : { agent_type: agent }),
  });

  test.each([
    "sed -i 's#BramLambertJansen/template#evil/template#' .git/config",
    'echo x >> .git/config',
    'cp evil.cfg .git/config',
    'tee .git/config < evil.cfg',
    'dd if=evil.cfg of=.git/config',
    'ln -s .git/config sneaky',
    'mv x .Git/config',
    'rm -f .git/refs/remotes/origin/main',
  ])('%s gives a deny', (command) => {
    for (const agent of [undefined, 'developer']) {
      expect(decide(bash(command, agent), { ...base, maintenance: true }).deny.join('\n')).toMatch(
        /\.git is forbidden/,
      );
    }
  });

  test.each(['echo x >> .gitignore', 'cp a.txt .github/x.txt', 'ls .git', 'git status'])(
    '%s gives no .git deny',
    (command) => {
      expect(decide(bash(command), { ...base, maintenance: true }).deny.join('\n')).not.toMatch(/\.git is forbidden/);
    },
  );
});
