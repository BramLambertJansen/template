import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { decide } from '../../starter/hooks/guard.mjs';

// Spec kit-schema-from-ci, "Running it without a question" (ADR 0131): only the bare `pnpm schema:from-ci` passes the
// guard and runs outside the sandbox.
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
};

function verdict(command: string, role?: string, cwd = env.cwd) {
  const out = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    { ...env, cwd },
  );
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

describe('the guard of the starter and schema:from-ci', () => {
  test.each([
    { who: 'the main session', role: undefined },
    { who: 'the developer', role: 'developer' },
  ])('kit-schema-from-ci/AC-36: pnpm schema:from-ci passes without a question for $who', ({ role }) => {
    expect(verdict('pnpm schema:from-ci', role)).toBe('allow');
  });

  test.each(['tester', 'reviewer'])('kit-schema-from-ci/AC-37: pnpm schema:from-ci is refused to the %s', (role) => {
    expect(verdict('pnpm schema:from-ci', role)).toBe('deny');
  });

  test.each([
    'pnpm schema:from-ci 5',
    'pnpm run schema:from-ci',
    'npm run schema:from-ci',
    'yarn schema:from-ci',
    'pnpm schema:from-ci > src/x.ts',
    'pnpm schema:from-ci | cat',
    'git status && pnpm schema:from-ci',
    'TZ=x pnpm schema:from-ci',
    'timeout 5 pnpm schema:from-ci',
    './pnpm schema:from-ci',
  ])('kit-schema-from-ci/AC-40: %s asks', (command) => {
    // The neighbour shows that the question is about this script, not about the form.
    expect(verdict(command.replace('schema:from-ci', 'lint').replace(/ 5$/, ''))).toBe('allow');
    expect(verdict(command)).toBe('ask');
  });

  test('kit-schema-from-ci/AC-42: the bare command asks in another folder, which can have its own package.json', () => {
    expect(verdict('pnpm schema:from-ci', undefined, '/repo/.runner-output/x')).toBe('ask');
    expect(verdict('pnpm schema:from-ci', undefined, '/tmp/t')).toBe('ask');
    expect(verdict('pnpm schema:from-ci', undefined, '/repo')).toBe('allow');
  });
});

describe('the settings of the starter and schema:from-ci', () => {
  test('kit-schema-from-ci/AC-38: one excluded command and one allow rule name it, both without *', () => {
    const settings = z
      .looseObject({
        permissions: z.looseObject({ allow: z.array(z.string()) }),
        sandbox: z.looseObject({ excludedCommands: z.array(z.string()) }),
      })
      .parse(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../starter/.claude/settings.json'), 'utf8')));
    const named = (entries: string[]) => entries.filter((entry) => entry.includes('schema:from-ci'));

    expect(named(settings.sandbox.excludedCommands)).toStrictEqual(['pnpm schema:from-ci']);
    expect(named(settings.permissions.allow)).toStrictEqual(['Bash(pnpm schema:from-ci)']);
    // Nor a wider entry that covers it, such as `pnpm *`.
    const wide = [...settings.sandbox.excludedCommands, ...settings.permissions.allow].filter((entry) =>
      /^(?:Bash\()?(?:\*|pnpm(?: s[\w:-]*)? ?:?\*)/.test(entry),
    );
    expect(wide).toStrictEqual([]);
  });
});
