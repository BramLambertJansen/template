// Spec github-route AC-16 (MCP part) and AC-17 (ADR 0120 points 4 and 8), build PR b: the role gate on GitHub MCP tools.
// Black box: `decide`, with real git repositories for the branch fallback and a stub context where only the name counts.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { githubToolName } from '../../rails/hooks/lib/replaced-forms.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { commit, removeFixtures, repository, REPOSITORY, worktree, write } from '../support/github-route-fixture.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const CARD = 'All GitHub forms: docs/operations/recipes.md.';
const UNKNOWN_TASK = 'Task not on this card: find the REST endpoint and read with gh api';
const CREATE_ROW = 'pnpm pr:create <title-file> <body-file>';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Stub {
  agent?: string;
  input?: Record<string, unknown>;
  cloud?: boolean;
}

function stubDecide(tool: string, { agent = '', input = {}, cloud = false }: Stub = {}) {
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
      networkForms: [],
      cloud,
    },
  );
}

const ROLES = [
  { role: 'main session', agent: '' },
  { role: 'developer', agent: 'developer' },
  { role: 'reviewer', agent: 'reviewer' },
];
const notRead = (tool: string) => `${tool} is not in mcpReadOnly (.claude/gates.json): MCP only read-only (AGENTS.md)`;

describe('GitHub MCP tools without a card row', () => {
  const TOOLS = [
    'mcp__github__pull_request_read',
    'mcp__github__list_pull_requests',
    'mcp__github__get_file_contents',
    'mcp__github__search_code',
    'mcp__github__get_job_logs',
    'mcp__github__get_me',
    'mcp__github__merge_pull_request',
    'mcp__github__update_pull_request',
    'mcp__github__add_reply_to_pull_request_comment',
    'mcp__plugin_engineering_github__actions_list',
    'mcp__plugin_engineering_github__get_commit',
  ];
  test.each(TOOLS.flatMap((tool) => ROLES.flatMap((role) => [false, true].map((cloud) => ({ ...role, tool, cloud })))))(
    'github-route/AC-16: $role, cloud $cloud, gets the unknown-task refusal ($tool)',
    ({ tool, agent, cloud }) => {
      const decision = stubDecide(tool, { agent, cloud });
      const named = decision.deny.some((reason) => reason.includes(UNKNOWN_TASK) && reason.endsWith(CARD));
      expect({ allow: decision.allow === true, named }, decision.deny.join('\n')).toStrictEqual({
        allow: false,
        named: true,
      });
    },
  );

  const ISSUE_TOOLS = [
    'mcp__github__issue_read',
    'mcp__github__issue_write',
    'mcp__github__list_issues',
    'mcp__github__search_issues',
    'mcp__github__add_issue_comment',
    'mcp__github__sub_issue_write',
    'mcp__plugin_engineering_github__list_issues',
  ];
  // CHANGED (issue-leerpunt/AC-2, R-TEST-02): the issue tools are refused too, for every role; a lesson is written with
  // `pnpm issue:lesson`.
  test.each(ISSUE_TOOLS)('github-route/AC-16: the issue tool %s is refused', (tool) => {
    const main = stubDecide(tool);
    expect({ allow: main.allow === true, deny: main.deny.length, ask: main.ask }).toStrictEqual({
      allow: false,
      deny: 1,
      ask: [],
    });
    const sub = stubDecide(tool, { agent: 'developer' });
    expect({ deny: sub.deny, ask: sub.ask }).toStrictEqual({ deny: main.deny, ask: [] });
    expect(main.deny[0]).toContain(`${tool} is replaced (ADR 0120)`);
  });

  test.each(['push_files', 'create_or_update_file', 'delete_file'])(
    'github-route/AC-16: the file-writing tool %s keeps its own refusal',
    (name) => {
      const reasons = stubDecide(`mcp__github__${name}`, { agent: 'developer' }).deny.join('\n');
      expect(reasons).toContain('Push with `git push origin HEAD` as a separate command');
      expect(reasons).not.toContain(UNKNOWN_TASK);
    },
  );

  test.each(['mcp__claude_ai_Gmail__search_threads', 'mcp__docs__search_github'])(
    'github-route/AC-16: a tool of another server is not judged as a GitHub tool (%s)',
    (tool) => {
      const decision = stubDecide(tool);
      expect({ deny: decision.deny, ask: decision.ask }).toStrictEqual({ deny: [], ask: [notRead(tool)] });
    },
  );

  test.each([
    { tool: 'mcp__claude-code-remote__subscribe_pr_activity', input: {} },
    { tool: 'mcp__claude-code-remote__unsubscribe_pr_activity', input: {} },
    { tool: 'mcp__claude-code-remote__send_later', input: {} },
    { tool: 'mcp__claude-code-remote__delete_trigger', input: { own_check_in: true } },
  ])('github-route/AC-16: $tool keeps its allow', ({ tool, input }) => {
    const { allow, deny, ask } = stubDecide(tool, { input, cloud: true });
    expect({ allow, deny, ask }).toStrictEqual({ allow: true, deny: [], ask: [] });
  });
});

