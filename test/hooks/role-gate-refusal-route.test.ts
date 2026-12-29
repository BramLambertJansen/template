import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Spec rolhek-weigerroute AC-1 to AC-4: every refusal points the route.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Role = 'main session' | 'developer' | 'tester' | 'reviewer';
const WORKTREES = ['/repo', '/repo/.claude/worktrees/x'];

function verdict(command: string, role: Role = 'main session') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: role === 'main session' ? '' : role },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: true,
      kitTrusted: true,
      worktrees: () => WORKTREES,
    },
  );
  if (decision.deny.length > 0) return { result: 'deny', reason: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { result: 'ask', reason: decision.ask.join('; ') };
  return { result: decision.allow === true ? 'allow' : 'context', reason: '' };
}

const ROLES: Role[] = ['main session', 'developer', 'tester', 'reviewer'];

describe('rolhek-weigerroute/AC-1 bare glob', () => {
  const globs = ['ls docs/*', 'rm -r dist/*', 'cat g?'];

  test.each(ROLES.flatMap((role) => globs.map((command) => ({ role, command }))))(
    'rolhek-weigerroute/AC-1: $role, `$command` stays refused and names the route',
    ({ role, command }) => {
      const { result, reason } = verdict(command, role);

      expect(result).toBe('deny');
      expect(reason).toContain('single quotes');
      expect(reason).toContain('extension');
      expect(reason).toContain('Glob or Grep tool');
      expect(reason).toContain("git ls-files '<glob>'");
    },
  );

  test.each(['ls docs/*.md', "git ls-files 'docs/*'"])('rolhek-weigerroute/AC-1: `%s` still passes', (command) => {
    expect(verdict(command, 'developer').result).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-2 reviewer and facts', () => {
  test.each([
    'node /repo/scripts/kit/feiten.mjs hoofdstuk 8',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs hoofdstuk 8',
  ])('rolhek-weigerroute/AC-2: reviewer may run `%s`', (command) => {
    expect(verdict(command, 'reviewer').result).not.toBe('deny');
  });

  test.each([
    'node /tmp/scripts/kit/feiten.mjs',
    'node /repo/../repo/scripts/kit/feiten.mjs',
    'node $HOME/scripts/kit/feiten.mjs',
    'node /repo/scripts/kit/feiten.mjs --unknown',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs --unknown',
  ])('rolhek-weigerroute/AC-2: reviewer gets `%s` refused', (command) => {
    expect(verdict(command, 'reviewer').result).toBe('deny');
  });

  test('rolhek-weigerroute/AC-2: the refusal for a path that ends in feiten.mjs names the relative form', () => {
    const { result, reason } = verdict('node /tmp/scripts/kit/feiten.mjs', 'reviewer');

    expect(result).toBe('deny');
    expect(reason).toContain('node scripts/kit/feiten.mjs');
    expect(reason).toContain('git worktree list');
  });

  test('rolhek-weigerroute/AC-2: the relative form keeps working', () => {
    expect(verdict('node scripts/kit/feiten.mjs hoofdstuk 8', 'reviewer').result).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-3 kit script name as a path', () => {
  test.each([
    'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    'pnpm exec eslint scripts/kit/pr-reply.mjs',
    'pnpm exec vitest run test/scripts/pr-*',
  ])('rolhek-weigerroute/AC-3: `%s` stays refused, with the directory route', (command) => {
    const { result, reason } = verdict(command, 'developer');

    expect(result).toBe('deny');
    expect(reason).toContain('pnpm exec vitest run test/scripts');
    expect(reason).toContain('pnpm exec eslint scripts/kit');
  });

  test.each(['node scripts/kit/pr-log.mjs 12', 'pnpm pr:log 12 --x'])(
    'rolhek-weigerroute/AC-3: `%s` stays refused without the directory route',
    (command) => {
      const { result, reason } = verdict(command, 'developer');

      expect(result).toBe('deny');
      expect(reason).not.toContain('pnpm exec vitest run test/scripts');
      expect(reason).not.toContain('pnpm exec eslint scripts/kit');
    },
  );

  test.each(['pnpm exec vitest run test/scripts', 'pnpm exec eslint scripts/kit'])(
    'rolhek-weigerroute/AC-3: `%s` is not refused for the name',
    (command) => {
      expect(verdict(command, 'developer').result).not.toBe('deny');
    },
  );
});

// AC-4: per row the command, the role and the fragment the refusal must contain.
const ROUTES: { command: string; role: Role; fragment: string }[] = [
  ...ROLES.flatMap((role) => [
    { command: 'ls docs/*', role, fragment: 'single quotes' },
    { command: 'ls docs/*', role, fragment: 'Glob or Grep tool' },
  ]),
  { command: 'cat g?', role: 'tester', fragment: 'extension' },
  { command: 'rm -r dist/*', role: 'developer', fragment: "git ls-files '<glob>'" },
  { command: 'node /tmp/scripts/kit/feiten.mjs', role: 'reviewer', fragment: 'node scripts/kit/feiten.mjs' },
  { command: 'node /repo/../repo/scripts/kit/feiten.mjs', role: 'reviewer', fragment: 'node scripts/kit/feiten.mjs' },
  {
    command: 'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    role: 'developer',
    fragment: 'pnpm exec vitest run test/scripts',
  },
  {
    command: 'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    role: 'tester',
    fragment: 'Read, Grep or Glob tool',
  },
  {
    command: 'pnpm exec eslint scripts/kit/pr-reply.mjs',
    role: 'main session',
    fragment: 'pnpm exec eslint scripts/kit',
  },
  {
    command: 'pnpm exec vitest run test/scripts/pr-*',
    role: 'reviewer',
    fragment: 'pnpm exec vitest run test/scripts',
  },
];

describe('rolhek-weigerroute/AC-4 every refusal contains a route', () => {
  test.each(ROUTES)(
    'rolhek-weigerroute/AC-4: $role, `$command` contains "$fragment"',
    ({ command, role, fragment }) => {
      const { result, reason } = verdict(command, role);

      expect(result).toBe('deny');
      expect(reason).toContain(fragment);
    },
  );
});
