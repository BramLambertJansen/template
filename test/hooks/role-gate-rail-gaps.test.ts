import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// WS-02: closing rail gaps. Helper files in test paths (fixtures, setup, harnesses), configs that determine checks
// and docs that the architect may not write. Loads the real .claude/gates.json: fails until that is updated.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const FILES: Record<string, string> = {
  'test/rails/fixtures/secdef/good.sql': 'create function f() returns void;\n',
  'test/setup/git-env.ts': 'export const env = {};\n',
  'test/setup/git-env.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'test/rails/fixtures/depcruise/src/api/testing.int.test.ts': "test('x', () => {});\n",
  'test/rails/check-docs-write-right.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'test/api/account-harness.ts': 'export const harness = 1;\n',
  'e2e/support/login.ts': 'export const login = 1;\n',
  'vitest.config.ts': 'export default {};\n',
  'docs/framework.md': '# Framework\n',
  'docs/operations/x.md': '# x\n',
};

function run(payload: unknown) {
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
  });
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';
function verdict(payload: unknown): Verdict {
  const decision = run(payload);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...as(agent),
});

describe('WS-02: fixtures and setup are a gate (main session ask, subagent deny)', () => {
  const fixture = 'test/rails/fixtures/secdef/good.sql';
  test.each([
    { name: 'change fixture, developer', payload: edit(fixture, ['void', 'int'], 'developer'), expected: 'deny' },
    { name: 'change fixture, tester', payload: edit(fixture, ['void', 'int'], 'tester'), expected: 'deny' },
    { name: 'change fixture, main session', payload: edit(fixture, ['void', 'int']), expected: 'ask' },
    { name: 'delete fixture, tester', payload: bash(`rm ${fixture}`, 'tester'), expected: 'deny' },
    { name: 'delete fixture, main session', payload: bash(`rm ${fixture}`), expected: 'ask' },
    {
      name: 'change setup, tester',
      payload: edit('test/setup/git-env.ts', ['{}', '{ a: 1 }'], 'tester'),
      expected: 'deny',
    },
    {
      name: 'change setup, main session',
      payload: edit('test/setup/git-env.ts', ['{}', '{ a: 1 }']),
      expected: 'ask',
    },
    {
      name: 'Bash sed -i on setup, developer',
      payload: bash("sed -i 's/env/other/' test/setup/git-env.ts", 'developer'),
      expected: 'deny',
    },
    {
      name: 'Bash redirect to fixture, developer',
      payload: bash(`echo x > ${fixture}`, 'developer'),
      expected: 'deny',
    },
  ])('$name → $expected', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
  });

  test('adding a new fixture stays free (regression guard)', () => {
    expect(verdict(write('test/rails/fixtures/secdef/nieuw.sql', 'x', 'tester'))).toBe('allow');
  });
});

describe('WS-02: other helper files', () => {
  const harness = 'test/api/account-harness.ts';
  test('delete via rm: tester deny, main session ask', () => {
    expect([verdict(bash(`rm ${harness}`, 'tester')), verdict(bash(`rm ${harness}`))]).toStrictEqual(['deny', 'ask']);
  });

  test('deleting e2e/support is also a gate', () => {
    expect(verdict(bash('rm e2e/support/login.ts', 'tester'))).toBe('deny');
  });

  test('changing is allowed, with the notice "helper file changed"', () => {
    const decision = run(edit(harness, ['harness = 1', 'harness = 2'], 'tester'));

    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask).toStrictEqual([]);
    expect(decision.context.join('\n')).toContain('helper file changed');
  });

  test('changing e2e/support is allowed, with the same notice', () => {
    const decision = run(edit('e2e/support/login.ts', ['login = 1', 'login = 2'], 'tester'));

    expect(decision.deny).toStrictEqual([]);
    expect(decision.context.join('\n')).toContain('helper file changed');
  });

  test('adding a new helper file is free, without a notice', () => {
    const decision = run(write('test/api/nieuw-harness.ts', 'export {};\n', 'tester'));

    expect([decision.deny, decision.ask, decision.context]).toStrictEqual([[], [], []]);
  });

  test('regression: changing an ordinary existing test file outside fixtures/setup stays a notice, not a deny', () => {
    const decision = run(edit('test/rails/check-docs-write-right.test.ts', ["test('a'", "test('aa'"], 'tester'));

    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask).toStrictEqual([]);
    expect(decision.context.join('\n')).toContain('existing test');
    expect(decision.context.join('\n')).not.toContain('helper file changed');
  });
});

