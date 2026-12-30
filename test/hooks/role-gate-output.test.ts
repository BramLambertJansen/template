import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { output } from '../../rails/hooks/lib/role-gate-output.mjs';

// Spec rolhek-dicht AC-4: with `onFailure: "block"` invalid output is a failure too. So every output form of the role
// gate has exit code 0 or 2, and stdout empty or one JSON object with only the field names from the Claude Code docs
// for PreToolUse. First the pure form (rails/hooks/lib/role-gate-output.mjs), then the real script as a process.
const OUTSIDE = ['hookSpecificOutput'];
// `updatedInput`: rolhek-dicht AC-4 and cloud-netwerkvorm AC-28, only next to an allow.
const INSIDE = ['hookEventName', 'permissionDecision', 'permissionDecisionReason', 'additionalContext', 'updatedInput'];

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
}

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

// The form rules from AC-4; returns the deviations (empty = valid), so a failing test says what is wrong.
function formErrors(result: { exitCode: number | null; stdout: string }): string[] {
  const errors: string[] = [];
  if (result.exitCode !== 0 && result.exitCode !== 2) errors.push(`exitcode ${String(result.exitCode)}`);
  if (result.stdout === '') return errors;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return [...errors, `stdout is not JSON: ${result.stdout}`];
  }
  const outside = keysOf(parsed);
  if (outside.length === 0) errors.push('stdout is not a non-empty JSON object');
  errors.push(...outside.filter((key) => !OUTSIDE.includes(key)).map((key) => `unknown key ${key}`));
  const inside = child(parsed, 'hookSpecificOutput');
  errors.push(
    ...keysOf(inside)
      .filter((key) => !INSIDE.includes(key))
      .map((key) => `unknown inner key ${key}`),
  );
  if (child(inside, 'hookEventName') !== 'PreToolUse') errors.push('hookEventName is not PreToolUse');
  if (keysOf(inside).includes('updatedInput') && child(inside, 'permissionDecision') !== 'allow') {
    errors.push('updatedInput without permissionDecision allow');
  }
  return errors;
}

describe('rolhek-dicht/AC-4: uitvoer(decision) per form', () => {
  const FORMS = [
    { form: 'deny', decision: { deny: ['push to main is forbidden', 'second reason'], ask: [], context: [] } },
    { form: 'ask', decision: { deny: [], ask: ['a', 'b'], context: [] } },
    { form: 'allow', decision: { deny: [], ask: [], context: [], allow: true } },
    { form: 'context only', decision: { deny: [], ask: [], context: ['c1', 'c2'] } },
    { form: 'ask+context', decision: { deny: [], ask: ['a'], context: ['c'] } },
    { form: 'empty', decision: { deny: [], ask: [], context: [] } },
  ];

  test.each(FORMS)('rolhek-dicht/AC-4: $form meets the form rules', ({ decision }) => {
    expect(formErrors(output(decision))).toStrictEqual([]);
  });

  test('rolhek-dicht/AC-4: deny gives exit 2, empty stdout and one stderr line per reason', () => {
    expect(output({ deny: ['push to main is forbidden', 'second reason'], ask: ['a'], context: ['c'] })).toStrictEqual({
      exitCode: 2,
      stdout: '',
      stderr: 'role gate: push to main is forbidden\nrole gate: second reason\n',
    });
  });

  test('rolhek-dicht/AC-4: ask gives permissionDecision ask with the reasons joined with "; "', () => {
    const result = output({ deny: [], ask: ['a', 'b'], context: [] });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'a; b' },
    });
  });

  test('rolhek-dicht/AC-4: allow gives permissionDecision allow without a reason', () => {
    const result = output({ deny: [], ask: [], context: [], allow: true });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
  });

  test('rolhek-dicht/AC-4: context only gives additionalContext joined with a line break', () => {
    const result = output({ deny: [], ask: [], context: ['c1', 'c2'] });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'c1\nc2' },
    });
  });

  test('rolhek-dicht/AC-4: ask+context gives both, and ask wins over allow', () => {
    const result = output({ deny: [], ask: ['a'], context: ['c'], allow: true });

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
    expect(output({ deny: [], ask: [], context: [] })).toStrictEqual({ exitCode: 0, stdout: '', stderr: '' });
  });
});

