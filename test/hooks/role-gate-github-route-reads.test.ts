// Spec github-route AC-22 (ADR 0120 point 2), build PR b: the free REST reads of the main session, on a real git
// repository. Black box: `decide` with the real `roleGateContext`. The repository is never written after the setup.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { removeFixtures, repository, REPOSITORY } from '../support/github-route-fixture.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

vi.setConfig({ testTimeout: 30_000 });
let root = '';
beforeAll(() => {
  root = repository().root;
});
afterAll(removeFixtures);

function verdictOf(command: string, { agent = '', remote = false } = {}) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', root);
  vi.stubEnv('CLAUDE_CODE_REMOTE', remote ? 'true' : undefined);
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
    const decision = decide(payload, roleGateContext(projectRoot(root), root));
    return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
  } finally {
    vi.unstubAllEnvs();
  }
}

const OWN = 'repos/{owner}/{repo}';
const TEMPLATE = 'BramLambertJansen/template';

const READS = [
  // the bare repository, in its three spellings
  `gh api "${OWN}"`,
  `gh api "${OWN}" --jq '{name, default_branch, private}'`,
  `gh api "repos/${REPOSITORY}"`,
  `gh api "repos/${TEMPLATE}"`,
  // the card rows that replace the porcelain reads, with numbers filled in
  `gh api "${OWN}/pulls/12" --jq '{state, merged_at, merge_commit_sha, closed_at, draft, ref: .head.ref, sha: .head.sha}'`,
  `gh api --paginate "${OWN}/issues/12/comments" --jq '.[] | {id, user: .user.login, body}'`,
  `gh api --paginate "${OWN}/commits/abc1234/check-runs" --jq '.check_runs[] | {id, name, status, conclusion}'`,
  `gh api "${OWN}/actions/jobs/123/logs"`,
  `gh api --allow-escape-sequences "${OWN}/actions/jobs/123/logs"`,
  `gh api --paginate "${OWN}/pulls?state=open" --jq '.[] | {number, title, ref: .head.ref}'`,
  // beyond the reviewer's list: any path of the own repository or the template
  `gh api "repos/${REPOSITORY}/branches"`,
  `gh api "repos/${REPOSITORY}/contents/README.md" --jq .name`,
  `gh api "${OWN}/compare/main...feat/x" -q .status`,
  `gh api "repos/${TEMPLATE}/issues?state=open&per_page=100" --paginate`,
  // search within one of these repositories
  `gh api "search/issues?q=repo:${REPOSITORY}+is:pr+is:open"`,
  `gh api "search/issues?q=repo:{owner}/{repo}+ratchet"`,
  `gh api "search/issues?q=repo:${TEMPLATE}+label:leerpunt" --jq '.items[] | {number, title}'`,
];

describe('free reads of the main session', () => {
  test.each(READS.flatMap((command) => [false, true].map((remote) => ({ command, remote }))))(
    'github-route/AC-22: cloud $remote: allowed without a prompt ($command)',
    ({ command, remote }) => {
      expect(verdictOf(command, { remote })).toStrictEqual({ allow: true, deny: [], ask: [] });
    },
  );
});

const PULLS = `"${OWN}/pulls"`;
const NOT_READS: Readonly<Record<string, readonly string[]>> = {
  'a writing method or field': [
    `gh api -X POST ${PULLS}`,
    `gh api --method PATCH "${OWN}/pulls/12"`,
    `gh api --method=PATCH "${OWN}/pulls/12"`,
    `gh api -XDELETE ${PULLS}`,
    `gh api -f title=x ${PULLS}`,
    `gh api -F title=x ${PULLS}`,
    `gh api --field title=x ${PULLS}`,
    `gh api --raw-field title=x ${PULLS}`,
    `gh api --input body.json ${PULLS}`,
  ],
  'an option outside the four': [
    `gh api -H 'Accept: application/vnd.github+json' ${PULLS}`,
    `gh api --hostname evil.example ${PULLS}`,
    `gh api -X GET ${PULLS}`,
    `gh api -i ${PULLS}`,
    `gh api --template x ${PULLS}`,
    `gh api --cache 1h ${PULLS}`,
    `gh api --silent ${PULLS}`,
    `gh -R other/repo api ${PULLS}`,
  ],
  'a jq filter that shows the environment or other input': [
    `gh api ${PULLS} --jq env`,
    `gh api ${PULLS} --jq '$ENV.GH_TOKEN'`,
    `gh api ${PULLS} -q env.GH_TOKEN`,
    `gh api ${PULLS} --jq input`,
    `gh api ${PULLS} --jq "$FILTER"`,
  ],
  'another repository, endpoint, host or path form': [
    'gh api "repos/other/widget/pulls"',
    `gh api "repos/${REPOSITORY}-evil/pulls"`,
    'gh api "repos/acme/widgetx"',
    'gh api "user"',
    'gh api "orgs/acme/repos"',
    'gh api graphql',
    `gh api "https://api.github.com/repos/${REPOSITORY}/pulls"`,
    `gh api "${OWN}/../../other/repo/pulls"`,
    `gh api "${OWN}/pulls/%31"`,
    `gh api "${OWN}/pulls" "user"`,
    'gh api "repos/:owner/:repo/pulls"',
    `gh api "${OWN}/commits/:branch"`,
    `gh api "${OWN}/pulls?head=:owner:x"`,
  ],
  'a search that leaves the repository': [
    'gh api "search/issues?q=repo:other/repo+is:open"',
    'gh api "search/issues?q=is:open"',
    `gh api "search/issues?q=repo:${REPOSITORY}+repo:other/repo"`,
    `gh api "search/issues?q=repo:${REPOSITORY}+org:other"`,
    `gh api "search/issues?q=repo:${REPOSITORY}+user:other"`,
    `gh api "search/issues?q=repo:${REPOSITORY}+x+OR+is:private"`,
    `gh api "search/issues?q=repo:${REPOSITORY}+x&q=is:private"`,
    `gh api "search/code?q=repo:${REPOSITORY}+x"`,
  ],
  'an environment variable or a second command': [
    `GH_REPO=other/repo gh api ${PULLS}`,
    `GH_HOST=evil.example gh api ${PULLS}`,
    `env GH_REPO=other/repo gh api ${PULLS}`,
    `gh api ${PULLS} && touch x`,
    `gh api ${PULLS} | sh`,
    `gh api ${PULLS}; git push origin HEAD`,
  ],
};

