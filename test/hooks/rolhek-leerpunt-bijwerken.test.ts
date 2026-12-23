import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { echteGates, gatesMet, templateRepositoryVan } from '../rails/template-repo-kit';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';

// Spec leerlus-bewijs AC-11, ADR 0101 point 5: the main session may run `gh issue comment|edit|close` on the template
// repo without a question from the role gate, in three exact forms with `--repo`/`-R` exactly once equal to
// `template.repository`. Every other form is ask; a label option with edit is deny for every role; a subagent stays
// deny. The role gate itself gives no allow. Shape as test/hooks/rolhek-leerpunt.test.ts (the main session changes that
// file, not the tester).
// CHANGED (issue-leerpunt/AC-1 and AC-2, R-TEST-02): those three forms and the MCP issue tools are now refused for every
// role. Every case stays as proof that no variant of it gets through.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const REPO = String(templateRepositoryVan(echteGates()));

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

const SUBAGENTS = ['developer', 'tester', 'reviewer', 'architect', 'docs', 'Explore'];

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): no `gh issue` read or lesson form passes any more; a lesson goes through
// `pnpm issue:leerpunt`. "Refused" means: the replacement refuses it and the role gate asks nothing.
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
    { naam: 'comment --repo, --body-file', command: `gh issue comment --repo ${REPO} 5 --body-file f.md` },
    { naam: 'comment number before --repo, -F', command: `gh issue comment 5 --repo ${REPO} -F f.md` },
    { naam: 'comment -R', command: `gh issue comment -R ${REPO} 5 -F f.md` },
    { naam: 'comment --repo=<repo> and --body-file=', command: `gh issue comment --repo=${REPO} 5 --body-file=f.md` },
    { naam: 'comment repo in capitals', command: `gh issue comment --repo ${REPO.toUpperCase()} 5 -F f.md` },
    { naam: 'comment clustered -Ff.md', command: `gh issue comment --repo ${REPO} 5 -Ff.md` },
    { naam: 'comment -R<repo> clustered', command: `gh issue comment -R${REPO} 5 -F f.md` },
    { naam: 'comment options before issue (--repo)', command: `gh --repo ${REPO} issue comment 5 -F f.md` },
    { naam: 'comment options before issue (-R)', command: `gh -R ${REPO} issue comment 5 -F f.md` },
    { naam: 'comment options between issue and action', command: `gh issue -R ${REPO} comment 5 -F f.md` },
    { naam: 'edit only --title', command: `gh issue edit --repo ${REPO} 5 --title "New title"` },
    { naam: 'edit only --body-file', command: `gh issue edit --repo ${REPO} 5 --body-file f.md` },
    { naam: 'edit -t and -F', command: `gh issue edit --repo ${REPO} 5 -t Title -F f.md` },
    { naam: 'edit clustered -tTitle', command: `gh issue edit --repo ${REPO} 5 -tTitle` },
    { naam: 'edit --title=… --body-file=…', command: `gh issue edit -R ${REPO} 5 --title=Title --body-file=f.md` },
    { naam: 'edit repo in capitals', command: `gh issue edit --repo ${REPO.toUpperCase()} 5 -F f.md` },
    { naam: 'edit options before issue', command: `gh -R ${REPO} issue edit 5 -F f.md` },
    { naam: 'close --duplicate-of', command: `gh issue close --repo ${REPO} 5 --duplicate-of 3` },
    { naam: 'close number before --repo', command: `gh issue close 5 --repo ${REPO} --duplicate-of 3` },
    { naam: 'close --duplicate-of=3', command: `gh issue close -R ${REPO} 5 --duplicate-of=3` },
    { naam: 'close repo in capitals', command: `gh issue close --repo ${REPO.toUpperCase()} 5 --duplicate-of 3` },
    { naam: 'close options before issue', command: `gh --repo ${REPO} issue close 5 --duplicate-of 3` },
  ])('leerlus-bewijs/AC-11: $naam', ({ command }) => {
    expect(onlyReplacedIssue(decide(bash(command), ctx()).deny)).toBe(true);
    expect(decide(bash(command), ctx()).ask).toStrictEqual([]);
  });
});

