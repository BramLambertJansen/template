import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';
import { decide, ghForbidden, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// compacte-kennisbasis-rails/AC-17 (PR 6b-1, gate label gone): no role sets or removes a label with `gh pr create` or
// `gh pr edit`, whatever the label name. Read filters (`gh pr list --label x`) and the lesson form of `gh issue create`
// stay.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const ctx = {
  root: ROOT,
  cwd: ROOT,
  config,
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
};

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` reads and lesson forms are replaced; "replaced" means that no
// other rule refuses the command.
function verdict(command: string, role?: string) {
  const d = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    ctx,
  );
  if (onlyReplacedIssue(d.deny)) return 'replaced';
  if (d.deny.length > 0) return 'deny';
  return d.ask.length > 0 ? 'ask' : 'allow';
}

const ROLES = [
  { role: 'main session', agent: undefined },
  { role: 'developer', agent: 'developer' },
  { role: 'tester', agent: 'tester' },
  { role: 'reviewer', agent: 'reviewer' },
  { role: 'unknown', agent: 'unknown-role' },
];
const FLAGS = [
  '-l bug',
  '--label bug',
  '--label=bug',
  '--add-label bug',
  '--add-label=bug',
  '--remove-label bug',
  '--remove-label=bug',
];
const COMMANDS = ['gh pr create --title t --body b', 'gh pr edit 1'];

describe('compacte-kennisbasis-rails/AC-17: no role sets labels on a PR', () => {
  const testCases = ROLES.flatMap(({ role, agent }) =>
    COMMANDS.flatMap((base) => FLAGS.map((flag) => ({ role, agent, command: `${base} ${flag}` }))),
  );

  test.each(testCases)('compacte-kennisbasis-rails/AC-17 $role: $command → deny', ({ agent, command }) => {
    expect(verdict(command, agent)).toBe('deny');
  });

  const DETOURS = [
    'gh pr --add-label bug edit 1',
    'gh pr -l bug create --title t --body b',
    'gh pr --label=bug create --title t --body b',
    'gh -R o/r pr edit 1 --add-label bug',
    'gh pr -dl bug create --title t --body b',
    'gh pr new --title t --body b --label bug',
    'gh pr new -l bug',
    'gh issue edit 1 --add-label bug',
    'gh issue edit 1 --remove-label bug',
    'gh issue edit 1 --add-label=bug',
    'gh issue --add-label bug edit 1',
    'gh pr --body x review 1 --approve',
    'gh pr --body x review 1',
    'gh pr --body x review 1 --comment',
    'gh pr --body x review 1 --request-changes',
    'gh pr --body x merge 1',
    'gh pr -R o/r --body x merge --auto 1',
    'gh pr --body -R review 1 --comment',
    'gh pr --body -R merge 1',
    'gh pr --title -R create -l bug --body b',
  ];
  const detourCases = ROLES.flatMap(({ role, agent }) => DETOURS.map((command) => ({ role, agent, command })));

  test.each(detourCases)('compacte-kennisbasis-rails/AC-17 detour $role: $command → deny', ({ agent, command }) => {
    expect(verdict(command, agent)).toBe('deny');
  });

  test('compacte-kennisbasis-rails/AC-17 main session: read filters and edits without a label get no label refusal', () => {
    expect(verdict('gh issue list --label bug')).toBe('replaced');
    // CHANGED (ADR 0101, leerlus-bewijs/AC-11): a gh issue edit without --repo is now ask for the main session; so this
    // line tests the intent (an edit without a label is not refused) in the valid form with the template repo.
    expect(verdict('gh issue edit --repo BramLambertJansen/template 1 --title t')).toBe('replaced');
    expect(verdict('gh pr edit 1 --title t')).toBe('allow');
  });

  test.each(ROLES)('compacte-kennisbasis-rails/AC-17 $role: gh pr review and API labels stay refused', ({ agent }) => {
    expect(verdict('gh pr review 1 --approve', agent)).toBe('deny');
    expect(verdict('gh api repos/o/r/issues/1/labels -f labels[]=bug', agent)).toBe('deny');
    expect(verdict('gh api repos/o/r/pulls/1/reviews -f event=APPROVE', agent)).toBe('deny');
    expect(verdict('gh api repos/o/r/statuses/abc -f state=success', agent)).toBe('deny');
  });

  // github-route/AC-16 (R-TEST-02): `gh pr create` and the porcelain reads are refused for every role, so the label ban
  // proves its limits on `gh issue` reads, `gh pr edit` and a `gh api` read.
  test('compacte-kennisbasis-rails/AC-17 main session: gh pr comment stays allowed and gh issue list --label gets no label refusal', () => {
    expect(verdict('gh pr comment 1 --body b')).toBe('allow');
    expect(verdict('gh issue list --label bug')).toBe('replaced');
    expect(verdict('gh issue list -l bug')).toBe('replaced');
  });

  test('compacte-kennisbasis-rails/AC-17 main session: gh issue list --label=x gets no label refusal', () => {
    expect(verdict('gh issue list --label=bug')).toBe('replaced');
  });

  test('compacte-kennisbasis-rails/AC-17 main session: gh pr edit without a label (title, body) stays allowed', () => {
    expect(verdict('gh pr edit 1 --title t --body b')).toBe('allow');
  });

  test('compacte-kennisbasis-rails/AC-17 main session: an option value review or merge adds no refusal (lesson #399)', () => {
    expect(verdict('gh issue view 1 --json title')).toBe('replaced');
    expect(verdict('gh issue list --search review')).toBe('replaced');
    expect(verdict('gh pr edit 1 --body review')).toBe('allow');
  });

  test('compacte-kennisbasis-rails/AC-17 reading check runs stays allowed for the reviewer (lesson #399)', () => {
    expect(verdict('gh api "repos/{owner}/{repo}/commits/abc1234/check-runs"', 'reviewer')).toBe('allow');
  });

  test.each([
    [['pr', '--body', 'x', 'merge', '1'], 'merges'],
    [['pr', '--body', '-R', 'merge', '1'], 'merges'],
    [['pr', '--body', 'x', 'review', '1'], 'gh pr review'],
    [['pr', '--body', '-R', 'review', '1', '--comment'], 'gh pr review'],
  ])(
    'compacte-kennisbasis-rails/AC-17 ghForbidden reads the pr action as cobra does: %j (lesson #399)',
    (args, message) => {
      expect(ghForbidden(args).join(' ')).toContain(message);
    },
  );
});
