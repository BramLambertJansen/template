import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec agents-leveren (point 1a, built in #850): the agent texts say what the hooks and skills actually do, and refer
// to one source instead of a copy.
const lees = (rol: string): string => readFileSync(`.claude/agents/${rol}.md`, 'utf8');

/** Point `n` of a numbered list: the line that starts with `n. `. */
function punt(tekst: string, n: number): string {
  return tekst.split('\n').find((regel) => regel.startsWith(`${String(n)}. `)) ?? '';
}

describe('agents-leveren/AC-7 tester point 4 says what the SubagentStop hook runs', () => {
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
    const woorden = (vitest[0] ?? '').split(' ');
    expect(woorden.filter((woord) => /\.(test|spec)\.tsx?$/.test(woord))).toStrictEqual(['a.test.ts', 'b.test.tsx']);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the tester instruction is English; key words instead of the sentence.
  test('agents-leveren/AC-7 english-conversion-rulebook/AC-14 point 4 of tester.md names *.int.test.ts and e2e as not run', () => {
    const vier = punt(lees('tester'), 4);
    expect(vier).toContain('`*.int.test.ts`');
    expect(heeftRegel(vier, ['runs no integration', 'pgTAP', 'e2e'])).toBe(true);
  });
});

// Evidence file of lesson #958 (spec rolhek-leerpunten/AC-11 and AC-12): structure test on the R-id and the function
// name, not on the sentence.
const heeftRegel = (tekst: string, delen: readonly string[]): boolean =>
  tekst.split('\n').some((regel) => delen.every((deel) => regel.includes(deel)));

describe('rolhek-leerpunten/AC-11 developer.md: tests and implementation go together in one commit', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-14): the developer instruction is English.
  test('rolhek-leerpunten/AC-11 english-conversion-rulebook/AC-14 a line names rolhek-leerpunten/AC-11 and one commit', () => {
    expect(heeftRegel(lees('developer'), ['rolhek-leerpunten/AC-11', 'one commit'])).toBe(true);
  });
});

describe('rolhek-leerpunten/AC-12 developer.md and tester.md: a corpus row runs only via inKooi', () => {
  test.each(['developer', 'tester'])('rolhek-leerpunten/AC-12 %s.md has a line with R-TOOL-03 and inKooi', (rol) => {
    expect(heeftRegel(lees(rol), ['R-TOOL-03', 'inKooi'])).toBe(true);
  });
});

describe('agents-leveren/AC-8 architect and docs refer to one source', () => {
  test('agents-leveren/AC-8 point 6 of the architect refers to the closing check of the skill spec, without its own list', () => {
    const architect = lees('architect');
    expect(punt(architect, 6)).toContain('.claude/skills/spec/SKILL.md');
    expect(architect).not.toContain('check:migrations');
  });

  test('agents-leveren/AC-8 the docs agent names schrijfrecht.docs and no path list', () => {
    const docs = lees('docs');
    expect(docs).toContain('schrijfrecht.docs');
    for (const pad of ['docs/reviews/', 'docs/operations/', 'CHANGELOG.md']) expect(docs).not.toContain(pad);
  });
});
