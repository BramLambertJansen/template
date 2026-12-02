import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Spec rolhek-weigerroute AC-1 t/m AC-4: elke weigering wijst de route.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

type Rol = 'hoofdsessie' | 'developer' | 'tester' | 'reviewer';
const WERKMAPPEN = ['/repo', '/repo/.claude/worktrees/x'];

function verdict(command: string, rol: Rol = 'hoofdsessie') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: rol === 'hoofdsessie' ? '' : rol },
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

const ROLLEN: Rol[] = ['hoofdsessie', 'developer', 'tester', 'reviewer'];

describe('rolhek-weigerroute/AC-1 kale glob', () => {
  const globs = ['ls docs/*', 'rm -r dist/*', 'cat g?'];

  test.each(ROLLEN.flatMap((rol) => globs.map((command) => ({ rol, command }))))(
    'rolhek-weigerroute/AC-1: $rol, `$command` blijft geweigerd en noemt de route',
    ({ rol, command }) => {
      const { uitslag, reden } = verdict(command, rol);

      expect(uitslag).toBe('deny');
      expect(reden).toContain('enkele aanhalingstekens');
      expect(reden).toContain('extensie');
      expect(reden).toContain('Glob- of Grep-tool');
      expect(reden).toContain("git ls-files '<glob>'");
    },
  );

  test.each(['ls docs/*.md', "git ls-files 'docs/*'"])('rolhek-weigerroute/AC-1: `%s` blijft door', (command) => {
    expect(verdict(command, 'developer').uitslag).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-2 reviewer en feiten', () => {
  test.each([
    'node /repo/scripts/kit/feiten.mjs hoofdstuk 8',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs hoofdstuk 8',
  ])('rolhek-weigerroute/AC-2: reviewer mag `%s`', (command) => {
    expect(verdict(command, 'reviewer').uitslag).not.toBe('deny');
  });

  test.each([
    'node /tmp/scripts/kit/feiten.mjs',
    'node /repo/../repo/scripts/kit/feiten.mjs',
    'node $HOME/scripts/kit/feiten.mjs',
    'node /repo/scripts/kit/feiten.mjs --onbekend',
    'node /repo/.claude/worktrees/x/scripts/kit/feiten.mjs --onbekend',
  ])('rolhek-weigerroute/AC-2: reviewer krijgt `%s` geweigerd', (command) => {
    expect(verdict(command, 'reviewer').uitslag).toBe('deny');
  });

  test('rolhek-weigerroute/AC-2: de weigering voor een pad dat op feiten.mjs eindigt noemt de relatieve vorm', () => {
    const { uitslag, reden } = verdict('node /tmp/scripts/kit/feiten.mjs', 'reviewer');

    expect(uitslag).toBe('deny');
    expect(reden).toContain('node scripts/kit/feiten.mjs');
    expect(reden).toContain('git worktree list');
  });

  test('rolhek-weigerroute/AC-2: de relatieve vorm blijft werken', () => {
    expect(verdict('node scripts/kit/feiten.mjs hoofdstuk 8', 'reviewer').uitslag).not.toBe('deny');
  });
});

describe('rolhek-weigerroute/AC-3 kitscriptnaam als pad', () => {
  test.each([
    'pnpm exec vitest run test/scripts/pr-merge.test.ts',
    'pnpm exec eslint scripts/kit/pr-resolve.mjs',
    'pnpm exec vitest run test/scripts/pr-*',
  ])('rolhek-weigerroute/AC-3: `%s` blijft geweigerd, met de maproute', (command) => {
    const { uitslag, reden } = verdict(command, 'developer');

    expect(uitslag).toBe('deny');
    expect(reden).toContain('pnpm exec vitest run test/scripts');
    expect(reden).toContain('pnpm exec eslint scripts/kit');
  });

  test.each(['node scripts/kit/pr-log.mjs 12', 'pnpm pr:log 12 --x'])(
    'rolhek-weigerroute/AC-3: `%s` blijft geweigerd zonder de maproute',
    (command) => {
      const { uitslag, reden } = verdict(command, 'developer');

      expect(uitslag).toBe('deny');
      expect(reden).not.toContain('pnpm exec vitest run test/scripts');
      expect(reden).not.toContain('pnpm exec eslint scripts/kit');
    },
  );

  test.each(['pnpm exec vitest run test/scripts', 'pnpm exec eslint scripts/kit'])(
    'rolhek-weigerroute/AC-3: `%s` wordt niet om de naam geweigerd',
    (command) => {
      expect(verdict(command, 'developer').uitslag).not.toBe('deny');
    },
  );
});

// AC-4: per rij het commando, de rol en het fragment dat de weigering moet bevatten.
const ROUTES: { commando: string; rol: Rol; fragment: string }[] = [
  ...ROLLEN.flatMap((rol) => [
    { commando: 'ls docs/*', rol, fragment: 'enkele aanhalingstekens' },
    { commando: 'ls docs/*', rol, fragment: 'Glob- of Grep-tool' },
  ]),
  { commando: 'cat g?', rol: 'tester', fragment: 'extensie' },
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
    fragment: 'Read-, Grep- of Glob-tool',
  },
  {
    commando: 'pnpm exec eslint scripts/kit/pr-resolve.mjs',
    rol: 'hoofdsessie',
    fragment: 'pnpm exec eslint scripts/kit',
  },
  {
    commando: 'pnpm exec vitest run test/scripts/pr-*',
    rol: 'reviewer',
    fragment: 'pnpm exec vitest run test/scripts',
  },
];

describe('rolhek-weigerroute/AC-4 elke weigering bevat een route', () => {
  test.each(ROUTES)('rolhek-weigerroute/AC-4: $rol, `$commando` bevat "$fragment"', ({ commando, rol, fragment }) => {
    const { uitslag, reden } = verdict(commando, rol);

    expect(uitslag).toBe('deny');
    expect(reden).toContain(fragment);
  });
});
