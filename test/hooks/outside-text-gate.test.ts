// Spec outside-text: the role gate names the new lesson reads and lets every recipe of the spec pass. Black box: `decide`
// with a stub context, because only the form counts.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { decide as starterDecide } from '../../starter/hooks/guard.mjs';

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const TEMPLATE = config.template?.repository ?? '';
if (TEMPLATE === '') throw new Error('gates.json names no template repository');

function gate(command: string, { agent = '', cloud = false } = {}) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      networkForms: ['gh *'],
      mergeTrusted: true,
      kitTrusted: true,
      runnerTrusted: true,
      cloud,
    },
  );
  return { deny: decision.deny, ask: decision.ask };
}

const R1 = `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+<zoekwoord>" --jq '.items[] | {number, title, state, user: .user.login}'`;
// CHANGED (english-conversion-names, rule 5 point 7): R2, R6 and R9 search for lessons under both labels.
const R2 = `gh api "search/issues?q=repo:<template.repository>+is:issue+is:open+label:lesson,leerpunt+<term>" --jq '[.items[] | {number, title, user: .user.login}]'`;
const R3 = `gh api "repos/<template.repository>/issues/<n>" --jq '{state, title, user: .user.login, labels: [.labels[].name], pr: (.pull_request != null)}'`;
const R4 = `gh api "repos/<template.repository>/issues/<n>" --jq '{user: .user.login, title, body}'`;
const R5 = `gh api "search/issues?q=repo:{owner}/{repo}+<zoekwoord>+is:issue" --jq '.items[] | {number, title, state, user: .user.login}'`;
const R6 = `gh api "search/issues?q=repo:<template.repository>+<term>+is:issue+is:open+label:lesson,leerpunt" --jq '[.items[] | {number, title, user: .user.login}]'`;
const R7 = `gh api "search/issues?q=repo:{owner}/{repo}+Sharpened+in:body+is:pr+is:merged&per_page=100" --jq '.items[] | {n: .number, user: .user.login, sharpened: (.body | tostring | split("Sharpened: ") | .[1:][] | .[0:400])}'`;
const R8 = `gh api "search/issues?q=repo:{owner}/{repo}+Retro+in:body+is:pr+is:merged+closed:>=<date>&per_page=100" --jq '.total_count, (.items[] | {n: .number, user: .user.login, retro: (.body | tostring | split(" Retro") | .[1:] | join(" Retro") | split(" Checklist") | first)})'`;
const R9 = `gh api "search/issues?q=repo:{owner}/{repo}+<term>+is:issue+is:closed+label:lesson,leerpunt&per_page=50" --jq '[.items[] | {number, title, state_reason, user: .user.login}]'`;
const R11 = `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+is:open+<word>" --jq '.items[] | {number, title, user: .user.login}'`;

const filled = (command: string): string =>
  command
    .replace('<template.repository>', TEMPLATE)
    .replace('<zoekwoord>', 'gate')
    .replace('<term>', 'gate')
    .replace('<word>', 'gate')
    .replace('<date>', '2026-12-24')
    .replace('<n>', '5');

describe('the refusal of a replaced lesson read', () => {
  test.each([
    { command: 'gh issue list', recipe: R2 },
    { command: 'gh issue view 5', recipe: R3 },
  ])('outside-text/AC-5: the refusal of $command holds the recipe of the card', ({ command, recipe }) => {
    expect(gate(command).deny.join('\n')).toContain(`\`${recipe}\``);
  });
});

const ROLES = ['', 'reviewer', 'unknown', 'developer', 'tester', 'architect'];
const FOR_ALL = [R1, R2, R3, R4, R5, R6, R11].map(filled);
const FOR_MAIN = [R7, R8, R9].map(filled);

const starterEnv = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => [],
  branch: () => 'feat/x',
};

const passes = { deny: [], ask: [] };

describe('the recipes through the gates', () => {
  test.each(ROLES.flatMap((agent) => FOR_ALL.map((command) => ({ agent, command }))))(
    'outside-text/AC-6: role "$agent" gets no refusal and no question ($command)',
    ({ agent, command }) => {
      const verdicts = [gate(command, { agent }), gate(command, { agent, cloud: true })];
      expect(verdicts).toStrictEqual([passes, passes]);
    },
  );

  test.each(FOR_MAIN)('outside-text/AC-6: the main session runs the skill read (%s)', (command) => {
    expect([gate(command), gate(command, { cloud: true })]).toStrictEqual([passes, passes]);
  });

  test('outside-text/AC-6: the starter guard passes its search for the main session', () => {
    const payload = { tool_name: 'Bash', tool_input: { command: filled(R11) } };
    const { deny, ask } = starterDecide(payload, starterEnv);
    expect({ deny, ask }).toStrictEqual(passes);
  });
});
