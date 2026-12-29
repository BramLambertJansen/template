import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Spec rolhek-herstel/AC-3 (lesson #688): a subagent that deletes an existing test file, skips it or removes cases
// from it gets a refusal that names the route (the main session gets the question to the owner). The main session
// keeps its question without that addition; a fixture or setup keeps the existing message.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const TEST = 'src/api/routes/a.test.ts';
const FIXTURE = 'test/rails/fixtures/secdef/good.sql';
const FILES: Record<string, string> = {
  [TEST]: "test('a', () => {});\ntest('b', () => {});\n",
  [FIXTURE]: 'create function f() returns void;\n',
};

// The verbatim test approval text from the spec ("Reuse and UX").
const TEST_APPROVAL =
  '; if a merged spec names the approval (Also affects), the main session makes this change: it gets the question to the owner (spec rolhek-herstel/AC-3)';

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

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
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
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });

/** Every change that `existingTest` counts as a skip, a removal or a deletion, as a payload for a role. */
const CHANGES: readonly { name: string; payload: (agent?: string) => unknown }[] = [
  { name: 'remove test cases (Write)', payload: (a) => write(TEST, "test('a', () => {});\n", a) },
  { name: 'remove test cases (Edit)', payload: (a) => edit(TEST, ["test('b', () => {});\n", ''], a) },
  { name: 'skip a test (Edit)', payload: (a) => edit(TEST, ["test('a'", "test.skip('a'"], a) },
  { name: 'delete the file (Bash)', payload: (a) => bash(`rm ${TEST}`, a) },
];

describe('rolhek-herstel/AC-3: test approval notice in existingTest', () => {
  test.each(['tester', 'developer'])(
    'rolhek-herstel/AC-3: %s gets a refusal that ends with the test approval text',
    (agent) => {
      for (const { name, payload } of CHANGES) {
        const decision = run(payload(agent));
        const endsOnText = decision.deny.some((reason) => reason.endsWith(TEST_APPROVAL));
        expect({ name, agent, endsOnText }).toEqual({ name, agent, endsOnText: true });
      }
    },
  );

  test('rolhek-herstel/AC-3: the main session gets the question without the test approval text', () => {
    for (const { name, payload } of CHANGES) {
      const decision = run(payload());
      // The question stays: the owner decides (ask), no refusal and no addition.
      expect({ name, deny: decision.deny.length, ask: decision.ask.length > 0 }).toEqual({
        name,
        deny: 0,
        ask: true,
      });
      expect({
        name,
        metTekst: decision.ask.some((reason) => reason.includes('main session makes this change')),
      }).toEqual({
        name,
        metTekst: false,
      });
    }
  });

  test('rolhek-herstel/AC-3: the addition is the test approval route and does not replace the existing message', () => {
    const decision = run(edit(TEST, ["test('a'", "test.skip('a'"], 'developer'));
    const reason = decision.deny.find((text) => text.endsWith(TEST_APPROVAL)) ?? '';
    expect(reason).toContain(`${TEST}: skip a test only with approval of the owner (AGENTS.md)`);
  });

  test.each(['tester', 'developer'])(
    'rolhek-herstel/AC-3: a fixture (LOCKED_HELPERS) keeps the existing message for %s, without the test approval text',
    (agent) => {
      const decision = run(edit(FIXTURE, ['void', 'int'], agent));
      expect(decision.deny.some((reason) => reason.includes('is a fixture or setup'))).toBe(true);
      expect(decision.deny.filter((reason) => reason.includes(TEST_APPROVAL))).toEqual([]);
    },
  );

  test('rolhek-herstel/AC-3: a fixture keeps the question for the main session without the test approval text', () => {
    const decision = run(edit(FIXTURE, ['void', 'int']));
    expect(decision.ask.some((reason) => reason.includes('is a fixture or setup'))).toBe(true);
    expect(decision.ask.filter((reason) => reason.includes(TEST_APPROVAL))).toEqual([]);
  });
});

describe('rolhek-herstel/AC-3: .claude/agents/tester.md', () => {
  // CHANGED (english-conversion-rulebook/AC-14): the tester instruction is English; key words instead of the sentence.
  test('rolhek-herstel/AC-3 english-conversion-rulebook/AC-14: the line on existing tests names the route via the main session and the merged spec', () => {
    // CHANGED (shared-agents, R-TEST-02): the same rule, now in the section of this repository.
    const lines = readFileSync('.claude/agents/tester.md', 'utf8').split('\n');
    const point = lines.find((line) => line.startsWith('- Existing tests:')) ?? '';
    expect(point).toContain('You do not change or delete existing tests without');
    expect(point).toContain("owner's approval");
    expect(point).toContain('main session');
    expect(point).toContain('merged spec');
    expect(point).toContain('R-TEST-02');
  });
});
