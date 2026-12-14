import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec agents-leveren (point 1c): no nested subagents or MCP for the roles, and a fixed budget with skeleton first for
// the reviewer and the architect (lessons #792, #676). Only the main session starts subagents.
function frontmatter(tekst: string): Record<string, string> {
  const blok = /^---\n([\s\S]*?)\n---\n/.exec(tekst)?.[1] ?? '';
  return Object.fromEntries(
    blok
      .split('\n')
      .map((regel) => /^([\w-]+):\s*(.*)$/.exec(regel))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', (match[2] ?? '').replace(/^"(.*)"$/, '$1')]),
  );
}

const lijst = (waarde: string | undefined): string[] =>
  (waarde ?? '')
    .split(',')
    .map((deel) => deel.trim())
    .filter((deel) => deel !== '');

/** Why this role can still start a nested subagent or MCP; empty is good. */
function gereedschapFouten(rol: string, tekst: string): string[] {
  const meta = frontmatter(tekst);
  if (meta['tools'] !== undefined) {
    const verboden = lijst(meta['tools']).filter(
      (tool) => tool === 'Agent' || tool === 'Task' || tool.startsWith('mcp__'),
    );
    return verboden.map((tool) => `${rol}: tools contains ${tool}`);
  }
  const uit = lijst(meta['disallowedTools']);
  return ['Agent', 'mcp__*']
    .filter((tool) => !uit.includes(tool))
    .map((tool) => `${rol}: disallowedTools lacks ${tool}`);
}

/** The text before the first numbered step. */
function voorStap1(tekst: string): string {
  const lichaam = tekst.replace(/^---\n[\s\S]*?\n---\n/, '');
  const index = lichaam.search(/^1\. /m);
  return index === -1 ? lichaam : lichaam.slice(0, index);
}

const rollen = readdirSync('.claude/agents')
  .filter((bestand) => bestand.endsWith('.md'))
  .map((bestand) => bestand.replace(/\.md$/, ''));
const lees = (rol: string): string => readFileSync(`.claude/agents/${rol}.md`, 'utf8');

describe('agents-leveren/AC-11 no nested Agent tool and no MCP for the roles', () => {
  test.each(rollen)('agents-leveren/AC-11 %s', (rol) => {
    expect(gereedschapFouten(rol, lees(rol))).toStrictEqual([]);
  });

  test('agents-leveren/AC-11 the check is red on a role without a list and on tools with Agent or mcp__', () => {
    expect(gereedschapFouten('x', '---\nname: x\n---\n')).toStrictEqual([
      'x: disallowedTools lacks Agent',
      'x: disallowedTools lacks mcp__*',
    ]);
    expect(gereedschapFouten('x', '---\nname: x\ndisallowedTools: mcp__*\n---\n')).toStrictEqual([
      'x: disallowedTools lacks Agent',
    ]);
    expect(gereedschapFouten('x', '---\nname: x\ntools: Read, Agent, mcp__x\n---\n')).toStrictEqual([
      'x: tools contains Agent',
      'x: tools contains mcp__x',
    ]);
  });
});

// R-TEST-02: these tests look at structure (the paragraph `Budget:` before step 1, the number, the skeleton, the
// heading `## Report`), not at whole sentences; a rewording with the same requirements stays green.
/** The paragraph before step 1 that starts with `Budget:`. */
function budgetAlinea(tekst: string): string {
  return (
    voorStap1(tekst)
      .split('\n\n')
      .find((alinea) => alinea.trim().startsWith('Budget:')) ?? ''
  );
}

describe('agents-leveren/AC-12 and AC-13 budget and skeleton first', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English; the same structure in
  // English key words and the heading `## Report`.
  test('agents-leveren/AC-12 english-conversion-rulebook/AC-14 the reviewer reports after at most 25 tool calls, with the skeleton first', () => {
    const reviewer = lees('reviewer');
    const budget = budgetAlinea(reviewer);
    expect(budget).toMatch(/\b25 tool calls\b/);
    expect(budget).toMatch(/\bskeleton\b/);
    // CHANGED (agents-leveren PR-5, review B1): the edge case "budget op" also stays.
    expect(budget).toMatch(/not checked/);
    // The closing is in its own section `## Report` (SubagentStop hook); a mention elsewhere does not count.
    const start = reviewer.indexOf('\n## Report\n');
    expect(start).toBeGreaterThan(-1);
    expect(reviewer.slice(start)).toContain('`## Bevindingen`');
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the architect instruction is English.
  test('agents-leveren/AC-13 english-conversion-rulebook/AC-14 the architect writes after at most 15 tool calls, first as a skeleton', () => {
    const budget = budgetAlinea(lees('architect'));
    expect(budget).toMatch(/\b15 tool calls\b/);
    expect(budget).toMatch(/\bskeleton\b/);
    // CHANGED (agents-leveren PR-5, review B3): the skeleton follows the template.
    expect(budget).toMatch(/\btemplate\b/);
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the sample follows the English wording.
  test('agents-leveren/AC-12 the check is red without a budget paragraph before step 1', () => {
    expect(budgetAlinea('---\nname: x\n---\n\nText.\n\n1. Step.\n\nBudget: 25 tool calls, skeleton.\n')).toBe('');
  });
});