describe('main session: every other form → refused too', () => {
  const C = `gh issue comment --repo ${REPO} 5`;
  const E = `gh issue edit --repo ${REPO} 5`;
  const X = `gh issue close --repo ${REPO} 5`;
  test.each([
    { naam: 'comment: other repo', command: 'gh issue comment --repo someone/else 5 -F f.md' },
    { naam: 'comment: no repo', command: 'gh issue comment 5 -F f.md' },
    { naam: 'comment: repo as URL', command: `gh issue comment --repo https://github.com/${REPO} 5 -F f.md` },
    { naam: 'comment: repo twice', command: `gh issue comment --repo ${REPO} -R ${REPO} 5 -F f.md` },
    { naam: 'edit: other repo', command: 'gh issue edit --repo someone/else 5 -F f.md' },
    { naam: 'edit: no repo', command: 'gh issue edit 5 -F f.md' },
    { naam: 'close: other repo', command: 'gh issue close --repo someone/else 5 --duplicate-of 3' },
    { naam: 'close: no repo', command: 'gh issue close 5 --duplicate-of 3' },
    { naam: 'GH_REPO= in the command', command: `GH_REPO=someone/else ${C} -F f.md` },
    { naam: 'GH_HOST= in the command', command: `GH_HOST=example.com ${C} -F f.md` },
    { naam: 'export GH_REPO', command: `export GH_REPO=someone/else && ${C} -F f.md` },
    { naam: 'comment: --body', command: `${C} --body "text"` },
    { naam: 'comment: -b', command: `${C} -b text` },
    { naam: 'comment: --body next to --body-file', command: `${C} -F f.md --body text` },
    { naam: 'comment: --editor', command: `${C} --editor` },
    { naam: 'comment: -e', command: `${C} -e` },
    { naam: 'comment: --web', command: `${C} --web` },
    { naam: 'comment: -w', command: `${C} -w` },
    { naam: 'comment: --edit-last', command: `${C} --edit-last -F f.md` },
    { naam: 'comment: --delete-last', command: `${C} --delete-last` },
    { naam: 'comment: --create-if-none', command: `${C} --edit-last --create-if-none -F f.md` },
    { naam: 'comment: without a text source', command: C },
    { naam: 'comment: --body-file - (stdin)', command: `${C} --body-file -` },
    { naam: 'comment: -F - (stdin)', command: `${C} -F -` },
    { naam: 'edit: --body', command: `${E} --body text` },
    { naam: 'edit: -b', command: `${E} -b text` },
    { naam: 'edit: --editor', command: `${E} -e` },
    { naam: 'edit: --web', command: `${E} --web` },
    { naam: 'edit: --body-file - (stdin)', command: `${E} --body-file -` },
    { naam: 'edit: without --title or --body-file', command: E },
    { naam: 'edit: unknown option', command: `${E} -F f.md --milestone v1` },
    { naam: 'close: zonder --duplicate-of', command: X },
    { naam: 'close: --reason', command: `${X} --reason "not planned"` },
    // CHANGED (leerlus-bewijs/AC-16, ADR 0109): the row `close: -r` (`-r completed`) was ask; `--reason completed` in
    // all spellings is now a valid form (see "sluiten als opgelost" below). Another value with -r stays ask.
    { naam: 'close: -r with another value', command: `${X} -r wontfix` },
    { naam: 'close: --comment', command: `${X} --comment x --duplicate-of 3` },
    { naam: 'close: -c', command: `${X} -c x --duplicate-of 3` },
    {
      naam: 'close: --duplicate-of with URL',
      command: `${X} --duplicate-of https://github.com/iemand/anders/issues/3`,
    },
    { naam: 'close: --duplicate-of with a non-number', command: `${X} --duplicate-of abc` },
    { naam: 'close: --duplicate-of with #number', command: `${X} --duplicate-of '#3'` },
    { naam: 'close: --duplicate-of without a value', command: `${X} --duplicate-of` },
    {
      naam: 'number as URL (comment)',
      command: `gh issue comment --repo ${REPO} https://github.com/iemand/anders/issues/5 -F f.md`,
    },
    {
      naam: 'number as URL (edit)',
      command: `gh issue edit --repo ${REPO} https://github.com/iemand/anders/issues/5 -F f.md`,
    },
    {
      naam: 'number as URL (close)',
      command: `gh issue close --repo ${REPO} https://github.com/iemand/anders/issues/5 --duplicate-of 3`,
    },
    { naam: '-- (end of the options)', command: `${C} -F f.md -- 6` },
    { naam: 'no number (comment)', command: `gh issue comment --repo ${REPO} -F f.md` },
    { naam: 'no number (edit)', command: `gh issue edit --repo ${REPO} -F f.md` },
    { naam: 'no number (close)', command: `gh issue close --repo ${REPO} --duplicate-of 3` },
    { naam: 'two numbers (comment)', command: `${C} 6 -F f.md` },
    { naam: 'two numbers (close)', command: `${X} 6 --duplicate-of 3` },
    { naam: 'unknown option (comment)', command: `${C} -F f.md --foo` },
    { naam: 'unknown short option (close)', command: `${X} --duplicate-of 3 -z` },
  ])('leerlus-bewijs/AC-11: $naam', ({ command }) => {
    expectReplaced(command);
  });

  // The spec lists command substitution under "ask"; the role gate already refuses a variable command word next to a gh
  // subcommand with deny (owner choice 2026-10-27, test/hooks/rolhek-leerpunt.test.ts). Both are "no free passage": the
  // test only requires that the valid form with substitution never becomes no-ask-no-deny.
  test.each([
    { naam: '$( ) in the value', command: `${C} --body-file "$(mktemp)"` },
    { naam: 'backticks in the value', command: `${C} --body-file \`mktemp\`` },
  ])('leerlus-bewijs/AC-11: command substitution, $naam → ask or deny, never allow', ({ command }) => {
    expect(['ask', 'deny']).toContain(verdict(bash(command)));
  });

  test('leerlus-bewijs/AC-11: if template.repository is missing, the refusal stays', () => {
    const zonderRepo = loadConfig(gatesMet({ template: undefined }));
    for (const command of [
      `gh issue comment --repo ${REPO} 5 -F f.md`,
      `gh issue edit --repo ${REPO} 5 -F f.md`,
      `gh issue close --repo ${REPO} 5 --duplicate-of 3`,
    ])
      expectReplaced(command, zonderRepo);
  });

  test('leerlus-bewijs/AC-11: another template.repository does not reopen a form', () => {
    const fork = loadConfig(gatesMet({ template: { repository: 'someone/fork' } }));
    expectReplaced('gh issue comment --repo someone/fork 5 -F f.md', fork);
    expectReplaced(`gh issue comment --repo ${REPO} 5 -F f.md`, fork);
  });
});

