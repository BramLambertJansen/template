import { describe, expect, test } from 'vitest';
import { claudeVersionMessage, MIN_CLAUDE_VERSION } from '../../rails/hooks/lib/claude-versie.mjs';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec rolhek-dicht AC-3: `onFailure` exists from Claude Code 2.1.295 on; the minimum is 2.1.314. session-start reports
// an older or unreadable version in the context, with the same lines as the doctor. Without `claude` (CI) no notice.
const TOO_OLD = (version: string) => [
  `✗ Claude Code ${version} is too old: the minimum is 2.1.314`,
  '  → update Claude Code',
];
const UNREADABLE = ['✗ Claude Code version unreadable: the minimum is 2.1.314', '  → update Claude Code'];

describe('rolhek-dicht/AC-3: claudeVersionMessage', () => {
  test('rolhek-dicht/AC-3: the minimum version is 2.1.314', () => {
    expect(MIN_CLAUDE_VERSION).toBe('2.1.314');
  });

  test.each([
    { testCase: 'older', output: '2.1.294 (Claude Code)', expected: TOO_OLD('2.1.294') },
    { testCase: 'older (minor lower, patch higher)', output: '2.0.999 (Claude Code)', expected: TOO_OLD('2.0.999') },
    { testCase: 'older (two digits in the patch)', output: '2.1.30 (Claude Code)', expected: TOO_OLD('2.1.30') },
    {
      testCase: 'older (numeric, not lexical, two digits)',
      output: '2.1.40 (Claude Code)',
      expected: TOO_OLD('2.1.40'),
    },
    { testCase: 'older (without suffix)', output: '1.9.0\n', expected: TOO_OLD('1.9.0') },
    { testCase: 'older (has onFailure)', output: '2.1.295 (Claude Code)', expected: TOO_OLD('2.1.295') },
    { testCase: 'older (one below)', output: '2.1.313 (Claude Code)', expected: TOO_OLD('2.1.313') },
    { testCase: 'equal', output: '2.1.314 (Claude Code)', expected: [] },
    { testCase: 'newer (patch)', output: '2.1.317 (Claude Code)\n', expected: [] },
    { testCase: 'newer (minor)', output: '2.2.0 (Claude Code)', expected: [] },
    { testCase: 'newer (major)', output: '3.0.0 (Claude Code)', expected: [] },
    { testCase: 'newer (numeric, not lexical)', output: '2.1.1000 (Claude Code)', expected: [] },
    { testCase: 'unreadable', output: 'banana', expected: UNREADABLE },
    { testCase: 'absent (null)', output: null, expected: [] },
    { testCase: 'absent (empty string)', output: '', expected: [] },
  ])('rolhek-dicht/AC-3: $testCase ($output)', ({ output, expected }) => {
    expect(claudeVersionMessage(output)).toStrictEqual(expected);
  });
});

// Fake deps as in test/hooks/sessionstart-slank.test.ts; only `claude --version` can be set.
function make(claude: { code: number; output: string }) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        if (line.startsWith('git rev-parse')) return { code: 0, output: 'feat/x\n' };
        if (line.startsWith('git rev-list')) return { code: 0, output: '0\t0' };
        if (command === 'gh') return { code: 1, output: '' };
        if (command === 'claude') return claude;
        if (command === 'scripts/doctor.sh') return { code: 0, output: '' };
        return { code: 0, output: '' };
      },
      changed: () => [],
      read: () => null,
    },
  };
}

const lines = (claude: { code: number; output: string }) => (sessionStart(make(claude).deps).stdout ?? '').split('\n');

describe('rolhek-dicht/AC-3: session-start puts the notice in the context', () => {
  test('rolhek-dicht/AC-3: session-start asks claude --version', () => {
    const { deps, calls } = make({ code: 0, output: '2.1.317 (Claude Code)\n' });
    sessionStart(deps);

    expect(calls).toContain('claude --version');
  });

  test('rolhek-dicht/AC-3: a too old version gives the ✗ and → line in stdout', () => {
    const out = lines({ code: 0, output: '2.1.200 (Claude Code)\n' });

    expect(out).toContain('✗ Claude Code 2.1.200 is too old: the minimum is 2.1.314');
    expect(out).toContain('  → update Claude Code');
  });

  test('rolhek-dicht/AC-3: an unreadable version gives the unreadable notice in stdout', () => {
    expect(lines({ code: 0, output: 'banana\n' })).toContain(UNREADABLE[0]);
  });

  test.each([
    { testCase: 'claude is missing (exit 1, no output)', claude: { code: 1, output: '' } },
    { testCase: 'new version', claude: { code: 0, output: '2.1.317 (Claude Code)\n' } },
    { testCase: 'equal version', claude: { code: 0, output: '2.1.314 (Claude Code)\n' } },
  ])('rolhek-dicht/AC-3: no notice with $testCase', ({ claude }) => {
    const out = lines(claude);

    expect(out.filter((line) => line.includes('Claude Code'))).toStrictEqual([]);
    expect(out).not.toContain('  → update Claude Code');
  });
});
