// Spec github-route AC-16 (ADR 0120 point 8), build PR b: the role gate on the replaced gh forms marked b. Black box:
// `decide` with a stub context, because only the form of the command counts. The MCP part: -mcp.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function run(command: string, agent = '', cloud = false) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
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
      cloud,
    },
  );
}

const VIEW =
  'gh api "repos/{owner}/{repo}/pulls/<nr>" --jq ' +
  "'{state, merged_at, merge_commit_sha, closed_at, draft, ref: .head.ref, sha: .head.sha}'";
const COMMENTS =
  'gh api --paginate "repos/{owner}/{repo}/issues/<nr>/comments" --jq ' + "'.[] | {id, user: .user.login, body}'";
const DIFF = 'git diff origin/main...HEAD';
const VERIFY = 'pnpm pr:verify <nr> --watch';
const CHECK_RUNS =
  'gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq ' +
  "'.check_runs[] | {id, name, status, conclusion}'";
const PR_LOG = 'pnpm pr:log <nr>';
const JOB_LOG = 'gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"';
const LIST =
  'gh api --paginate "repos/{owner}/{repo}/pulls?state=open" --jq ' + "'.[] | {number, title, ref: .head.ref}'";
const CREATE = 'pnpm pr:create <title-file> <body-file>';
const REPO_VIEW = 'gh api "repos/{owner}/{repo}" --jq \'{name, default_branch, private}\'';

interface Form {
  command: string;
  replacement: readonly string[];
}
const forms = (replacement: readonly string[], ...commands: string[]): Form[] =>
  commands.map((command) => ({ command, replacement }));

const REPLACED: Form[] = [
  ...forms([VIEW], 'gh pr view 12', 'gh pr view', 'gh pr view 12 --json state,mergedAt'),
  ...forms([COMMENTS], 'gh pr view 12 --comments', 'gh pr view 12 -c', 'gh pr view --comments 12'),
  ...forms([DIFF], 'gh pr diff 12', 'gh pr diff'),
  ...forms(
    [VERIFY, CHECK_RUNS],
    'gh pr checks 12',
    'gh pr checks 12 --watch',
    'gh run view 123',
    'gh run list --branch feat/x',
    'gh run ls',
    'gh run watch 123',
  ),
  ...forms([PR_LOG, JOB_LOG], 'gh run view 123 --log-failed', 'gh run view 123 --log', 'gh run view --job 4 --log'),
  ...forms([LIST], 'gh pr list', 'gh pr ls', 'gh pr status', 'gh pr list --state all'),
  ...forms([CREATE], 'gh pr create --title t --body b', 'gh pr new', 'gh pr create --fill'),
  ...forms([REPO_VIEW], 'gh repo view', 'gh repo view acme/widget --json name'),
];

// The same forms wherever gh finds the command.
const PLACED: Form[] = [
  ...forms([VIEW], 'gh -R o/r pr view 1', 'gh pr -R o/r view 1', 'gh --repo=o/r pr view 1', 'gh pr view 1 | tail -1'),
  ...forms([COMMENTS], 'gh pr -R o/r view 1 --comments'),
  ...forms([LIST], '/usr/bin/gh pr list', 'git status && gh pr list'),
  ...forms([DIFF], 'env X=1 gh pr diff 1'),
  ...forms([VERIFY, CHECK_RUNS], 'gh --repo o/r run list', 'git log -1; gh pr checks 1'),
  ...forms([REPO_VIEW], 'echo "$(gh repo view)"'),
  ...forms([CREATE], 'gh -R o/r pr create --fill'),
];

const ROLES = [
  { role: 'main session', agent: '' },
  { role: 'developer', agent: 'developer' },
  { role: 'reviewer', agent: 'reviewer' },
];
const OTHER_ROLES = ['tester', 'architect', 'docs', 'unknown'];

/** Refused, and at least one reason holds every literal replacement command and ends with the card line. */
function refusedWithRow({ command, replacement }: Form, agent: string, cloud: boolean) {
  const decision = run(command, agent, cloud);
  const named = decision.deny.some(
    (reason) => replacement.every((literal) => reason.includes(literal)) && reason.endsWith(CARD),
  );
  return { outcome: { allow: decision.allow === true, named }, reasons: decision.deny.join('\n') };
}
const REFUSED = { allow: false, named: true };

const matrix = (list: Form[]) =>
  list.flatMap((form) => ROLES.flatMap((role) => [false, true].map((cloud) => ({ ...form, ...role, cloud }))));

