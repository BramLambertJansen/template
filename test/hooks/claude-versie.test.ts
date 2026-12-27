import { describe, expect, test } from 'vitest';
import { claudeVersieMelding, MIN_CLAUDE_VERSIE } from '../../rails/hooks/lib/claude-versie.mjs';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec rolhek-dicht AC-3: `onFailure` exists from Claude Code 2.1.295 on; the minimum is 2.1.314. session-start reports
// an older or unreadable version in the context, with the same lines as the doctor. Without `claude` (CI) no notice.
const TE_OUD = (versie: string) => [
  `✗ Claude Code ${versie} is too old: the minimum is 2.1.314`,
  '  → update Claude Code',
];
const ONLEESBAAR = ['✗ Claude Code version unreadable: the minimum is 2.1.314', '  → update Claude Code'];

describe('rolhek-dicht/AC-3: claudeVersieMelding', () => {
  test('rolhek-dicht/AC-3: the minimum version is 2.1.314', () => {
    expect(MIN_CLAUDE_VERSIE).toBe('2.1.314');
  });

  test.each([
    { geval: 'older', uitvoer: '2.1.294 (Claude Code)', verwacht: TE_OUD('2.1.294') },
    { geval: 'older (minor lower, patch higher)', uitvoer: '2.0.999 (Claude Code)', verwacht: TE_OUD('2.0.999') },
    { geval: 'older (two digits in the patch)', uitvoer: '2.1.30 (Claude Code)', verwacht: TE_OUD('2.1.30') },
    { geval: 'older (numeric, not lexical, two digits)', uitvoer: '2.1.40 (Claude Code)', verwacht: TE_OUD('2.1.40') },
    { geval: 'older (without suffix)', uitvoer: '1.9.0\n', verwacht: TE_OUD('1.9.0') },
    { geval: 'older (has onFailure)', uitvoer: '2.1.295 (Claude Code)', verwacht: TE_OUD('2.1.295') },
    { geval: 'older (one below)', uitvoer: '2.1.313 (Claude Code)', verwacht: TE_OUD('2.1.313') },
    { geval: 'equal', uitvoer: '2.1.314 (Claude Code)', verwacht: [] },
    { geval: 'newer (patch)', uitvoer: '2.1.317 (Claude Code)\n', verwacht: [] },
    { geval: 'newer (minor)', uitvoer: '2.2.0 (Claude Code)', verwacht: [] },
    { geval: 'newer (major)', uitvoer: '3.0.0 (Claude Code)', verwacht: [] },
    { geval: 'newer (numeric, not lexical)', uitvoer: '2.1.1000 (Claude Code)', verwacht: [] },
    { geval: 'unreadable', uitvoer: 'banana', verwacht: ONLEESBAAR },
    { geval: 'absent (null)', uitvoer: null, verwacht: [] },
    { geval: 'absent (empty string)', uitvoer: '', verwacht: [] },
  ])('rolhek-dicht/AC-3: $geval ($uitvoer)', ({ uitvoer, verwacht }) => {
    expect(claudeVersieMelding(uitvoer)).toStrictEqual(verwacht);
  });
});

// Fake deps as in test/hooks/sessionstart-slank.test.ts; only `claude --version` can be set.
function maak(claude: { code: number; output: string }) {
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

const regels = (claude: { code: number; output: string }) => (sessionStart(maak(claude).deps).stdout ?? '').split('\n');

describe('rolhek-dicht/AC-3: session-start puts the notice in the context', () => {
  test('rolhek-dicht/AC-3: session-start asks claude --version', () => {
    const { deps, calls } = maak({ code: 0, output: '2.1.317 (Claude Code)\n' });
    sessionStart(deps);

    expect(calls).toContain('claude --version');
  });

  test('rolhek-dicht/AC-3: a too old version gives the ✗ and → line in stdout', () => {
    const uit = regels({ code: 0, output: '2.1.200 (Claude Code)\n' });

    expect(uit).toContain('✗ Claude Code 2.1.200 is too old: the minimum is 2.1.314');
    expect(uit).toContain('  → update Claude Code');
  });

  test('rolhek-dicht/AC-3: an unreadable version gives the unreadable notice in stdout', () => {
    expect(regels({ code: 0, output: 'banana\n' })).toContain(ONLEESBAAR[0]);
  });

  test.each([
    { geval: 'claude is missing (exit 1, no output)', claude: { code: 1, output: '' } },
    { geval: 'new version', claude: { code: 0, output: '2.1.317 (Claude Code)\n' } },
    { geval: 'equal version', claude: { code: 0, output: '2.1.314 (Claude Code)\n' } },
  ])('rolhek-dicht/AC-3: no notice with $geval', ({ claude }) => {
    const uit = regels(claude);

    expect(uit.filter((regel) => regel.includes('Claude Code'))).toStrictEqual([]);
    expect(uit).not.toContain('  → update Claude Code');
  });
});
