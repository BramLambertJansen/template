import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realGates, gatesWith, templateRepositoryOf } from '../rails/template-repo-kit';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';

// Spec leerlus-bewijs AC-11, ADR 0101 point 5: the main session may run `gh issue comment|edit|close` on the template
// repo without a question from the role gate, in three exact forms with `--repo`/`-R` exactly once equal to
// `template.repository`. Every other form is ask; a label option with edit is deny for every role; a subagent stays
// deny. The role gate itself gives no allow. Shape as test/hooks/role-gate-lesson.test.ts (the main session changes that
// file, not the tester).
// CHANGED (issue-leerpunt/AC-1 and AC-2, R-TEST-02): those three forms and the MCP issue tools are now refused for every
// role. Every case stays as proof that no variant of it gets through.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const REPO = String(templateRepositoryOf(realGates()));

function ctx(cfg = config) {
  return {
    root: ROOT,
    cwd: ROOT,
    config: cfg,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  };
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';

function verdict(payload: unknown, cfg = config): Verdict {
  const decision = decide(payload, ctx(cfg));
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

const SUBAGENTS = ['developer', 'tester', 'reviewer', 'architect', 'Explore'];

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): no `gh issue` read or lesson form passes any more; a lesson goes through
// `pnpm issue:lesson`. "Refused" means: the replacement refuses it and the role gate asks nothing.
function expectReplaced(command: string, cfg = config) {
  const decision = decide(bash(command), { ...ctx(), config: cfg });
  expect(decision.deny.filter((reason) => reason.includes('is replaced (ADR 0120)'))).toHaveLength(1);
  expect(decision.ask).toStrictEqual([]);
}

test('leerlus-bewijs/AC-11: gates.json has a template.repository (<owner>/<repo>)', () => {
  expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
});

describe('main session: the former lesson forms → refused', () => {
  test.each([
    { name: 'comment --repo, --body-file', command: `gh issue comment --repo ${REPO} 5 --body-file f.md` },
    { name: 'comment number before --repo, -F', command: `gh issue comment 5 --repo ${REPO} -F f.md` },
    { name: 'comment -R', command: `gh issue comment -R ${REPO} 5 -F f.md` },
    { name: 'comment --repo=<repo> and --body-file=', command: `gh issue comment --repo=${REPO} 5 --body-file=f.md` },
    { name: 'comment repo in capitals', command: `gh issue comment --repo ${REPO.toUpperCase()} 5 -F f.md` },
    { name: 'comment clustered -Ff.md', command: `gh issue comment --repo ${REPO} 5 -Ff.md` },
    { name: 'comment -R<repo> clustered', command: `gh issue comment -R${REPO} 5 -F f.md` },
    { name: 'comment options before issue (--repo)', command: `gh --repo ${REPO} issue comment 5 -F f.md` },
    { name: 'comment options before issue (-R)', command: `gh -R ${REPO} issue comment 5 -F f.md` },
    { name: 'comment options between issue and action', command: `gh issue -R ${REPO} comment 5 -F f.md` },
    { name: 'edit only --title', command: `gh issue edit --repo ${REPO} 5 --title "New title"` },
    { name: 'edit only --body-file', command: `gh issue edit --repo ${REPO} 5 --body-file f.md` },
    { name: 'edit -t and -F', command: `gh issue edit --repo ${REPO} 5 -t Title -F f.md` },
    { name: 'edit clustered -tTitle', command: `gh issue edit --repo ${REPO} 5 -tTitle` },
    { name: 'edit --title=… --body-file=…', command: `gh issue edit -R ${REPO} 5 --title=Title --body-file=f.md` },
    { name: 'edit repo in capitals', command: `gh issue edit --repo ${REPO.toUpperCase()} 5 -F f.md` },
    { name: 'edit options before issue', command: `gh -R ${REPO} issue edit 5 -F f.md` },
    { name: 'close --duplicate-of', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
    { name: 'close number before --repo', command: `gh issue close 5 --repo ${REPO} --duplicate-of 3` },
    { name: 'close --duplicate-of=3', command: `gh issue close -R ${REPO} 5 --duplicate-of=3` },
    { name: 'close repo in capitals', command: `gh issue close --repo ${REPO.toUpperCase()} 5 --duplicate-of 3` },
    { name: 'close options before issue', command: `gh --repo ${REPO} issue close 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-11: $name', ({ command }) => {
    expect(onlyReplacedIssue(decide(bash(command), ctx()).deny)).toBe(true);
    expect(decide(bash(command), ctx()).ask).toStrictEqual([]);
  });
});

describe('main session: every other form → refused too', () => {
  const C = `gh issue comment --repo ${REPO} 5`;
  const E = `gh issue edit --repo ${REPO} 5`;
  const X = `gh issue close --repo ${REPO} 5`;
  test.each([
    { name: 'comment: other repo', command: 'gh issue comment --repo someone/else 5 -F f.md' },
    { name: 'comment: no repo', command: 'gh issue comment 5 -F f.md' },
    { name: 'comment: repo as URL', command: `gh issue comment --repo https://github.com/${REPO} 5 -F f.md` },
    { name: 'comment: repo twice', command: `gh issue comment --repo ${REPO} -R ${REPO} 5 -F f.md` },
    { name: 'edit: other repo', command: 'gh issue edit --repo someone/else 5 -F f.md' },
    { name: 'edit: no repo', command: 'gh issue edit 5 -F f.md' },
    { name: 'close: other repo', command: 'gh issue close --repo someone/else 5 --duplicate-of 3' },
    { name: 'close: no repo', command: 'gh issue close 5 --duplicate-of 3' },
    { name: 'GH_REPO= in the command', command: `GH_REPO=someone/else ${C} -F f.md` },
    { name: 'GH_HOST= in the command', command: `GH_HOST=example.com ${C} -F f.md` },
    { name: 'export GH_REPO', command: `export GH_REPO=someone/else && ${C} -F f.md` },
    { name: 'comment: --body', command: `${C} --body "text"` },
    { name: 'comment: -b', command: `${C} -b text` },
    { name: 'comment: --body next to --body-file', command: `${C} -F f.md --body text` },
    { name: 'comment: --editor', command: `${C} --editor` },
    { name: 'comment: -e', command: `${C} -e` },
    { name: 'comment: --web', command: `${C} --web` },
    { name: 'comment: -w', command: `${C} -w` },
    { name: 'comment: --edit-last', command: `${C} --edit-last -F f.md` },
    { name: 'comment: --delete-last', command: `${C} --delete-last` },
    { name: 'comment: --create-if-none', command: `${C} --edit-last --create-if-none -F f.md` },
    { name: 'comment: without a text source', command: C },
    { name: 'comment: --body-file - (stdin)', command: `${C} --body-file -` },
    { name: 'comment: -F - (stdin)', command: `${C} -F -` },
    { name: 'edit: --body', command: `${E} --body text` },
    { name: 'edit: -b', command: `${E} -b text` },
    { name: 'edit: --editor', command: `${E} -e` },
    { name: 'edit: --web', command: `${E} --web` },
    { name: 'edit: --body-file - (stdin)', command: `${E} --body-file -` },
    { name: 'edit: without --title or --body-file', command: E },
    { name: 'edit: unknown option', command: `${E} -F f.md --milestone v1` },
    { name: 'close: zonder --duplicate-of', command: X },
    { name: 'close: --reason', command: `${X} --reason "not planned"` },
    // CHANGED (leerlus-bewijs/AC-16, ADR 0109): the row `close: -r` (`-r completed`) was ask; `--reason completed` in
    // all spellings is now a valid form (see "sluiten als opgelost" below). Another value with -r stays ask.
    { name: 'close: -r with another value', command: `${X} -r wontfix` },
    { name: 'close: --comment', command: `${X} --comment x --duplicate-of 3` },
    { name: 'close: -c', command: `${X} -c x --duplicate-of 3` },
    {
      name: 'close: --duplicate-of with URL',
      command: `${X} --duplicate-of https://github.com/iemand/anders/issues/3`,
    },
    { name: 'close: --duplicate-of with a non-number', command: `${X} --duplicate-of abc` },
    { name: 'close: --duplicate-of with #number', command: `${X} --duplicate-of '#3'` },
    { name: 'close: --duplicate-of without a value', command: `${X} --duplicate-of` },
    {
      name: 'number as URL (comment)',
      command: `gh issue comment --repo ${REPO} https://github.com/iemand/anders/issues/5 -F f.md`,
    },
    {
      name: 'number as URL (edit)',
      command: `gh issue edit --repo ${REPO} https://github.com/iemand/anders/issues/5 -F f.md`,
    },
    {
      name: 'number as URL (close)',
      command: `gh issue close --repo ${REPO} https://github.com/iemand/anders/issues/5 --duplicate-of 3`,
    },
    { name: '-- (end of the options)', command: `${C} -F f.md -- 6` },
    { name: 'no number (comment)', command: `gh issue comment --repo ${REPO} -F f.md` },
    { name: 'no number (edit)', command: `gh issue edit --repo ${REPO} -F f.md` },
    { name: 'no number (close)', command: `gh issue close --repo ${REPO} --duplicate-of 3` },
    { name: 'two numbers (comment)', command: `${C} 6 -F f.md` },
    { name: 'two numbers (close)', command: `${X} 6 --duplicate-of 3` },
    { name: 'unknown option (comment)', command: `${C} -F f.md --foo` },
    { name: 'unknown short option (close)', command: `${X} --duplicate-of 3 -z` },
  ])('leerlus-bewijs/AC-11: $name', ({ command }) => {
    expectReplaced(command);
  });

  // The spec lists command substitution under "ask"; the role gate already refuses a variable command word next to a gh
  // subcommand with deny (owner choice 2026-10-27, test/hooks/role-gate-lesson.test.ts). Both are "no free passage": the
  // test only requires that the valid form with substitution never becomes no-ask-no-deny.
  test.each([
    { name: '$( ) in the value', command: `${C} --body-file "$(mktemp)"` },
    { name: 'backticks in the value', command: `${C} --body-file \`mktemp\`` },
  ])('leerlus-bewijs/AC-11: command substitution, $name → ask or deny, never allow', ({ command }) => {
    expect(['ask', 'deny']).toContain(verdict(bash(command)));
  });

  test('leerlus-bewijs/AC-11: if template.repository is missing, the refusal stays', () => {
    const withoutRepo = loadConfig(gatesWith({ template: undefined }));
    for (const command of [
      `gh issue comment --repo ${REPO} 5 -F f.md`,
      `gh issue edit --repo ${REPO} 5 -F f.md`,
      `gh issue close --repo ${REPO} 5 --duplicate-of 3`,
    ])
      expectReplaced(command, withoutRepo);
  });

  test('leerlus-bewijs/AC-11: another template.repository does not reopen a form', () => {
    const fork = loadConfig(gatesWith({ template: { repository: 'someone/fork' } }));
    expectReplaced('gh issue comment --repo someone/fork 5 -F f.md', fork);
    expectReplaced(`gh issue comment --repo ${REPO} 5 -F f.md`, fork);
  });
});

describe('main session: other write actions on an issue → ask', () => {
  test.each(['reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'develop'])(
    'leerlus-bewijs/AC-11: gh issue %s → ask, also with the right repo and a number',
    (action) => {
      expect(verdict(bash(`gh issue ${action} --repo ${REPO} 5`))).toBe('ask');
      expect(verdict(bash(`gh issue ${action} 5`))).toBe('ask');
    },
  );
});

describe('label option with edit → deny for every role', () => {
  const LABELS = [
    `gh issue edit --repo ${REPO} 5 --add-label leerpunt`,
    `gh issue edit --repo ${REPO} 5 --remove-label leerpunt`,
    `gh issue edit --repo ${REPO} 5 --remove-label lesson-incomplete -F f.md`,
    `gh issue edit --repo ${REPO} 5 --title Title --add-label x`,
    `gh issue edit --repo ${REPO} 5 --add-label=x -F f.md`,
  ];

  test.each(LABELS)('leerlus-bewijs/AC-11: main session, %s', (command) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  test.each(SUBAGENTS)('leerlus-bewijs/AC-11: %s, label option with edit', (agent) => {
    expect(LABELS.map((command) => verdict(bash(command, agent)))).toStrictEqual(LABELS.map(() => 'deny'));
  });
});

describe('subagent: writing gh issue stays deny', () => {
  const VALID = [
    `gh issue comment --repo ${REPO} 5 -F f.md`,
    `gh issue comment -R ${REPO} 5 --body-file f.md`,
    `gh issue edit --repo ${REPO} 5 --title Title`,
    `gh issue edit --repo ${REPO} 5 -F f.md`,
    `gh issue close --repo ${REPO} 5 --duplicate-of 3`,
    `gh -R ${REPO} issue close 5 --duplicate-of 3`,
  ];

  test.each(SUBAGENTS)('leerlus-bewijs/AC-11: %s → deny on the three valid forms', (agent) => {
    expect(VALID.map((command) => verdict(bash(command, agent)))).toStrictEqual(VALID.map(() => 'deny'));
  });
});

// Spec leerlus-bewijs AC-16, ADR 0109 point 3: close as resolved. The same requirements as AC-11, with
// `--reason completed` instead of `--duplicate-of`; `-r` counts as `--reason` (GH_KORT).
describe('leerlus-bewijs/AC-16 close as resolved: the former forms → refused', () => {
  test.each([
    { name: '--reason completed', command: `gh issue close --repo ${REPO} 5 --reason completed` },
    { name: '--reason=completed', command: `gh issue close --repo ${REPO} 5 --reason=completed` },
    { name: '-r completed', command: `gh issue close --repo ${REPO} 5 -r completed` },
    { name: '-rcompleted', command: `gh issue close --repo ${REPO} 5 -rcompleted` },
    { name: '-r=completed', command: `gh issue close --repo ${REPO} 5 -r=completed` },
    { name: 'number before --repo', command: `gh issue close 5 --repo ${REPO} --reason completed` },
    { name: '-R', command: `gh issue close -R ${REPO} 5 --reason completed` },
    { name: '--repo=<repo>', command: `gh issue close --repo=${REPO} 5 --reason completed` },
    { name: 'repo in capitals', command: `gh issue close --repo ${REPO.toUpperCase()} 5 --reason completed` },
    { name: 'options before issue', command: `gh --repo ${REPO} issue close 5 --reason completed` },
    { name: 'options between issue and action', command: `gh issue -R ${REPO} close 5 --reason completed` },
  ])('leerlus-bewijs/AC-16: $name', ({ command }) => {
    expect(onlyReplacedIssue(decide(bash(command), ctx()).deny)).toBe(true);
    expect(decide(bash(command), ctx()).ask).toStrictEqual([]);
  });
});

describe('leerlus-bewijs/AC-16 close as resolved: every deviation → refused too', () => {
  const X = `gh issue close --repo ${REPO} 5`;
  test.each([
    { name: '--reason "not planned"', command: `${X} --reason "not planned"` },
    { name: '--reason not_planned', command: `${X} --reason not_planned` },
    { name: '--reason Completed (capital)', command: `${X} --reason Completed` },
    { name: '--reason empty', command: `${X} --reason ""` },
    { name: '--reason without a value', command: `${X} --reason` },
    { name: '-r not_planned', command: `${X} -r not_planned` },
    { name: '--reason twice', command: `${X} --reason completed --reason completed` },
    { name: '--reason and -r', command: `${X} --reason completed -r completed` },
    { name: '--reason together with --duplicate-of', command: `${X} --reason completed --duplicate-of 3` },
    { name: '--comment next to --reason completed', command: `${X} --reason completed --comment done` },
    { name: '-c next to --reason completed', command: `${X} --reason completed -c done` },
    {
      name: 'URL as number',
      command: `gh issue close --repo ${REPO} https://github.com/iemand/anders/issues/5 --reason completed`,
    },
    { name: 'second number', command: `${X} 6 --reason completed` },
    { name: 'no number', command: `gh issue close --repo ${REPO} --reason completed` },
    { name: 'other repo', command: 'gh issue close --repo someone/else 5 --reason completed' },
    { name: 'no repo', command: 'gh issue close 5 --reason completed' },
    { name: 'repo twice', command: `${X} -R ${REPO} --reason completed` },
    { name: 'GH_REPO= in the command', command: `GH_REPO=someone/else ${X} --reason completed` },
    { name: 'GH_HOST= in the command', command: `GH_HOST=example.com ${X} --reason completed` },
    { name: 'another option added', command: `${X} --reason completed --foo` },
    { name: 'unknown short option', command: `${X} --reason completed -z` },
    { name: '-- (end of the options)', command: `${X} --reason completed -- 6` },
    { name: 'without --reason and without --duplicate-of', command: X },
  ])('leerlus-bewijs/AC-16: $name', ({ command }) => {
    expectReplaced(command);
  });

  test('leerlus-bewijs/AC-16: reopen stays ask', () => {
    expect(verdict(bash(`gh issue reopen --repo ${REPO} 5`))).toBe('ask');
  });

  test.each([
    { name: '$( ) in the value', command: `${X} --reason "$(echo completed)"` },
    { name: 'backticks in the value', command: `${X} --reason \`echo completed\`` },
  ])('leerlus-bewijs/AC-16: command substitution, $name → ask or deny, never allow', ({ command }) => {
    expect(['ask', 'deny']).toContain(verdict(bash(command)));
  });

  test('leerlus-bewijs/AC-16: without or with another template.repository the refusal stays', () => {
    const withoutRepo = loadConfig(gatesWith({ template: undefined }));
    const fork = loadConfig(gatesWith({ template: { repository: 'someone/fork' } }));
    expectReplaced(`gh issue close --repo ${REPO} 5 --reason completed`, withoutRepo);
    expectReplaced('gh issue close --repo someone/fork 5 --reason completed', fork);
    expectReplaced(`gh issue close --repo ${REPO} 5 --reason completed`, fork);
  });

  test.each(SUBAGENTS)('leerlus-bewijs/AC-16: %s → deny on every form of close as resolved', (agent) => {
    const forms = [
      `gh issue close --repo ${REPO} 5 --reason completed`,
      `gh issue close -R ${REPO} 5 -r completed`,
      `gh -R ${REPO} issue close 5 --reason=completed`,
    ];
    expect(forms.map((command) => verdict(bash(command, agent)))).toStrictEqual(forms.map(() => 'deny'));
  });
});

// Spec leerlus-bewijs AC-17, ADR 0109 point 3: the MCP issue tool in the cloud. CHANGED (issue-leerpunt/AC-2,
// R-TEST-02): it was ask for the main session; the tool is replaced, so it is refused for every role.
describe('leerlus-bewijs/AC-17 cloud: the MCP issue tool is refused for every role', () => {
  const mcp = (tool: string, input: unknown, agent?: string) => ({
    tool_name: tool,
    tool_input: input,
    ...(agent === undefined ? {} : { agent_type: agent }),
  });
  const WRITE: [string, unknown][] = [
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'completed' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'duplicate' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'not_planned' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'open' }],
    ['mcp__github__add_issue_comment', { issue_number: 5, body: 'resolved: #834' }],
  ];

  test.each(WRITE)('leerlus-bewijs/AC-17: main session, %s → refused', (tool, input) => {
    expect(verdict(mcp(tool, input))).toBe('deny');
    expect(decide(mcp(tool, input), ctx()).deny.join('\n')).toContain('pnpm issue:lesson');
  });

  test.each(SUBAGENTS)('leerlus-bewijs/AC-17: %s → deny on the MCP issue tool', (agent) => {
    expect(WRITE.map(([tool, input]) => verdict(mcp(tool, input, agent)))).toStrictEqual(WRITE.map(() => 'deny'));
  });

  test('leerlus-bewijs/AC-17: mcpReadOnly does not contain the MCP write tools for issues', () => {
    expect(config.mcpReadOnly).not.toContain('mcp__github__issue_write');
    expect(config.mcpReadOnly).not.toContain('mcp__github__add_issue_comment');
  });
});
