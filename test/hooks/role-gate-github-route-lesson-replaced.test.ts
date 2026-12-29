// Spec issue-leerpunt AC-2 (ADR 0120 point 8), build PR c: the role gate on the `gh issue` forms and the GitHub MCP issue
// tools. Black box: `decide` with a stub context, because only the form counts.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const TEMPLATE = config.template?.repository ?? '';

interface Stub {
  agent?: string;
  cloud?: boolean;
  input?: Record<string, unknown>;
}

function run(tool: string, { agent = '', cloud = false, input = {} }: Stub) {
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
      networkForms: [],
      cloud,
    },
  );
}
const bash = (command: string, stub: Stub = {}) => run('Bash', { ...stub, input: { command } });

// The lesson reads of Reuse and UX; the repository may be written as the placeholder of the spec or filled in.
// CHANGED (english-conversion-names, rule 5 point 7): the search that the role gate prints names both labels.
const searchRead = (repo: string, term: string) =>
  `gh api "search/issues?q=repo:${repo}+is:issue+is:open+label:lesson,leerpunt+${term}" --jq '[.items[] | {number, title, user: .user.login}]'`;
const viewRead = (repo: string, n: string) =>
  `gh api "repos/${repo}/issues/${n}" --jq '{state, title, user: .user.login, labels: [.labels[].name], pr: (.pull_request != null)}'`;
const eitherRepo = (read: (repo: string) => string) => [read('<template.repository>'), read(TEMPLATE)];

const SEARCH = eitherRepo((repo) => searchRead(repo, '<term>'));
const VIEW = eitherRepo((repo) => viewRead(repo, '<n>'));
const CREATE = ['pnpm issue:leerpunt create <title-file> <body-file>'];
const COMMENT = ['pnpm issue:leerpunt comment <nr> <body-file>'];
const UPDATE = ['pnpm issue:leerpunt update <nr> <title-file> <body-file>'];
const DUPLICATE = ['pnpm issue:leerpunt close-duplicate <nr> <nr>'];
const RESOLVED = ['pnpm issue:leerpunt close-resolved <nr> <reference>'];

/** `needs`: each group must be named by one reason, in any of its spellings. */
interface Form {
  command: string;
  needs: readonly (readonly string[])[];
}
const forms = (needs: Form['needs'], ...commands: string[]): Form[] => commands.map((command) => ({ command, needs }));

const REPLACED: Form[] = [
  ...forms([SEARCH], 'gh issue list', 'gh issue ls', 'gh issue list --search gate', 'gh issue list --state all'),
  ...forms([VIEW], 'gh issue view 5', 'gh issue view 5 --comments', 'gh issue status'),
  ...forms(
    [CREATE],
    'gh issue create --title t --body b',
    'gh issue new',
    `gh issue create --repo ${TEMPLATE} --label leerpunt --title t --body-file b.md`,
  ),
  ...forms([COMMENT], 'gh issue comment 5 --body text', `gh issue comment --repo ${TEMPLATE} 5 --body-file b.md`),
  ...forms([UPDATE], 'gh issue edit 5 --title t', `gh issue edit --repo ${TEMPLATE} 5 --body-file b.md`),
  ...forms([DUPLICATE, RESOLVED], 'gh issue close 5'),
  ...forms([DUPLICATE], `gh issue close --repo ${TEMPLATE} 5 --duplicate-of 3`),
  ...forms([RESOLVED], `gh issue close --repo ${TEMPLATE} 5 --reason completed`),
];

// The same forms wherever gh finds the command.
const PLACED: Form[] = [
  ...forms([VIEW], 'gh -R o/r issue view 1', 'gh issue -R o/r view 1', 'gh issue view 1 | tail -1'),
  ...forms([SEARCH], '/usr/bin/gh issue list', 'git status && gh issue list', 'env X=1 gh issue list'),
  ...forms([SEARCH], 'echo "$(gh issue list)"'),
  ...forms([DUPLICATE, RESOLVED], 'gh --repo=o/r issue close 1'),
  ...forms([CREATE], 'gh -R o/r issue create --title t'),
  ...forms([COMMENT], '/usr/bin/gh issue comment 1 --body x', 'git log -1; gh issue comment 1 --body x'),
];

