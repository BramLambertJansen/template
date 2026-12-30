import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/workflow.mjs';

// Spec agents-leveren (point 1a, built in #850): the agent texts say what the hooks and skills actually do, and refer
// to one source instead of a copy.
const read = (role: string): string => readFileSync(`.claude/agents/${role}.md`, 'utf8');

/** Point `n` of a numbered list: the line that starts with `n. `. */
function point(text: string, n: number): string {
  return text.split('\n').find((line) => line.startsWith(`${String(n)}. `)) ?? '';
}

describe('agents-leveren/AC-7 the tester says what the SubagentStop hook runs', () => {
  test('agents-leveren/AC-7 the hook runs Vitest only on changed unit tests, not on *.int.test.ts or e2e', () => {
    const calls: string[] = [];
    const deps = {
      run: (command: string, args: readonly string[]) => {
        calls.push([command, ...args].join(' '));
        return { code: 0, output: '{"testResults":[]}' };
      },
      changed: () => ['a.test.ts', 'b.test.tsx', 'c.int.test.ts', 'e2e/d.spec.ts'],
      read: () => null,
    };

    subagentStop({ agent_type: 'tester' }, deps);

    const vitest = calls.filter((call) => call.includes('vitest'));
    expect(vitest).toHaveLength(1);
    const words = (vitest[0] ?? '').split(' ');
    expect(words.filter((word) => /\.(test|spec)\.tsx?$/.test(word))).toStrictEqual(['a.test.ts', 'b.test.tsx']);
  });

  // CHANGED (english-conversion-rulebook/AC-14): the tester instruction is English; key words instead of the sentence.
  test('agents-leveren/AC-7 english-conversion-rulebook/AC-14 the hook line of tester.md names *.int.test.ts and e2e as not run', () => {
    // CHANGED (shared-agents, R-TEST-02): the hook exists only in the template, so it stands in its section.
    const hook =
      read('tester')
        .split('\n')
        .find((line) => line.startsWith('- Hook:')) ?? '';
    expect(hook).toContain('`*.int.test.ts`');
    expect(hasLine(hook, ['runs no integration', 'pgTAP', 'e2e'])).toBe(true);
  });
});

// Evidence file of lesson #958 (spec rolhek-leerpunten/AC-11 and AC-12): structure test on the R-id and the function
// name, not on the sentence.
const hasLine = (text: string, parts: readonly string[]): boolean =>
  text.split('\n').some((line) => parts.every((part) => line.includes(part)));

describe('rolhek-leerpunten/AC-11 developer.md: tests and implementation go together in one commit', () => {
  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the developer instruction is English.
  test('rolhek-leerpunten/AC-11 english-conversion-rulebook/AC-14 a line names rolhek-leerpunten/AC-11 and one commit', () => {
    expect(hasLine(read('developer'), ['rolhek-leerpunten/AC-11', 'one commit'])).toBe(true);
  });
});

describe('rolhek-leerpunten/AC-12 developer.md and tester.md: a corpus row runs only via inKooi', () => {
  test.each(['developer', 'tester'])('rolhek-leerpunten/AC-12 %s.md has a line with R-TOOL-03 and inKooi', (role) => {
    expect(hasLine(read(role), ['R-TOOL-03', 'inKooi'])).toBe(true);
  });
});

describe('agents-leveren/AC-8 the architect refers to one source', () => {
  test('agents-leveren/AC-8 point 6 of the architect refers to the closing check of the skill spec, without its own list', () => {
    const architect = read('architect');
    expect(point(architect, 6)).toContain('.claude/skills/spec/SKILL.md');
    expect(architect).not.toContain('check:migrations');
  });
});