const [OWNER = '', REPO = ''] = REPOSITORY.split('/');
const SERVERS = ['mcp__github__create_pull_request', 'mcp__plugin_engineering_github__create_pull_request'];
const TOOL = 'mcp__github__create_pull_request';
const PLACES = ['session root', 'worktree'] as const;
type Place = (typeof PLACES)[number];

/** A repository in `kind`; with `changed` the committed branch changes a checked file (the branch fallback of AC-5). */
function place(kind: Place, changed = true) {
  const repo = repository();
  const tree = worktree(repo, 'w');
  const dir = kind === 'session root' ? repo.root : tree;
  if (changed) {
    write(dir, 'scripts/kit/pr-log.mjs', '// changed on the branch\n');
    commit(dir, ['scripts/kit/pr-log.mjs']);
  }
  return { root: repo.root, dir, branch: kind === 'session root' ? 'feat/x' : 'feat/w' };
}

interface Call {
  projectDir: string;
  agent?: string;
  remote?: boolean;
  tool?: string;
}

function verdictOf(
  cwd: string,
  input: Record<string, unknown>,
  { projectDir, agent = '', remote = true, tool = TOOL }: Call,
) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);
  vi.stubEnv('CLAUDE_CODE_REMOTE', remote ? 'true' : undefined);
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: tool, tool_input: input, agent_type: agent };
    const decision = decide(payload, roleGateContext(projectRoot(cwd), cwd));
    return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
  } finally {
    vi.unstubAllEnvs();
  }
}

const inputFor = (branch: string): Record<string, unknown> => ({
  owner: OWNER,
  repo: REPO,
  head: branch,
  base: 'main',
  title: 'feat: a title',
  body: 'a body',
});

// Not refused and not allowed: the permission prompt stays. This is what the role gate answers today.
const prompt = (tool: string) => ({ allow: false, deny: [], ask: [notRead(tool)] });

describe('create_pull_request in the branch fallback', () => {
  const VARIANTS = [
    { name: 'draft left out', extra: {} },
    { name: 'draft true', extra: { draft: true } },
    { name: 'draft false', extra: { draft: false } },
    { name: 'owner and repo in another case', extra: { owner: OWNER.toUpperCase(), repo: 'Widget' } },
  ];
  test.each(PLACES.flatMap((kind) => VARIANTS.map((variant) => ({ kind, ...variant }))))(
    'github-route/AC-17: main session in the cloud, $kind, $name: the prompt stays',
    ({ kind, extra }) => {
      const { dir, root, branch } = place(kind);
      expect(verdictOf(dir, { ...inputFor(branch), ...extra }, { projectDir: root })).toStrictEqual(prompt(TOOL));
    },
  );

  test.each(SERVERS)('github-route/AC-17: under any GitHub server name the prompt stays (%s)', (tool) => {
    const { dir, root, branch } = place('worktree');
    expect(verdictOf(dir, inputFor(branch), { projectDir: root, tool })).toStrictEqual(prompt(tool));
  });
});