describe('cloud-netwerkvorm/AC-28 uitvoer prints updatedInput only next to an allow', () => {
  const updatedInput = { trigger_id: 'trig_01', own_check_in: true };

  test('cloud-netwerkvorm/AC-28 allow with updatedInput: exit 0, permissionDecision allow and that updatedInput', () => {
    const decision = { deny: [], ask: [], context: [], allow: true, updatedInput };
    const result = output(decision);

    expect(result.exitCode).toBe(0);
    expect(formErrors(result)).toStrictEqual([]);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput },
    });
  });

  test.each([
    ['an ask', { deny: [], ask: ['a'], context: [], allow: true, updatedInput }],
    ['a deny', { deny: ['d'], ask: [], context: [], allow: true, updatedInput }],
    ['no allow', { deny: [], ask: [], context: [], updatedInput }],
    ['no allow, with context', { deny: [], ask: [], context: ['c'], updatedInput }],
  ])('cloud-netwerkvorm/AC-28 updatedInput with %s is not printed', (_name, decision) => {
    const result = output(decision);

    expect(formErrors(result)).toStrictEqual([]);
    expect(result.stdout).not.toContain('updatedInput');
  });

  test('cloud-netwerkvorm/AC-28 the form check refuses updatedInput without permissionDecision allow', () => {
    const stdout = JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', updatedInput },
    });

    expect(formErrors({ exitCode: 0, stdout })).toStrictEqual(['updatedInput without permissionDecision allow']);
  });
});

// Process level: the real hook script, as test/hooks/role-gate-script.test.ts runs it (app origin, no maintenance mode).
const root = process.cwd();
const APP_ORIGIN = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'remote.origin.url',
  GIT_CONFIG_VALUE_0: 'https://github.com/acme/app.git',
};

function run(input: string): { exitCode: number | null; stdout: string; stderr: string } {
  const result = spawnSync('node', ['rails/hooks/role-gate.mjs'], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...APP_ORIGIN, CLAUDE_PROJECT_DIR: root },
  });
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
}

const bash = (command: string) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: root });
// Edit by the main session (no agent_type) on an existing test file: only context ("is een bestaande test").
const editExistingTest = JSON.stringify({
  tool_name: 'Edit',
  tool_input: {
    file_path: `${root}/test/hooks/git-history.test.ts`,
    old_string: 'Real local repositories',
    new_string: 'Real local git repositories',
  },
  cwd: root,
});

/** The kind of output: exit code, whether stdout is empty, the permissionDecision, whether additionalContext is set. */
function kind(result: { exitCode: number | null; stdout: string }) {
  const inside: unknown = result.stdout === '' ? undefined : child(JSON.parse(result.stdout), 'hookSpecificOutput');
  return {
    exitCode: result.exitCode,
    stdoutLeeg: result.stdout === '',
    permissionDecision: child(inside, 'permissionDecision'),
    context: typeof child(inside, 'additionalContext') === 'string',
  };
}

// Allow for the automatic runner or "Status uit main" needs a trusted base from main (runnerIsTrusted, authority from
// the anchor), which a process here cannot have; the allow as a process is the own check-in (cloud-netwerkvorm AC-28).
describe('rolhek-dicht/AC-4: the role gate as a process', () => {
  test.each([
    {
      form: 'deny',
      input: bash('git push origin main'),
      expected: { exitCode: 2, stdoutLeeg: true, permissionDecision: undefined, context: false },
    },
    {
      form: 'ask',
      input: bash('echo x > scripts/x.ts'),
      expected: { exitCode: 0, stdoutLeeg: false, permissionDecision: 'ask' },
    },
    {
      form: 'context only',
      input: editExistingTest,
      expected: { exitCode: 0, stdoutLeeg: false, permissionDecision: undefined, context: true },
    },
    {
      form: 'empty',
      input: bash('ls'),
      expected: { exitCode: 0, stdoutLeeg: true, permissionDecision: undefined, context: false },
    },
  ])(
    'rolhek-dicht/AC-4: $form as a process meets the form rules and gives the right kind of output',
    ({ input, expected }) => {
      const result = run(input);

      expect(formErrors(result), result.stdout + result.stderr).toStrictEqual([]);
      expect(kind(result)).toMatchObject(expected);
    },
  );

  test('cloud-netwerkvorm/AC-28 the string own_check_in as a process gives an allow with the boolean', () => {
    const tool_input = { trigger_id: 'trig_01', own_check_in: 'true' };
    const tool_name = 'mcp__claude-code-remote__delete_trigger';
    const result = run(JSON.stringify({ tool_name, tool_input, cwd: root }));

    expect(formErrors(result), result.stdout + result.stderr).toStrictEqual([]);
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
      ['role gate: push to main is forbidden; open a PR', ''].join('\n'),
    );
  });

  test('rolhek-dicht/AC-4: context only as a process has exactly hookEventName and additionalContext', () => {
    const result = run(editExistingTest);

    expect(keysOf(child(JSON.parse(result.stdout), 'hookSpecificOutput')).sort()).toStrictEqual([
      'additionalContext',
      'hookEventName',
    ]);
    expect(result.stdout).toContain('is an existing test');
  });
});
