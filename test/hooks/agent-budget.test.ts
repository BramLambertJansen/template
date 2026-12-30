import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec agents-leveren (point 1c): no nested subagents or MCP for the roles, and a fixed budget with skeleton first for
// the reviewer and the architect (lessons #792, #676). Only the main session starts subagents.
function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    block
      .split('\n')
      .map((line) => /^([\w-]+):\s*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', (match[2] ?? '').replace(/^"(.*)"$/, '$1')]),
  );
}

const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** Why this role can still start a nested subagent or MCP; empty is good. */
function toolErrors(role: string, text: string): string[] {
  const meta = frontmatter(text);
  if (meta['tools'] !== undefined) {
    const forbidden = list(meta['tools']).filter(
      (tool) => tool === 'Agent' || tool === 'Task' || tool.startsWith('mcp__'),
    );
    return forbidden.map((tool) => `${role}: tools contains ${tool}`);
  }
  const out = list(meta['disallowedTools']);
  return ['Agent', 'mcp__*']
    .filter((tool) => !out.includes(tool))
    .map((tool) => `${role}: disallowedTools lacks ${tool}`);
}

/** The text before the first numbered step. */
function beforeStep1(text: string): string {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const index = body.search(/^1\. /m);
  return index === -1 ? body : body.slice(0, index);
}

const roles = readdirSync('.claude/agents')
  .filter((file) => file.endsWith('.md'))
  .map((file) => file.replace(/\.md$/, ''));
const read = (role: string): string => readFileSync(`.claude/agents/${role}.md`, 'utf8');

describe('agents-leveren/AC-11 no nested Agent tool and no MCP for the roles', () => {
  test.each(roles)('agents-leveren/AC-11 %s', (role) => {
    expect(toolErrors(role, read(role))).toStrictEqual([]);
  });

  test('agents-leveren/AC-11 the check is red on a role without a list and on tools with Agent or mcp__', () => {
    expect(toolErrors('x', '---\nname: x\n---\n')).toStrictEqual([
      'x: disallowedTools lacks Agent',
      'x: disallowedTools lacks mcp__*',
    ]);
    expect(toolErrors('x', '---\nname: x\ndisallowedTools: mcp__*\n---\n')).toStrictEqual([
      'x: disallowedTools lacks Agent',
    ]);
    expect(toolErrors('x', '---\nname: x\ntools: Read, Agent, mcp__x\n---\n')).toStrictEqual([
      'x: tools contains Agent',
      'x: tools contains mcp__x',
    ]);
  });
});

// R-TEST-02: these tests look at structure (the paragraph `Budget:` before step 1, the number, the skeleton, the
// heading `## Report`), not at whole sentences. Two phrases of the reviewer are pinned literally (review-room),
// because turning them around stayed green: the ceiling ("max", "at most") and "name what was not checked".
/** The paragraph before step 1 that starts with `Budget:`. */
function budgetParagraph(text: string): string {
  return (
    beforeStep1(text)
      .split('\n\n')
      .find((paragraph) => paragraph.trim().startsWith('Budget:')) ?? ''
  );
}

describe('agents-leveren/AC-12 and AC-13 budget and skeleton first', () => {
  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the reviewer instruction is English; the same structure in
  // English key words and the heading `## Report`.
  // CHANGED (review-room): the owner gave the reviewer more room, 25 to 50 tool calls (spec review-room).
  test('agents-leveren/AC-12 english-conversion-rulebook/AC-14 the reviewer reports after at most 50 tool calls, with the skeleton first', () => {
    const reviewer = read('reviewer');
    const budget = budgetParagraph(reviewer);
    expect(budget).toMatch(/^Budget: (?:at most|max) 50 tool calls\b/);
    expect(budget).toMatch(/\bskeleton\b/);
    // CHANGED (agents-leveren PR-5, review B1): the edge case "budget op" also stays.
    expect(budget).toMatch(/\bdeliver(?:,| and) name what was not checked\b/);
    // The closing is in its own section `## Report` (SubagentStop hook); a mention elsewhere does not count.
    const start = reviewer.indexOf('\n## Report\n');
    expect(start).toBeGreaterThan(-1);
    expect(reviewer.slice(start)).toContain('`## Findings`');
  });

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the architect instruction is English.
  test('agents-leveren/AC-13 english-conversion-rulebook/AC-14 the architect writes after at most 15 tool calls, first as a skeleton', () => {
    const budget = budgetParagraph(read('architect'));
    expect(budget).toMatch(/\b15 tool calls\b/);
    expect(budget).toMatch(/\bskeleton\b/);
    // CHANGED (agents-leveren PR-5, review B3): the skeleton follows the template.
    expect(budget).toMatch(/\btemplate\b/);
  });

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the sample follows the English wording.
  test('agents-leveren/AC-12 the check is red without a budget paragraph before step 1', () => {
    expect(budgetParagraph('---\nname: x\n---\n\nText.\n\n1. Step.\n\nBudget: 25 tool calls, skeleton.\n')).toBe('');
  });
});

// Spec review-room: the reviewer can read a whole ultra diff, in the template and in apps.
const reviewers = ['.claude/agents/reviewer.md', 'starter/.claude/agents/reviewer.md'];

describe('review-room: more room for the reviewer', () => {
  test.each(reviewers)('review-room/AC-1 the budget paragraph names 50 tool calls: %s', (file) => {
    const budget = budgetParagraph(readFileSync(file, 'utf8'));
    expect(budget).toMatch(/^Budget: (?:at most|max) 50 tool calls\b/);
    expect(budget).toMatch(/\bskeleton\b/);
    expect(budget).toMatch(/\bdeliver(?:,| and) name what was not checked\b/);
  });

  test.each(reviewers)('review-room/AC-2 maxTurns is 80: %s', (file) => {
    expect(frontmatter(readFileSync(file, 'utf8'))['maxTurns']).toBe('80');
  });

  test.each([
    { file: '.claude/agents/reviewer.md', start: 'Before building,', limit: /\bBrief \(full\): max 10 calls\b/ },
    { file: 'starter/.claude/agents/reviewer.md', start: 'Brief review', limit: /\bat most 10 tool calls\b/ },
  ])('review-room/AC-4 the brief review keeps its cap of 10 calls: $file', ({ file, start, limit }) => {
    const line = readFileSync(file, 'utf8')
      .split('\n')
      .find((candidate) => candidate.startsWith(start));
    expect(line).toMatch(limit);
  });
});
