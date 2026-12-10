import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Spec rolhek-weigerroute AC-1 to AC-4: every refusal points the route.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Rol = 'main session' | 'developer' | 'tester' | 'reviewer';
const WERKMAPPEN = ['/repo', '/repo/.claude/worktrees/x'];

function verdict(command: string, rol: Rol = 'main session') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: rol === 'main session' ? '' : rol },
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
      werkmappen: () => WERKMAPPEN,
    },
  );
  if (decision.deny.length > 0) return { uitslag: 'deny', reden: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

const ROLLEN: Rol[] = ['main session', 'developer', 'tester', 'reviewer'];

describe('rolhek-weigerroute/AC-1 bare glob', () => {
  const globs = ['ls docs/*', 'rm -r dist/*', 'cat g?'];

  test.each(ROLLEN.flatMap((rol) => globs.map((command) => ({ rol, command }))))(
    'rolhek-weigerroute/AC-1: $rol, `$command` stays refused and names the route',
    ({ rol, command }) => {
      const { uitslag, reden } = verdict(command, rol);

      expect(uitslag).toBe('deny');
      expect(reden).toContain('single quotes');
      expect(reden).toContain('extension');
      expect(reden).toContain('Glob or Grep tool');
      expect(reden).toContain("git ls-files '<glob>'");
    },
  );

  test.each(['ls docs/*.md', "git ls-files 'docs/*'"])('rolhek-weigerroute/AC-1: `%s` still passes', (command) => {
    expect(verdict(command, 'developer').uitslag).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-2 reviewer and facts', () => {
  test.each([
    'node /repo/scripts/kit/feiten.mjs hoofdstuk 8',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs hoofdstuk 8',
  ])('rolhek-weigerroute/AC-2: reviewer may run `%s`', (command) => {
    expect(verdict(command, 'reviewer').uitslag).not.toBe('deny');
  });

  test.each([
    'node /tmp/scripts/kit/feiten.mjs',
    'node /repo/../repo/scripts/kit/feiten.mjs',
    'node $HOME/scripts/kit/feiten.mjs',
    'node /repo/scripts/kit/feiten.mjs --unknown',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs --unknown',
  ])('rolhek-weigerroute/AC-2: reviewer gets `%s` refused', (command) => {
    expect(verdict(command, 'reviewer').uitslag).toBe('deny');
  });

  test('rolhek-weigerroute/AC-2: the refusal for a path that ends in feiten.mjs names the relative form', () => {
    const { uitslag, reden } = verdict('node /tmp/scripts/kit/feiten.mjs', 'reviewer');

    expect(uitslag).toBe('deny');
    expect(reden).toContain('node scripts/kit/feiten.mjs');
    expect(reden).toContain('git worktree list');
  });

  test('rolhek-weigerroute/AC-2: the relative form keeps working', () => {
    expect(verdict('node scripts/kit/feiten.mjs hoofdstuk 8', 'reviewer').uitslag).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-3 kit script name as a path', () => {
  test.each([
    'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    'pnpm exec eslint scripts/kit/pr-resolve.mjs',
    'pnpm exec vitest run test/scripts/pr-*',
  ])('rolhek-weigerroute/AC-3: `%s` stays refused, with the directory route', (command) => {
    const { uitslag, reden } = verdict(command, 'developer');

    expect(uitslag).toBe('deny');
    expect(reden).toContain('pnpm exec vitest run test/scripts');
    expect(reden).toContain('pnpm exec eslint scripts/kit');
  });

  test.each(['node scripts/kit/pr-log.mjs 12', 'pnpm pr:log 12 --x'])(
    'rolhek-weigerroute/AC-3: `%s` stays refused without the directory route',
    (command) => {
      const { uitslag, reden } = verdict(command, 'developer');

      expect(uitslag).toBe('deny');
      expect(reden).not.toContain('pnpm exec vitest run test/scripts');
      expect(reden).not.toContain('pnpm exec eslint scripts/kit');
    },
  );

  test.each(['pnpm exec vitest run test/scripts', 'pnpm exec eslint scripts/kit'])(
    'rolhek-weigerroute/AC-3: `%s` is not refused for the name',
    (command) => {
      expect(verdict(command, 'developer').uitslag).not.toBe('deny');
    },
  );
});

// AC-4: per row the command, the role and the fragment the refusal must contain.
const ROUTES: { commando: string; rol: Rol; fragment: string }[] = [
  ...ROLLEN.flatMap((rol) => [
    { commando: 'ls docs/*', rol, fragment: 'single quotes' },
    { commando: 'ls docs/*', rol, fragment: 'Glob or Grep tool' },
  ]),
  { commando: 'cat g?', rol: 'tester', fragment: 'extension' },
  { commando: 'rm -r dist/*', rol: 'developer', fragment: "git ls-files '<glob>'" },
  { commando: 'node /tmp/scripts/kit/feiten.mjs', rol: 'reviewer', fragment: 'node scripts/kit/feiten.mjs' },
  { commando: 'node /repo/../repo/scripts/kit/feiten.mjs', rol: 'reviewer', fragment: 'node scripts/kit/feiten.mjs' },
  {
    commando: 'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    rol: 'developer',
    fragment: 'pnpm exec vitest run test/scripts',
  },
  {
    commando: 'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    rol: 'tester',
    fragment: 'Read, Grep or Glob tool',
  },
  {
    commando: 'pnpm exec eslint scripts/kit/pr-resolve.mjs',
    rol: 'main session',
    fragment: 'pnpm exec eslint scripts/kit',
  },
  {
    commando: 'pnpm exec vitest run test/scripts/pr-*',
    rol: 'reviewer',
    fragment: 'pnpm exec vitest run test/scripts',
  },
];

describe('rolhek-weigerroute/AC-4 every refusal contains a route', () => {
  test.each(ROUTES)(
    'rolhek-weigerroute/AC-4: $rol, `$commando` contains "$fragment"',
    ({ commando, rol, fragment }) => {
      const { uitslag, reden } = verdict(commando, rol);

      expect(uitslag).toBe('deny');
      expect(reden).toContain(fragment);
    },
  );
});
