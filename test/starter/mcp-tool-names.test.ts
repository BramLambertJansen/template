// A GitHub tool keeps its treatment under every MCP server name: the call count, the role gate and the starter guard.
// Tools and server names are written by hand.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide as roleGate, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { githubTracker } from '../../scripts/kit/github-calls.mjs';
import { decide as starterGuard } from '../../starter/hooks/guard.mjs';

const SERVERS = ['github', 'plugin_engineering_github', 'GitHub-Enterprise', 'my__github'];
// Servers without "github" in their name: the writing tools are guarded there too.
const ANY_SERVER = [...SERVERS, 'files', 'claude_ai_Connector'];
const under = (servers: readonly string[], tools: readonly string[]) =>
  servers.flatMap((server) => tools.map((tool) => `mcp__${server}__${tool}`));

const READING = ['get_me', 'get_file_contents'];
const LANDING = ['merge_pull_request', 'enable_pr_auto_merge'];
const WRITING = ['push_files', 'create_or_update_file', 'delete_file', ...LANDING];
const OTHER_SERVER = 'mcp__docs__search_github';

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const ROLES = ['', 'developer', 'reviewer'];

function gate(tool: string, agent: string) {
  const decision = roleGate(
    { tool_name: tool, tool_input: {}, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      networkForms: [],
      cloud: true,
    },
  );
  return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
}

const appEnv = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => [],
  branch: () => 'feat/x',
};
const guard = (tool: string) => starterGuard({ tool_name: tool, tool_input: {} }, appEnv);

/** The number of GitHub calls the count books for one tool use. */
function counted(tool: string) {
  const tracker = githubTracker();
  const use = { type: 'tool_use', id: 'call-1', name: tool, input: {} };
  tracker.add('run', [{ message: { content: [use] } }]);
  return tracker.rows()[0]?.calls ?? 0;
}

describe('GitHub MCP tools under every server name', () => {
  test('a reading GitHub tool under every server name is counted as a GitHub call and refused by the role gate, and a tool of another server with github in its own name is not counted and only asks the main session', () => {
    for (const tool of under(SERVERS, READING)) {
      expect(counted(tool), tool).toBe(1);
      for (const agent of ROLES) {
        const decision = gate(tool, agent);
        expect(decision.allow, tool).toBe(false);
        expect(decision.deny, tool).not.toStrictEqual([]);
      }
    }
    expect(counted(OTHER_SERVER)).toBe(0);
    expect(gate(OTHER_SERVER, '')).toMatchObject({ allow: false, deny: [] });
    expect(gate(OTHER_SERVER, '').ask).toHaveLength(1);
  });

  test('a tool that writes files or lands under every server name is never released by the role gate and is refused by the starter guard, and a reading tool passes the starter guard', () => {
    for (const tool of under(ANY_SERVER, WRITING)) {
      for (const agent of ROLES) expect(gate(tool, agent).allow, tool).toBe(false);
      for (const agent of ['developer', 'reviewer']) expect(gate(tool, agent).deny, tool).not.toStrictEqual([]);
      expect(guard(tool).deny, tool).not.toStrictEqual([]);
    }
    // The main session gets a question for a file-writing tool, but never one for landing on GitHub.
    for (const tool of under(SERVERS, LANDING)) expect(gate(tool, '').deny, tool).not.toStrictEqual([]);
    for (const tool of under(ANY_SERVER, READING)) expect(guard(tool), tool).toStrictEqual({ deny: [], ask: [] });
  });
});