describe('replaced forms marked b', () => {
  test.each(matrix(REPLACED))(
    'github-route/AC-16: $role, cloud $cloud, is refused with the card row ($command)',
    (row) => {
      const { outcome, reasons } = refusedWithRow(row, row.agent, row.cloud);
      expect(outcome, reasons).toStrictEqual(REFUSED);
    },
  );

  test.each(matrix(PLACED))(
    'github-route/AC-16: $role, cloud $cloud, is refused wherever gh finds the command ($command)',
    (row) => {
      const { outcome, reasons } = refusedWithRow(row, row.agent, row.cloud);
      expect(outcome, reasons).toStrictEqual(REFUSED);
    },
  );

  test.each(OTHER_ROLES.flatMap((agent) => REPLACED.map((form) => ({ ...form, agent }))))(
    'github-route/AC-16: $agent is refused with the card row ($command)',
    (row) => {
      const { outcome, reasons } = refusedWithRow(row, row.agent, false);
      expect(outcome, reasons).toStrictEqual(REFUSED);
    },
  );
});

/** Only the refusals of this route: those end with the card line. */
const routeRefusals = (command: string, agent: string, cloud = false) =>
  run(command, agent, cloud).deny.filter((reason) => reason.endsWith(CARD));

describe('what keeps passing', () => {
  const PASSING = [
    'gh alias list',
    'gh version',
    'gh api "repos/{owner}/{repo}/pulls/12"',
    "git grep -n -F -e 'gh pr list' -- docs",
    "git grep -c -F -e 'api.github.com'",
    "git grep -n -F -e 'gh run view' -- docs/operations",
  ];
  test.each(PASSING.flatMap((command) => ROLES.map((role) => ({ ...role, command }))))(
    'github-route/AC-16: $role is not refused ($command)',
    ({ command, agent }) => {
      // The reviewer's own read list already refuses `gh alias list` and `gh version`: only this route's refusal counts.
      const ownList = agent === 'reviewer' && /^gh (?:alias|version)/.test(command);
      expect(ownList ? routeRefusals(command, agent, true) : run(command, agent, true).deny).toStrictEqual([]);
    },
  );

  test.each(['git commit -F .pr-text/msg.txt', "grep -rn 'gh pr view' docs", 'echo "do not use gh pr checks"'])(
    'github-route/AC-16: text that only mentions a form is not refused (%s)',
    (command) => {
      expect(routeRefusals(command, '')).toStrictEqual([]);
    },
  );
});

// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `gh issue` was outside this route before PR c; now every read and lesson
// form is refused for every role. The full matrix of replacing forms is in rolhek-github-route-leerpunt*.test.ts.
describe('gh issue is replaced too', () => {
  const ISSUE = ['gh issue view 5', 'gh issue view 5 --comments', 'gh issue list', 'gh issue status'];
  test.each(ISSUE.flatMap((command) => ROLES.map((role) => ({ ...role, command }))))(
    'github-route/AC-16: $role is refused on a gh issue read ($command)',
    ({ command, agent }) => {
      const { allow, deny, ask } = run(command, agent);
      expect({ allow: allow === true, ask }).toStrictEqual({ allow: false, ask: [] });
      expect(deny.filter((reason) => reason.includes('is replaced (ADR 0120)') && reason.endsWith(CARD))).toHaveLength(
        1,
      );
      // The reviewer also meets its own read list for `status`, which was never on it.
      expect(deny).toHaveLength(agent === 'reviewer' && command === 'gh issue status' ? 2 : 1);
    },
  );

  test.each(ROLES)('github-route/AC-16: $role gets one route refusal on a gh issue write', ({ agent }) => {
    expect(routeRefusals('gh issue comment 5 --body text', agent)).toHaveLength(1);
  });
});

function child(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const entries: [string, unknown][] = Object.entries(value);
  return entries.find(([entry]) => entry === name)?.[1];
}

function settings(file: string) {
  const allow = child(child(JSON.parse(readFileSync(file, 'utf8')), 'permissions'), 'allow');
  return Array.isArray(allow) ? allow.map(String) : [];
}

describe('settings', () => {
  test('github-route/AC-16: allow in .claude/settings.json has no gh pr or gh run rule', () => {
    expect(settings('.claude/settings.json').filter((rule) => /^Bash\(gh (?:pr|run)\b/.test(rule))).toStrictEqual([]);
  });

  test('github-route/AC-16: the starter keeps its gh pr and gh run rules', () => {
    expect(settings('starter/.claude/settings.json')).toEqual(
      expect.arrayContaining(['Bash(gh pr view *)', 'Bash(gh run view *)']),
    );
  });
});

describe('details of the refusal', () => {
  test.each(ROLES)('github-route/AC-16: $role, a -R that is the value of --body does not hide create', ({ agent }) => {
    const command = 'gh pr --body -R create --title x';
    const { outcome, reasons } = refusedWithRow({ command, replacement: [CREATE] }, agent, false);
    expect(outcome, reasons).toStrictEqual(REFUSED);
  });

  test('github-route/AC-16: the gh repo view refusal says that the read is not for the reviewer', () => {
    expect(run('gh repo view', 'reviewer').deny.join('\n')).toContain('(not for the reviewer)');
  });
});
