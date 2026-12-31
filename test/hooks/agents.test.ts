import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { manifestRules } from '../../scripts/kit/starter-assemble.mjs';

// CHANGED (shared-agents/AC-8, R-TEST-02): four roles, the owner dropped `docs` (24 December 2026).
// The four roles and the skills (framework §8, ADR 0045): fixed frontmatter, so the workflow does not shift unnoticed.
// The role gate (.claude/gates.json) sets write access per role, not the tools list; only the reviewer is limited here.
function frontmatter(file: string): Record<string, string> {
  const text = readFileSync(file, 'utf8');
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    block
      .split('\n')
      .map((line) => /^([\w-]+):\s*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', match[2] ?? '']),
  );
}

// CHANGED (framework-refactor-review step 1): the builder runs on Sonnet instead of the main session's model, and
// every role has a fixed effort, so a spawn costs the same whichever model the main session runs on.
// CHANGED (framework-refactor ticket 14, owner decision 22 December 2026): the developer runs at low effort by default;
// ultra work gets medium per call (R-WORK-04).
const ROLES = { architect: 'opus', developer: 'sonnet', tester: 'sonnet', reviewer: 'opus' } as const;
const EFFORT = { architect: 'high', developer: 'low', tester: 'medium', reviewer: 'high' } as const;

describe('subagents', () => {
  test('exactly the four roles from framework §8', () => {
    expect(
      readdirSync('.claude/agents')
        .filter((file) => file.endsWith('.md'))
        .sort(),
    ).toStrictEqual(
      Object.keys(ROLES)
        .map((role) => `${role}.md`)
        .sort(),
    );
  });

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the agent instructions are English; step 1 starts with the facts.
  test.each(Object.entries(ROLES))(
    'english-conversion-rulebook/AC-14 %s: name, model %s, maxTurns and "start with the facts"',
    (role, model) => {
      const meta = frontmatter(`.claude/agents/${role}.md`);

      expect([meta['name'], meta['model'], Number(meta['maxTurns']) > 0]).toStrictEqual([role, model, true]);
      expect(readFileSync(`.claude/agents/${role}.md`, 'utf8')).toMatch(/^1\. Start with the facts/m);
    },
  );

  test.each(Object.entries(EFFORT))('framework-refactor-review step 1 %s: effort %s', (role, effort) => {
    expect(frontmatter(`.claude/agents/${role}.md`)['effort']).toBe(effort);
  });

  test('reviewer: read only (Read, Grep, Glob, Bash) and the report under "## Findings" (SubagentStop hook)', () => {
    expect(frontmatter('.claude/agents/reviewer.md')['tools']).toBe('Read, Grep, Glob, Bash');
    expect(readFileSync('.claude/agents/reviewer.md', 'utf8')).toContain('## Findings');
  });
});

// WS-06: MCP tools are removed from the toolset for these roles (besides the role gate, which refuses subagent MCP).
describe('subagents: no MCP (WS-06)', () => {
  test.each(['tester', 'architect'])('%s: disallowedTools contains mcp__*', (role) => {
    const list = (frontmatter(`.claude/agents/${role}.md`)['disallowedTools'] ?? '')
      .split(',')
      .map((tool) => tool.trim());

    expect(list).toContain('mcp__*');
  });
});

describe('skills', () => {
  const skills = readdirSync('.claude/skills', { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  test('the skills of the template (without release)', () => {
    expect(skills.sort()).toStrictEqual(
      [
        'council',
        'debug',
        // CHANGED (deliver/AC-1, R-TEST-02): `deliver` in place of `opleveren`.
        'deliver',
        'dependency-vetting',
        'handoff',
        'intake',
        'merge-conflicts',
        'migration',
        'new-route',
        'new-component',
        'new-screen',
        'new-integration',
        // CHANGED (spec design-skill): design in place of adopt-design.
        'design',
        'plan',
        'security-review',
        'skill-sharpen',
        'spec',
        'tdd',
      ].sort(),
    );
  });

  test.each(skills)('%s: name and description', (skill) => {
    const meta = frontmatter(`.claude/skills/${skill}/SKILL.md`);

    expect([meta['name'], (meta['description'] ?? '').length > 20]).toStrictEqual([skill, true]);
  });

  // CHANGED (spec shared-skills): a skill that also goes to the starter reads the repo file instead (AC-4 there).
  const { trees } = manifestRules(JSON.parse(readFileSync('.kit/starter.json', 'utf8')));
  const own = skills.filter((skill) => !trees.some(({ dir }) => dir === `.claude/skills/${skill}`));

  test.each(own)('%s: the live facts via !-injection', (skill) => {
    expect(readFileSync(`.claude/skills/${skill}/SKILL.md`, 'utf8')).toContain('!`node scripts/kit/facts.mjs');
  });
});

// Overnameplan 1a: Claude Code reads the frontmatter as YAML. Strict YAML refuses a plain scalar with `: ` or ` #`, and
// a value that starts with an indicator means something else. Without a YAML dependency: these rules cover the shape
// that agents and skills use (one `sleutel: waarde` per line).
const INDICATOR = /^[-?:,[\]{}#&*!|>%@`]/;

function yamlErrors(file: string, text: string): string[] {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
  if (block === undefined) return [`${file}: no frontmatter`];
  return block.split('\n').flatMap((line, index) => {
    const where = `${file}:${String(index + 2)}`;
    const match = /^([\w-]+):(?: (.*))?$/.exec(line);
    if (match === null) return [`${where}: no "key: value"`];
    const value = match[2] ?? '';
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) return [];
    if (value.startsWith('"') || value.startsWith("'")) return [`${where}: quote not closed`];
    if (value.includes(': ') || value.includes(' #') || value.endsWith(':'))
      return [`${where}: plain scalar with ': ' or ' #', quote the value`];
    return INDICATOR.test(value) ? [`${where}: starts with a YAML indicator, quote the value`] : [];
  });
}

// CHANGED (spec agents-leveren, PR-3): only the test names got their AC id (AC-5, AC-6), for the AC coverage.
describe('frontmatter is strict YAML (takeover plan 1a)', () => {
  const files = [
    ...readdirSync('.claude/agents')
      .filter((file) => file.endsWith('.md'))
      .map((file) => `.claude/agents/${file}`),
    ...readdirSync('.claude/skills', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `.claude/skills/${entry.name}/SKILL.md`),
  ];

  test.each(files)('agents-leveren/AC-6 %s', (file) => {
    expect(yamlErrors(file, readFileSync(file, 'utf8'))).toStrictEqual([]);
  });

  test('agents-leveren/AC-5 the check is red on an unquoted description with ": "', () => {
    expect(yamlErrors('x.md', '---\nname: x\ndescription: Does something: and more\n---\n')).toStrictEqual([
      "x.md:3: plain scalar with ': ' or ' #', quote the value",
    ]);
  });

  test('agents-leveren/AC-5 the check is green on the same description between double quotes', () => {
    expect(yamlErrors('x.md', '---\nname: x\ndescription: "Does something: and more"\n---\n')).toStrictEqual([]);
  });

  test('agents-leveren/AC-5 the check is red on an unclosed quote, an indicator and " #"', () => {
    expect(yamlErrors('x.md', '---\na: "open\nb: *alias\nc: text #comment\n---\n')).toStrictEqual([
      'x.md:2: quote not closed',
      'x.md:3: starts with a YAML indicator, quote the value',
      "x.md:4: plain scalar with ': ' or ' #', quote the value",
    ]);
  });
});