const ROLES = [
  { role: 'main session', agent: '' },
  { role: 'developer', agent: 'developer' },
  { role: 'reviewer', agent: 'reviewer' },
];
const OTHER_ROLES = ['tester', 'architect', 'unknown'];

/** Refused, and one reason names every replacement and ends with the card line. */
function outcome(decision: ReturnType<typeof run>, needs: Form['needs']) {
  const named = decision.deny.some(
    (reason) => needs.every((group) => group.some((text) => reason.includes(text))) && reason.endsWith(CARD),
  );
  return { allow: decision.allow === true, named };
}
const REFUSED = { allow: false, named: true };

const matrix = (list: Form[]) =>
  list.flatMap((form) => ROLES.flatMap((role) => [false, true].map((cloud) => ({ ...form, ...role, cloud }))));

describe('replaced gh issue forms', () => {
  test.each(matrix([...REPLACED, ...PLACED]))(
    'issue-leerpunt/AC-2: $role, cloud $cloud, is refused with the replacement ($command)',
    ({ command, needs, agent, cloud }) => {
      const decision = bash(command, { agent, cloud });
      expect(outcome(decision, needs), decision.deny.join('\n')).toStrictEqual(REFUSED);
    },
  );

  test.each(OTHER_ROLES.flatMap((agent) => REPLACED.map((form) => ({ ...form, agent }))))(
    'issue-leerpunt/AC-2: $agent is refused with the replacement ($command)',
    ({ command, needs, agent }) => {
      const decision = bash(command, { agent });
      expect(outcome(decision, needs), decision.deny.join('\n')).toStrictEqual(REFUSED);
    },
  );
});

// The script has no read form, so a reading MCP tool may name either the lesson read or a script form.
const ANY_FORM = [...CREATE, ...COMMENT, ...UPDATE, ...DUPLICATE, ...RESOLVED];
const MCP = [
  { tool: 'issue_read', input: { method: 'get', issue_number: 5 }, needs: [[...VIEW, ...ANY_FORM]] },
  { tool: 'list_issues', input: {}, needs: [[...SEARCH, ...ANY_FORM]] },
  { tool: 'search_issues', input: { query: 'gate' }, needs: [[...SEARCH, ...ANY_FORM]] },
  { tool: 'issue_write', input: { method: 'create', title: 't' }, needs: [CREATE] },
  { tool: 'issue_write', input: { method: 'update', issue_number: 5, title: 't' }, needs: [UPDATE] },
  { tool: 'add_issue_comment', input: { issue_number: 5, body: 'b' }, needs: [COMMENT] },
  { tool: 'sub_issue_write', input: { method: 'add' }, needs: [ANY_FORM] },
];
const SERVERS = ['github', 'plugin_engineering_github'];
const MCP_CASES = SERVERS.flatMap((server) =>
  MCP.map((row) => ({ ...row, tool: `mcp__${server}__${row.tool}`, what: JSON.stringify(row.input) })),
);

describe('GitHub MCP issue tools', () => {
  test.each(MCP_CASES.flatMap((row) => ROLES.flatMap((role) => [false, true].map((c) => ({ ...row, ...role, c })))))(
    'issue-leerpunt/AC-2: $role, cloud $c, is refused with the replacement ($tool $what)',
    ({ tool, input, needs, agent, c }) => {
      const decision = run(tool, { agent, cloud: c, input });
      expect(outcome(decision, needs), decision.deny.join('\n')).toStrictEqual(REFUSED);
    },
  );

  test.each(OTHER_ROLES.flatMap((agent) => MCP_CASES.map((row) => ({ ...row, agent }))))(
    'issue-leerpunt/AC-2: $agent is refused with the replacement ($tool $what)',
    ({ tool, input, needs, agent }) => {
      const decision = run(tool, { agent, input });
      expect(outcome(decision, needs), decision.deny.join('\n')).toStrictEqual(REFUSED);
    },
  );
});