/** Refused with the card row of `pr:create`. */
function refused(decision: ReturnType<typeof verdictOf>) {
  const named = decision.deny.some((reason) => reason.includes(CREATE_ROW) && reason.endsWith(CARD));
  return { allow: decision.allow, named, reasons: decision.deny };
}
const REFUSED = { allow: false, named: true };

describe('create_pull_request outside the branch fallback', () => {
  test.each(['developer', 'tester', 'reviewer', 'unknown'])('github-route/AC-17: %s is refused', (agent) => {
    const { dir, root, branch } = place('worktree');
    expect(refused(verdictOf(dir, inputFor(branch), { projectDir: root, agent }))).toMatchObject(REFUSED);
  });

  test.each(PLACES)('github-route/AC-17: with a passing anchor check it is refused (%s)', (kind) => {
    const { dir, root, branch } = place(kind, false);
    expect(refused(verdictOf(dir, inputFor(branch), { projectDir: root }))).toMatchObject(REFUSED);
  });

  test('github-route/AC-17: an uncommitted difference is not the branch fallback: refused', () => {
    const { dir, root, branch } = place('worktree', false);
    write(dir, 'scripts/kit/pr-log.mjs', '// changed on disk only\n');
    expect(refused(verdictOf(dir, inputFor(branch), { projectDir: root }))).toMatchObject(REFUSED);
  });

  test.each(PLACES)('github-route/AC-17: a local session is refused (%s)', (kind) => {
    const { dir, root, branch } = place(kind);
    expect(refused(verdictOf(dir, inputFor(branch), { projectDir: root, remote: false }))).toMatchObject(REFUSED);
  });

  const WRONG = [
    { name: 'another owner', extra: { owner: 'other' } },
    { name: 'another repo', extra: { repo: 'gadget' } },
    { name: 'no owner', extra: { owner: undefined } },
    { name: 'another base', extra: { base: 'develop' } },
    { name: 'another head', extra: { head: 'feat/other' } },
    { name: 'a fork head', extra: { head: 'other:feat/w' } },
    { name: 'a draft that is no boolean', extra: { draft: 'yes' } },
  ];
  test.each(WRONG)('github-route/AC-17: $name is refused', ({ extra }) => {
    const { dir, root, branch } = place('worktree');
    expect(refused(verdictOf(dir, { ...inputFor(branch), ...extra }, { projectDir: root }))).toMatchObject(REFUSED);
  });
});

describe('the GitHub server segment', () => {
  test.each([
    ['mcp__github__get_me', 'get_me'],
    ['mcp__plugin_engineering_github__list_issues', 'list_issues'],
    ['mcp__my__github__merge_pull_request', 'merge_pull_request'],
    ['mcp__GitHub-Enterprise__get_me', 'get_me'],
    ['mcp__docs__search_github', null],
    ['mcp__github', null],
    ['Bash', null],
  ])('github-route/AC-16: %s', (tool, name) => {
    expect(githubToolName(tool)).toBe(name);
  });

  test('github-route/AC-16: a server name with __ is judged as a GitHub server', () => {
    const decision = stubDecide('mcp__my__github__merge_pull_request');
    expect(decision.deny.some((reason) => reason.includes(UNKNOWN_TASK))).toBe(true);
  });

  test.each([
    { name: 'an owner that is a list', extra: { owner: [OWNER] } },
    { name: 'a repo that is a list', extra: { repo: [REPO] } },
  ])('github-route/AC-17: $name is refused', ({ extra }) => {
    const { dir, root, branch } = place('worktree');
    expect(refused(verdictOf(dir, { ...inputFor(branch), ...extra }, { projectDir: root }))).toMatchObject(REFUSED);
  });
});
