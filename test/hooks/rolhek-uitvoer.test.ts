import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { uitvoer } from '../../rails/hooks/lib/rolhek-uitvoer.mjs';

// Spec rolhek-dicht AC-4: with `onFailure: "block"` invalid output is a failure too. So every output form of the role
// gate has exit code 0 or 2, and stdout empty or one JSON object with only the field names from the Claude Code docs
// for PreToolUse. First the pure form (rails/hooks/lib/rolhek-uitvoer.mjs), then the real script as a process.
const BUITEN = ['hookSpecificOutput'];
// `updatedInput`: rolhek-dicht AC-4 and cloud-netwerkvorm AC-28, only next to an allow.
const BINNEN = ['hookEventName', 'permissionDecision', 'permissionDecisionReason', 'additionalContext', 'updatedInput'];

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
}

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

// The form rules from AC-4; returns the deviations (empty = valid), so a failing test says what is wrong.
function vormfouten(result: { exitCode: number | null; stdout: string }): string[] {
  const fouten: string[] = [];
  if (result.exitCode !== 0 && result.exitCode !== 2) fouten.push(`exitcode ${String(result.exitCode)}`);
  if (result.stdout === '') return fouten;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return [...fouten, `stdout is not JSON: ${result.stdout}`];
  }
  const buiten = keysOf(parsed);
  if (buiten.length === 0) fouten.push('stdout is not a non-empty JSON object');
  fouten.push(...buiten.filter((key) => !BUITEN.includes(key)).map((key) => `unknown key ${key}`));
  const binnen = child(parsed, 'hookSpecificOutput');
  fouten.push(
    ...keysOf(binnen)
      .filter((key) => !BINNEN.includes(key))
      .map((key) => `unknown inner key ${key}`),
  );
  if (child(binnen, 'hookEventName') !== 'PreToolUse') fouten.push('hookEventName is not PreToolUse');
  if (keysOf(binnen).includes('updatedInput') && child(binnen, 'permissionDecision') !== 'allow') {
    fouten.push('updatedInput without permissionDecision allow');
  }
  return fouten;
}

describe('rolhek-dicht/AC-4: uitvoer(decision) per form', () => {
  const VORMEN = [
    { vorm: 'deny', decision: { deny: ['push to main is forbidden', 'second reason'], ask: [], context: [] } },
    { vorm: 'ask', decision: { deny: [], ask: ['a', 'b'], context: [] } },
    { vorm: 'allow', decision: { deny: [], ask: [], context: [], allow: true } },
    { vorm: 'context only', decision: { deny: [], ask: [], context: ['c1', 'c2'] } },
    { vorm: 'ask+context', decision: { deny: [], ask: ['a'], context: ['c'] } },
    { vorm: 'empty', decision: { deny: [], ask: [], context: [] } },
  ];

  test.each(VORMEN)('rolhek-dicht/AC-4: $vorm meets the form rules', ({ decision }) => {
    expect(vormfouten(uitvoer(decision))).toStrictEqual([]);
  });

  test('rolhek-dicht/AC-4: deny gives exit 2, empty stdout and one stderr line per reason', () => {
    expect(uitvoer({ deny: ['push to main is forbidden', 'second reason'], ask: ['a'], context: ['c'] })).toStrictEqual(
      {
        exitCode: 2,
        stdout: '',
        stderr: 'rolhek: push to main is forbidden\nrolhek: second reason\n',
      },
    );
  });

  test('rolhek-dicht/AC-4: ask gives permissionDecision ask with the reasons joined with "; "', () => {
    const result = uitvoer({ deny: [], ask: ['a', 'b'], context: [] });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'a; b' },
    });
  });

  test('rolhek-dicht/AC-4: allow gives permissionDecision allow without a reason', () => {
    const result = uitvoer({ deny: [], ask: [], context: [], allow: true });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
  });

  test('rolhek-dicht/AC-4: context only gives additionalContext joined with a line break', () => {
    const result = uitvoer({ deny: [], ask: [], context: ['c1', 'c2'] });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'c1\nc2' },
    });
  });

  test('rolhek-dicht/AC-4: ask+context gives both, and ask wins over allow', () => {
    const result = uitvoer({ deny: [], ask: ['a'], context: ['c'], allow: true });

    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: 'a',
        additionalContext: 'c',
      },
    });
  });

  test('rolhek-dicht/AC-4: empty gives exit 0 without output', () => {
    expect(uitvoer({ deny: [], ask: [], context: [] })).toStrictEqual({ exitCode: 0, stdout: '', stderr: '' });
  });
});