describe('what keeps passing', () => {
  const READS = [searchRead(TEMPLATE, 'gate'), viewRead(TEMPLATE, '5')];

  test.each(READS.flatMap((command) => [false, true].map((cloud) => ({ command, cloud }))))(
    'issue-leerpunt/AC-2: main session, cloud $cloud, reads a lesson ($command)',
    ({ command, cloud }) => {
      const { allow, deny, ask } = bash(command, { cloud });
      expect({ allow: allow === true, deny, ask }).toStrictEqual({ allow: true, deny: [], ask: [] });
    },
  );

  test.each(READS)('issue-leerpunt/AC-2: a developer is not refused a lesson read (%s)', (command) => {
    expect(bash(command, { agent: 'developer' }).deny).toStrictEqual([]);
  });

  test.each(["grep -rn 'gh issue view' docs", "git grep -n -F -e 'gh issue list' -- docs", 'echo "no gh issue close"'])(
    'issue-leerpunt/AC-2: text that only mentions a form is not refused (%s)',
    (command) => {
      expect(bash(command).deny).toStrictEqual([]);
    },
  );
});

/** The gates of an app: no `onderhoud`, so `{owner}/{repo}` is another repository than `template.repository`. */
function appConfig(template: string) {
  const gates = readFileSync('.claude/gates.json', 'utf8').replace(/^ *"(?:onderhoud|maintenance)": .*\n/m, '');
  return loadConfig(gates.replace(/("template": \{ "repository": )"[^"]*"/, `$1"${template}"`));
}

function reviewer(command: string, gates = config, cloud = false) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' },
    {
      root: '/repo',
      cwd: '/repo',
      config: gates,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      networkForms: [],
      cloud,
    },
  );
  return { deny: decision.deny, ask: decision.ask };
}

const APP = appConfig(TEMPLATE);
const PLACES = [
  { where: 'the template', gates: config },
  { where: 'an app', gates: APP },
];
const lessonReads = (repo: string) => [
  searchRead(repo, 'gate'),
  viewRead(repo, '5'),
  `gh api 'repos/${repo}/issues/1234'`,
];
const passes = { deny: [], ask: [] };

describe('the reviewer reads lessons on the literal template.repository', () => {
  test.each(PLACES.flatMap((place) => lessonReads(TEMPLATE).map((command) => ({ ...place, command }))))(
    'issue-leerpunt/AC-2: reviewer in $where may run $command',
    ({ command, gates }) => {
      expect([reviewer(command, gates), reviewer(command, gates, true)]).toStrictEqual([passes, passes]);
    },
  );

  test.each(lessonReads('acme/fork'))(
    'issue-leerpunt/AC-2: reviewer: the name follows template.repository of the gates (%s)',
    (command) => {
      expect(reviewer(command, appConfig('acme/fork'))).toStrictEqual(passes);
    },
  );

  const view = (path: string) => `gh api "repos/${TEMPLATE}${path}"`;
  const search = (query: string) => `gh api "search/issues?q=${query}"`;
  const SHA = '0123456789abcdef0123456789abcdef01234567';
  const REFUSED_READS = [
    // Every other path under the literal name.
    view(''),
    view('/pulls'),
    view('/pulls/5'),
    view('/pulls/5/comments'),
    view('/contents/README.md'),
    view('/issues'),
    view('/issues/5/comments'),
    view('/issues/5/events'),
    view('/actions/runs'),
    view('/actions/jobs/5/logs'),
    view(`/commits/${SHA}`),
    view('/issues/5/../../pulls/5'),
    // Another repository, a second one, or an operator that lifts the restriction.
    'gh api "repos/other/repo/issues/5"',
    search('repo:other/repo+is:issue'),
    search(`repo:${TEMPLATE}+repo:other/repo`),
    search(`repo:${TEMPLATE}+gate+OR+is:private`),
    search(`repo:${TEMPLATE}+gate&q=is:private`),
    // Without quotes.
    `gh api repos/${TEMPLATE}/issues/5`,
    `gh api search/issues?q=repo:${TEMPLATE}+gate`,
  ];
  test.each(PLACES.flatMap((place) => REFUSED_READS.map((command) => ({ ...place, command }))))(
    'issue-leerpunt/AC-2: reviewer in $where is still refused $command',
    ({ command, gates }) => {
      expect(reviewer(command, gates).deny.length > 0 ? 'refused' : 'passed').toBe('refused');
    },
  );
});
