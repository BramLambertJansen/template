import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import * as gate from '../../rails/hooks/lib/role-gate.mjs';

// spec shared-agents, "The role `docs` goes from the role gate": the agent files, the write rows and the role names of
// the gate are one list, and the name `docs` has the rights of any name the gate does not know.
const ROOT = '/repo';
const config = gate.loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function decision(agent: string, tool: string, input: Record<string, string>) {
  return gate.decide(
    { tool_name: tool, tool_input: input, agent_type: agent },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
}

function verdict(agent: string, tool: string, input: Record<string, string>): 'allow' | 'ask' | 'deny' {
  const { deny, ask } = decision(agent, tool, input);
  if (deny.length > 0) return 'deny';
  return ask.length > 0 ? 'ask' : 'allow';
}

const write = (agent: string, path: string) => verdict(agent, 'Write', { file_path: `${ROOT}/${path}`, content: 'x' });
const bash = (agent: string, command: string) => verdict(agent, 'Bash', { command });

const agentFiles = () =>
  readdirSync('.claude/agents')
    .filter((file) => file.endsWith('.md'))
    .map((file) => file.slice(0, -'.md'.length))
    .sort();

/** `SUBAGENT_ROLES` as the gate exports it; fails on an assertion when it is missing or no set of names. */
function subagentRoles(): string[] {
  const exported = new Map<string, unknown>(Object.entries(gate)).get('SUBAGENT_ROLES');
  expect(exported, 'role-gate.mjs exports SUBAGENT_ROLES as a Set').toBeInstanceOf(Set);
  const members: unknown[] = exported instanceof Set ? [...exported] : [];
  const names = members.filter((member): member is string => typeof member === 'string');
  expect(names, 'every member of SUBAGENT_ROLES is a name').toHaveLength(members.length);
  return names.sort();
}

describe('shared-agents/AC-13: agent files, write rows and role names are one list', () => {
  test('shared-agents/AC-13: schrijfrecht of gates.json holds the names of the agent files', () => {
    expect(agentFiles()).not.toHaveLength(0);
    expect(Object.keys(config.schrijfrecht).sort()).toStrictEqual(agentFiles());
  });

  test('shared-agents/AC-13: SUBAGENT_ROLES holds the names of the agent files', () => {
    expect(agentFiles()).not.toHaveLength(0);
    expect(subagentRoles()).toStrictEqual(agentFiles());
  });

  test('shared-agents/AC-13: roleOf gives each agent its own name', () => {
    expect(agentFiles()).not.toHaveLength(0);
    expect(agentFiles().map((name) => gate.roleOf(name))).toStrictEqual(agentFiles());
  });

  test('shared-agents/AC-13: roleOf gives reviewer for docs', () => {
    expect(gate.roleOf('docs')).toBe('reviewer');
  });
});

// The paths of the old row `schrijfrecht.docs`, written out: the row itself is gone after the build.
const DOCS_PATHS = ['docs/operations/x.md', 'docs/README.md', 'docs/golden-path.md', 'README.md', 'CHANGELOG.md'];
const UNKNOWN = 'general-purpose';

describe('shared-agents/AC-14: a subagent named docs has the rights of an unknown one', () => {
  test.each(DOCS_PATHS)('shared-agents/AC-14: Write to %s is refused', (path) => {
    expect(write('developer', path)).toBe('allow');
    expect(write(UNKNOWN, path)).toBe('deny');
    expect(write('docs', path)).toBe('deny');
  });

  test.each(DOCS_PATHS)('shared-agents/AC-14: a Bash redirect to %s is refused', (path) => {
    const command = `echo x > ${path}`;
    expect(bash('developer', command)).toBe('allow');
    expect(bash(UNKNOWN, command)).toBe('deny');
    expect(bash('docs', command)).toBe('deny');
  });

  test.each(DOCS_PATHS)('shared-agents/AC-14: git show HEAD:%s passes', (path) => {
    expect(bash('docs', `git show HEAD:${path}`)).toBe('allow');
  });

  test("shared-agents/AC-14: gh api with an open endpoint is refused by the reviewer's reader", () => {
    const command = 'gh api repos/o/r/issues';
    const refusal = (agent: string) => decision(agent, 'Bash', { command }).deny.join('\n');
    expect(bash('architect', command)).toBe('allow');
    expect(refusal(UNKNOWN)).toContain('reviewer: `gh api` only with');
    expect(refusal('docs')).toContain('reviewer: `gh api` only with');
  });
});