describe('cloud-netwerkvorm/AC-28 uitvoer prints updatedInput only next to an allow', () => {
  const updatedInput = { trigger_id: 'trig_01', own_check_in: true };

  test('cloud-netwerkvorm/AC-28 allow with updatedInput: exit 0, permissionDecision allow and that updatedInput', () => {
    const decision = { deny: [], ask: [], context: [], allow: true, updatedInput };
    const result = uitvoer(decision);

    expect(result.exitCode).toBe(0);
    expect(vormfouten(result)).toStrictEqual([]);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput },
    });
  });

  test.each([
    ['an ask', { deny: [], ask: ['a'], context: [], allow: true, updatedInput }],
    ['a deny', { deny: ['d'], ask: [], context: [], allow: true, updatedInput }],
    ['no allow', { deny: [], ask: [], context: [], updatedInput }],
    ['no allow, with context', { deny: [], ask: [], context: ['c'], updatedInput }],
  ])('cloud-netwerkvorm/AC-28 updatedInput with %s is not printed', (_naam, decision) => {
    const result = uitvoer(decision);

    expect(vormfouten(result)).toStrictEqual([]);
    expect(result.stdout).not.toContain('updatedInput');
  });

  test('cloud-netwerkvorm/AC-28 the form check refuses updatedInput without permissionDecision allow', () => {
    const stdout = JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', updatedInput },
    });

    expect(vormfouten({ exitCode: 0, stdout })).toStrictEqual(['updatedInput without permissionDecision allow']);
  });
});

// Process level: the real hook script, as test/hooks/rolhek-script.test.ts runs it (app origin, no maintenance mode).
const root = process.cwd();
const APP_ORIGIN = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'remote.origin.url',
  GIT_CONFIG_VALUE_0: 'https://github.com/acme/app.git',
};

function run(input: string): { exitCode: number | null; stdout: string; stderr: string } {
  const result = spawnSync('node', ['rails/hooks/rolhek.mjs'], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...APP_ORIGIN, CLAUDE_PROJECT_DIR: root },
  });
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
}

const bash = (command: string) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: root });
// Edit by the main session (no agent_type) on an existing test file: only context ("is een bestaande test").
const editBestaandeTest = JSON.stringify({
  tool_name: 'Edit',
  tool_input: { file_path: `${root}/test/hooks/rolhek.test.ts`, old_string: 'Role gate', new_string: 'The role gate' },
  cwd: root,
});

/** The kind of output: exit code, whether stdout is empty, the permissionDecision, whether additionalContext is set. */
function soort(result: { exitCode: number | null; stdout: string }) {
  const binnen: unknown = result.stdout === '' ? undefined : child(JSON.parse(result.stdout), 'hookSpecificOutput');
  return {
    exitCode: result.exitCode,
    stdoutLeeg: result.stdout === '',
    permissionDecision: child(binnen, 'permissionDecision'),
    context: typeof child(binnen, 'additionalContext') === 'string',
  };
}

// Allow for the automatic runner or "Status uit main" needs a trusted base from main (runnerIsTrusted, authority from
// the anchor), which a process here cannot have; the allow as a process is the own check-in (cloud-netwerkvorm AC-28).
describe('rolhek-dicht/AC-4: the role gate as a process', () => {
  test.each([
    {
      vorm: 'deny',
      input: bash('git push origin main'),
      verwacht: { exitCode: 2, stdoutLeeg: true, permissionDecision: undefined, context: false },
    },
    {
      vorm: 'ask',
      input: bash('echo x > scripts/x.ts'),
      verwacht: { exitCode: 0, stdoutLeeg: false, permissionDecision: 'ask' },
    },
    {
      vorm: 'context only',
      input: editBestaandeTest,
      verwacht: { exitCode: 0, stdoutLeeg: false, permissionDecision: undefined, context: true },
    },
    {
      vorm: 'empty',
      input: bash('ls'),
      verwacht: { exitCode: 0, stdoutLeeg: true, permissionDecision: undefined, context: false },
    },
  ])(
    'rolhek-dicht/AC-4: $vorm as a process meets the form rules and gives the right kind of output',
    ({ input, verwacht }) => {
      const result = run(input);

      expect(vormfouten(result), result.stdout + result.stderr).toStrictEqual([]);
      expect(soort(result)).toMatchObject(verwacht);
    },
  );

  test('cloud-netwerkvorm/AC-28 the string own_check_in as a process gives an allow with the boolean', () => {
    const tool_input = { trigger_id: 'trig_01', own_check_in: 'true' };
    const tool_name = 'mcp__claude-code-remote__delete_trigger';
    const result = run(JSON.stringify({ tool_name, tool_input, cwd: root }));

    expect(vormfouten(result), result.stdout + result.stderr).toStrictEqual([]);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: { trigger_id: 'trig_01', own_check_in: true },
      },
    });
  });

  test('rolhek-dicht/AC-4: deny as a process puts the reason on stderr', () => {
    // cloud-netwerkvorm/AC-16 (R-TEST-02): `git push origin main` gives only the main reason; the network-form notice
    // dropped off (follow-up to the review of #890, N-5).
    expect(run(bash('git push origin main')).stderr).toBe(
      ['rolhek: push to main is forbidden; open a PR', ''].join('\n'),
    );
  });

  test('rolhek-dicht/AC-4: context only as a process has exactly hookEventName and additionalContext', () => {
    const result = run(editBestaandeTest);

    expect(keysOf(child(JSON.parse(result.stdout), 'hookSpecificOutput')).sort()).toStrictEqual([
      'additionalContext',
      'hookEventName',
    ]);
    expect(result.stdout).toContain('is an existing test');
  });
});