interface Attempt {
  command: string;
  agent: string;
}
const allowed = ({ command, agent }: Attempt) => verdictOf(command, { agent, remote: true }).allow;
/** The read that every row below changes: released for the main session. */
const BASE: Attempt = { command: `gh api ${PULLS}`, agent: '' };

describe('what is no free read', () => {
  test.each(Object.entries(NOT_READS))('github-route/AC-22: no allow for %s', (_group, commands) => {
    const base = { ...BASE };
    expect(allowed(base), 'the plain read is released').toBe(true);
    expectNegativeTable({
      base,
      check: allowed,
      cases: commands.map((command) => ({ name: command, change: (read: Attempt) => ({ ...read, command }) })),
    });
  });

  test.each([`gh api "${OWN}"`, `gh api ${PULLS}`, `gh api "search/issues?q=repo:${REPOSITORY}+x"`])(
    'github-route/AC-22: a subagent gets no new release (%s)',
    (command) => {
      const base = { command, agent: '' };
      expect(allowed(base), 'the main session is released').toBe(true);
      expectNegativeTable({
        base,
        check: allowed,
        cases: ['developer', 'tester', 'architect', 'reviewer', 'unknown'].map((agent) => ({
          name: agent,
          change: (read: Attempt) => ({ ...read, agent }),
        })),
      });
    },
  );
});

function child(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const entries: [string, unknown][] = Object.entries(value);
  return entries.find(([entry]) => entry === name)?.[1];
}

function strings(file: string, section: string, key: string): string[] {
  const found = child(child(JSON.parse(readFileSync(file, 'utf8')), section), key);
  return Array.isArray(found) ? found.map(String) : [];
}

describe('settings of the free reads', () => {
  test.each(['.claude/settings.json', 'starter/.claude/settings.json'])(
    'github-route/AC-22: allow holds no gh api rule (%s)',
    (file) => {
      const allow = strings(file, 'permissions', 'allow');
      expect(allow.length).toBeGreaterThan(0);
      expect(allow.filter((rule) => rule.startsWith('Bash(gh api'))).toStrictEqual([]);
    },
  );

  test('github-route/AC-22: excludedCommands still holds gh api', () => {
    expect(strings('.claude/settings.json', 'sandbox', 'excludedCommands')).toContain('gh api *');
  });
});

const GLUED = [
  'if . then$ENV.GH_TOKEN end',
  'if . then 1 else$ENV end',
  'try$ENV catch .',
  '. and$ENV',
  'reduce$ENV as $x (0;$x)',
  'then$__loc__',
  '$__prog_args',
  'then$__prog_args',
];

describe('jq names that start with $', () => {
  test('github-route/AC-22: no allow for a keyword glued to the name', () => {
    expectNegativeTable({
      base: { command: `gh api "${OWN}/pulls" --jq '.'`, agent: '' },
      check: allowed,
      cases: GLUED.map((filter) => ({
        name: filter,
        change: (read: Attempt) => ({ ...read, command: `gh api "${OWN}/pulls" --jq '${filter}'` }),
      })),
    });
  });

  test.each(['. as $environment | $environment', '.[] as $x | $x.number', 'reduce .[] as $inputsize (0; .)'])(
    'github-route/AC-22: another variable keeps passing (%s)',
    (filter) => {
      expect(verdictOf(`gh api "${OWN}/pulls" --jq '${filter}'`).allow).toBe(true);
    },
  );
});

describe('where a free read goes', () => {
  test.each(['GH_REPO', 'GH_HOST'])('github-route/AC-22: no allow when %s is set for the hook', (name) => {
    vi.stubEnv(name, 'evil.example/other');
    expect(verdictOf(`gh api "${OWN}/pulls"`)).toStrictEqual({ allow: false, deny: [], ask: [] });
  });

  test.each([
    `gh api "${OWN}/secret-scanning/alerts"`,
    `gh api "repos/${REPOSITORY}/secret-scanning/alerts/1"`,
    `gh api "repos/${TEMPLATE}/Secret-Scanning/alerts?state=open"`,
    `gh api "${OWN}/secret-scanning"`,
  ])('github-route/AC-22: no allow for secret scanning (%s)', (command) => {
    expect(verdictOf(command)).toStrictEqual({ allow: false, deny: [], ask: [] });
  });
});