describe('main session: other write actions on an issue → ask', () => {
  test.each(['reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'develop'])(
    'leerlus-bewijs/AC-11: gh issue %s → ask, also with the right repo and a number',
    (actie) => {
      expect(verdict(bash(`gh issue ${actie} --repo ${REPO} 5`))).toBe('ask');
      expect(verdict(bash(`gh issue ${actie} 5`))).toBe('ask');
    },
  );
});

describe('label option with edit → deny for every role', () => {
  const LABELS = [
    `gh issue edit --repo ${REPO} 5 --add-label leerpunt`,
    `gh issue edit --repo ${REPO} 5 --remove-label leerpunt`,
    `gh issue edit --repo ${REPO} 5 --remove-label leerpunt-onvolledig -F f.md`,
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
  const GELDIG = [
    `gh issue comment --repo ${REPO} 5 -F f.md`,
    `gh issue comment -R ${REPO} 5 --body-file f.md`,
    `gh issue edit --repo ${REPO} 5 --title Title`,
    `gh issue edit --repo ${REPO} 5 -F f.md`,
    `gh issue close --repo ${REPO} 5 --duplicate-of 3`,
    `gh -R ${REPO} issue close 5 --duplicate-of 3`,
  ];

  test.each(SUBAGENTS)('leerlus-bewijs/AC-11: %s → deny on the three valid forms', (agent) => {
    expect(GELDIG.map((command) => verdict(bash(command, agent)))).toStrictEqual(GELDIG.map(() => 'deny'));
  });
});

// Spec leerlus-bewijs AC-16, ADR 0109 point 3: close as resolved. The same requirements as AC-11, with
// `--reason completed` instead of `--duplicate-of`; `-r` counts as `--reason` (GH_KORT).
describe('leerlus-bewijs/AC-16 close as resolved: the former forms → refused', () => {
  test.each([
    { naam: '--reason completed', command: `gh issue close --repo ${REPO} 5 --reason completed` },
    { naam: '--reason=completed', command: `gh issue close --repo ${REPO} 5 --reason=completed` },
    { naam: '-r completed', command: `gh issue close --repo ${REPO} 5 -r completed` },
    { naam: '-rcompleted', command: `gh issue close --repo ${REPO} 5 -rcompleted` },
    { naam: '-r=completed', command: `gh issue close --repo ${REPO} 5 -r=completed` },
    { naam: 'number before --repo', command: `gh issue close 5 --repo ${REPO} --reason completed` },
    { naam: '-R', command: `gh issue close -R ${REPO} 5 --reason completed` },
    { naam: '--repo=<repo>', command: `gh issue close --repo=${REPO} 5 --reason completed` },
    { naam: 'repo in capitals', command: `gh issue close --repo ${REPO.toUpperCase()} 5 --reason completed` },
    { naam: 'options before issue', command: `gh --repo ${REPO} issue close 5 --reason completed` },
    { naam: 'options between issue and action', command: `gh issue -R ${REPO} close 5 --reason completed` },
  ])('leerlus-bewijs/AC-16: $naam', ({ command }) => {
    expect(onlyReplacedIssue(decide(bash(command), ctx()).deny)).toBe(true);
    expect(decide(bash(command), ctx()).ask).toStrictEqual([]);
  });
});

describe('leerlus-bewijs/AC-16 close as resolved: every deviation → refused too', () => {
  const X = `gh issue close --repo ${REPO} 5`;
  test.each([
    { naam: '--reason "not planned"', command: `${X} --reason "not planned"` },
    { naam: '--reason not_planned', command: `${X} --reason not_planned` },
    { naam: '--reason Completed (capital)', command: `${X} --reason Completed` },
    { naam: '--reason empty', command: `${X} --reason ""` },
    { naam: '--reason without a value', command: `${X} --reason` },
    { naam: '-r not_planned', command: `${X} -r not_planned` },
    { naam: '--reason twice', command: `${X} --reason completed --reason completed` },
    { naam: '--reason and -r', command: `${X} --reason completed -r completed` },
    { naam: '--reason together with --duplicate-of', command: `${X} --reason completed --duplicate-of 3` },
    { naam: '--comment next to --reason completed', command: `${X} --reason completed --comment done` },
    { naam: '-c next to --reason completed', command: `${X} --reason completed -c done` },
    {
      naam: 'URL as number',
      command: `gh issue close --repo ${REPO} https://github.com/iemand/anders/issues/5 --reason completed`,
    },
    { naam: 'second number', command: `${X} 6 --reason completed` },
    { naam: 'no number', command: `gh issue close --repo ${REPO} --reason completed` },
    { naam: 'other repo', command: 'gh issue close --repo someone/else 5 --reason completed' },
    { naam: 'no repo', command: 'gh issue close 5 --reason completed' },
    { naam: 'repo twice', command: `${X} -R ${REPO} --reason completed` },
    { naam: 'GH_REPO= in the command', command: `GH_REPO=someone/else ${X} --reason completed` },
    { naam: 'GH_HOST= in the command', command: `GH_HOST=example.com ${X} --reason completed` },
    { naam: 'another option added', command: `${X} --reason completed --foo` },
    { naam: 'unknown short option', command: `${X} --reason completed -z` },
    { naam: '-- (end of the options)', command: `${X} --reason completed -- 6` },
    { naam: 'without --reason and without --duplicate-of', command: X },
  ])('leerlus-bewijs/AC-16: $naam', ({ command }) => {
    expectReplaced(command);
  });

  test('leerlus-bewijs/AC-16: reopen stays ask', () => {
    expect(verdict(bash(`gh issue reopen --repo ${REPO} 5`))).toBe('ask');
  });

  test.each([
    { naam: '$( ) in the value', command: `${X} --reason "$(echo completed)"` },
    { naam: 'backticks in the value', command: `${X} --reason \`echo completed\`` },
  ])('leerlus-bewijs/AC-16: command substitution, $naam → ask or deny, never allow', ({ command }) => {
    expect(['ask', 'deny']).toContain(verdict(bash(command)));
  });

  test('leerlus-bewijs/AC-16: without or with another template.repository the refusal stays', () => {
    const zonderRepo = loadConfig(gatesMet({ template: undefined }));
    const fork = loadConfig(gatesMet({ template: { repository: 'someone/fork' } }));
    expectReplaced(`gh issue close --repo ${REPO} 5 --reason completed`, zonderRepo);
    expectReplaced('gh issue close --repo someone/fork 5 --reason completed', fork);
    expectReplaced(`gh issue close --repo ${REPO} 5 --reason completed`, fork);
  });

  test.each(SUBAGENTS)('leerlus-bewijs/AC-16: %s → deny on every form of close as resolved', (agent) => {
    const vormen = [
      `gh issue close --repo ${REPO} 5 --reason completed`,
      `gh issue close -R ${REPO} 5 -r completed`,
      `gh -R ${REPO} issue close 5 --reason=completed`,
    ];
    expect(vormen.map((command) => verdict(bash(command, agent)))).toStrictEqual(vormen.map(() => 'deny'));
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
  const SCHRIJF: [string, unknown][] = [
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'completed' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'duplicate' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'closed', state_reason: 'not_planned' }],
    ['mcp__github__issue_write', { method: 'update', issue_number: 5, state: 'open' }],
    ['mcp__github__add_issue_comment', { issue_number: 5, body: 'opgelost: #834' }],
  ];

  test.each(SCHRIJF)('leerlus-bewijs/AC-17: main session, %s → refused', (tool, input) => {
    expect(verdict(mcp(tool, input))).toBe('deny');
    expect(decide(mcp(tool, input), ctx()).deny.join('\n')).toContain('pnpm issue:leerpunt');
  });

  test.each(SUBAGENTS)('leerlus-bewijs/AC-17: %s → deny on the MCP issue tool', (agent) => {
    expect(SCHRIJF.map(([tool, input]) => verdict(mcp(tool, input, agent)))).toStrictEqual(SCHRIJF.map(() => 'deny'));
  });

  test('leerlus-bewijs/AC-17: mcpLezen does not contain the MCP write tools for issues', () => {
    expect(config.mcpLezen).not.toContain('mcp__github__issue_write');
    expect(config.mcpLezen).not.toContain('mcp__github__add_issue_comment');
  });
});