describe('WS-02 follow-up: a fixture with a test file name is also locked', () => {
  const locked = 'test/rails/fixtures/depcruise/src/api/testing.int.test.ts';
  const change: [string, string] = ["test('x'", "test('y'"];
  test.each([
    { name: 'Edit by developer', payload: edit(locked, change, 'developer'), expected: 'deny' },
    { name: 'Edit by tester', payload: edit(locked, change, 'tester'), expected: 'deny' },
    { name: 'Edit by main session', payload: edit(locked, change), expected: 'ask' },
    { name: 'rm via Bash by tester', payload: bash(`rm ${locked}`, 'tester'), expected: 'deny' },
    { name: 'rm via Bash by main session', payload: bash(`rm ${locked}`), expected: 'ask' },
    {
      name: 'Edit on setup/git-env.test.ts by tester (setup is locked)',
      payload: edit('test/setup/git-env.test.ts', ["test('a'", "test('aa'"], 'tester'),
      expected: 'deny',
    },
    {
      name: 'Write of a new test file in fixtures is free',
      payload: write('test/rails/fixtures/x/nieuw.test.ts', "test('n', () => {});\n", 'tester'),
      expected: 'allow',
    },
  ])('$name → $expected', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
  });
});

describe('WS-02: configs are a gate', () => {
  test.each([
    'vitest.config.ts',
    'playwright.config.ts',
    'vite.config.ts',
    '.prettierrc.json',
    '.prettierignore',
    'Dockerfile',
    '.dockerignore',
    'db/test.env',
  ])('%s: developer deny, main session ask', (file) => {
    expect([verdict(write(file, 'x', 'developer')), verdict(write(file, 'x'))]).toStrictEqual(['deny', 'ask']);
  });

  test('Edit by developer on vitest.config.ts → deny', () => {
    expect(verdict(edit('vitest.config.ts', ['{}', '{ a: 1 }'], 'developer'))).toBe('deny');
  });
});

// CHANGED (shared-agents, second PR): no agent has the role docs any more, so the table runs for the architect. Its own
// documents are the allowed base; every other path is refused, a gate path or not.
describe('WS-02: the architect writes its own documents and no other docs', () => {
  test.each([
    { file: 'docs/adr/0001-x.md', expected: 'allow' },
    { file: 'docs/specs/a.md', expected: 'allow' },
    { file: 'docs/framework.md', expected: 'deny' },
    { file: 'docs/dod.md', expected: 'deny' },
    { file: 'docs/roadmap.md', expected: 'deny' },
    { file: 'docs/nieuwe-app.md', expected: 'deny' },
    { file: 'docs/operations/x.md', expected: 'deny' },
    { file: 'docs/operations/runbook.md', expected: 'deny' },
    { file: 'docs/README.md', expected: 'deny' },
    { file: 'docs/gouden-pad.md', expected: 'deny' },
    { file: 'README.md', expected: 'deny' },
    { file: 'CHANGELOG.md', expected: 'deny' },
  ])('architect writes $file → $expected', ({ file, expected }) => {
    const payload =
      file === 'docs/framework.md' ? edit(file, ['# Framework', '# F'], 'architect') : write(file, 'x', 'architect');
    expect(verdict(payload)).toBe(expected);
  });
});
