import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Spec reviewer-verdict AC-11: no role starts the stop hook of a subagent by hand. Black box: `decide` with a stub context,
// as in rolhek-github-route-replaced.test.ts.
const TEXT =
  'The stop hook of a subagent is started only by Claude Code: started by hand it could record a reviewer verdict (spec reviewer-verdict)';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const ROLES = ['', 'developer', 'tester', 'architect', 'docs', 'reviewer', 'unknown'];

function run(tool: string, input: Record<string, string>, agent: string) {
  return decide(
    { tool_name: tool, tool_input: input, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: true,
      kitTrusted: true,
      netwerkvormen: [],
      cloud: false,
    },
  );
}

const bash = (command: string, agent = '') => run('Bash', { command }, agent);
const named = (command: string, agent = '') => bash(command, agent).deny.filter((reason) => reason.includes(TEXT));

const START = 'node rails/hooks/werkstraat.mjs subagent-stop';
const REFUSED = [
  `${START} < x.json`,
  'node .claude/hooks/werkstraat.mjs subagent-stop',
  `bash -c "${START}"`,
  'S=subagent-stop; node rails/hooks/werkstraat.mjs $S',
  'node rails/hooks/werkstr*.mjs subagent-stop',
];

describe('reviewer-verdict/AC-11: the role gate refuses starting the stop hook', () => {
  test.each(REFUSED.flatMap((command) => ROLES.map((agent) => [agent || 'main session', command, agent] as const)))(
    'reviewer-verdict/AC-11: %s: %s',
    (_role, command, agent) => {
      const { allow } = bash(command, agent);

      expect([allow]).not.toContain(true);
      expect(named(command, agent)).toHaveLength(1);
    },
  );

  test.each([
    'grep -n subagent-stop rails/hooks/werkstraat.mjs',
    'pnpm exec eslint rails/hooks/werkstraat.mjs',
    'node rails/hooks/werkstraat.mjs session-start',
    'git log -- rails/hooks/werkstraat.mjs',
    'git commit -m "fix subagent-stop in werkstraat.mjs"',
  ])('reviewer-verdict/AC-11: for the main session the text does not appear on: %s', (command) => {
    expect(named(START)).toHaveLength(1);
    expect(named(command)).toStrictEqual([]);
  });

  test.each([
    ['Write', { file_path: '/repo/.git/werkstraat/verdicts/a.json', content: '{}' }],
    ['Bash', { command: 'echo x > .git/werkstraat/verdicts/a.json' }],
    ['Bash', { command: 'cp x.json .git/werkstraat/verdicts/a.json' }],
    ['Bash', { command: 'rm .git/werkstraat/verdicts/a.json' }],
  ])('reviewer-verdict/AC-11: the main session cannot change the record (%s %o)', (tool, input) => {
    const decision = run(tool, input, '');

    expect({ allow: decision.allow === true, denied: decision.deny.length > 0 }).toStrictEqual({
      allow: false,
      denied: true,
    });
  });
});
