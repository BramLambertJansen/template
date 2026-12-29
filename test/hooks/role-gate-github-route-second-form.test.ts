// Spec github-route AC-26 to AC-28 (ADR 0120, #1785): the second form of the cloud fallback of `pr:create`, a `gh api` call
// for a session without the MCP tool. Black box: `decide` with the real `roleGateContext` on real git repositories.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import {
  commit,
  git,
  removeFixtures,
  repository,
  REPOSITORY,
  worktree,
  write,
} from '../support/github-route-fixture.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const FILES = '.pr-text/title.txt .pr-text/body.md';
const CREATE = `pnpm pr:create ${FILES}`;
const [OWNER = '', REPO = ''] = REPOSITORY.split('/');
const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer', 'unknown'];

const settingsShape = z.object({ sandbox: z.object({ excludedCommands: z.array(z.string()) }) });
/** The patterns of this repository; the fixture repository has no settings file of its own. */
const EXCLUDED = settingsShape.parse(JSON.parse(readFileSync('.claude/settings.json', 'utf8'))).sandbox
  .excludedCommands;

/** The role gate in the cloud, with the `excludedCommands` of the real `.claude/settings.json`. */
function verdictOf(dir: string, command: string, { projectDir, agent = '' }: { projectDir: string; agent?: string }) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);
  vi.stubEnv('CLAUDE_CODE_REMOTE', 'true');
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const context = roleGateContext(projectRoot(dir), dir);
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
    return decide(payload, { ...context, networkForms: EXCLUDED, localNetworkForms: EXCLUDED });
  } finally {
    vi.unstubAllEnvs();
  }
}

/** A worktree whose branch commits a changed kit script, so that `pr:create` is refused there. */
function changedBranch(branch?: string) {
  const repo = repository();
  const dir = worktree(repo, 'w');
  if (branch !== undefined) git(dir, ['switch', '-q', '-c', branch]);
  write(dir, 'scripts/kit/pr-log.mjs', '// changed on the branch\n');
  commit(dir, ['scripts/kit/pr-log.mjs']);
  return { ...repo, dir };
}

/** The second form, by hand as in the spec. */
const secondForm = (head: string, draft = '') =>
  `gh api -X POST "repos/${OWNER}/${REPO}/pulls" -f head=${head} -f base=main -F title=@.pr-text/title.txt ` +
  `-F body=@.pr-text/body.md${draft} --jq .html_url`;

const free = { allow: false, deny: [], ask: [] };
function verdict({ allow, deny, ask }: ReturnType<typeof verdictOf>) {
  return { allow: allow === true, deny, ask };
}

describe('the second form as the refusal prints it', () => {
  const cases = [
    { given: '', head: 'feat/w', draft: '' },
    { given: ' feat/other', head: 'feat/other', draft: '' },
    { given: ' --draft', head: 'feat/w', draft: ' -F draft=true' },
    { given: ' feat/other --draft', head: 'feat/other', draft: ' -F draft=true' },
  ];

  test.each(cases)(
    'github-route/AC-26: free for the main session and refused for every subagent (pr:create$given)',
    ({ given, head, draft }) => {
      const { dir, root } = changedBranch();
      git(root, ['branch', 'feat/other', 'feat/w']);
      const message = verdictOf(dir, `${CREATE}${given}`, { projectDir: root }).deny.join(' ').replace(/\s+/g, ' ');
      const printed = /run as a command of its own: (gh api .+?); it prints the PR URL\./.exec(message)?.[1];
      expect(printed, message).toBe(secondForm(head, draft));
      const command = printed ?? '';
      expect(verdict(verdictOf(dir, command, { projectDir: root }))).toStrictEqual(free);
      for (const agent of SUBAGENTS) {
        const decision = verdictOf(dir, command, { projectDir: root, agent });
        const outcome = { allow: decision.allow === true, refused: decision.deny.length > 0 };
        expect(outcome, agent).toStrictEqual({ allow: false, refused: true });
      }
    },
  );
});

const ANCHOR_REASON =
  'pnpm pr:create only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the ' +
  `anchor (ADR 0120). ${CARD}`;
const FORM = `The PR script runs only as exactly \`pnpm pr:create <title-file> <body-file> [<branch>] [--draft]\` (ADR 0120). ${CARD}`;
const EITHER_FORM = /mcp__github__|gh api/;
/** Refused with exactly this reason, so no form is named beside it. */
const only = (reason: string) => ({ allow: false, deny: [reason], ask: [] });

describe('no form without a repository or a plain head', () => {
  test('github-route/AC-27: the same branch with a repository and a plain head is offered a form', () => {
    const { dir, root } = changedBranch();
    expect(verdictOf(dir, CREATE, { projectDir: root }).deny.join(' ')).toMatch(EITHER_FORM);
  });

  const without = [
    { what: 'origin is not the repository that the anchor names', url: 'https://github.com/other/widget.git' },
    { what: 'origin is no GitHub repository', url: '/elsewhere/widget.git' },
  ];
  test.each(without)('github-route/AC-27: $what', ({ url }) => {
    const { dir, root } = changedBranch();
    git(root, ['config', 'remote.origin.url', url]);
    expect(verdict(verdictOf(dir, CREATE, { projectDir: root }))).toStrictEqual(only(ANCHOR_REASON));
  });

  test.each([
    { what: 'a detached HEAD', args: ['switch', '-q', '--detach'] },
    { what: 'a branch name with a shell character', args: ['switch', '-q', '-c', 'feat/$(id)'] },
  ])('github-route/AC-27: $what is checked out', ({ args }) => {
    const { dir, root } = changedBranch();
    git(dir, args);
    expect(verdict(verdictOf(dir, CREATE, { projectDir: root }))).toStrictEqual(only(ANCHOR_REASON));
  });

  test('github-route/AC-27: a shell character in the <branch> argument gets the form message', () => {
    const { dir, root } = changedBranch();
    expect(verdict(verdictOf(dir, `${CREATE} 'feat/$(id)'`, { projectDir: root }))).toStrictEqual(only(FORM));
  });
});

describe('a reserved word in the branch name', () => {
  test.each([
    {
      branch: 'claude/merge',
      reason: 'merging or approving via gh or …/pulls/ is forbidden for every role (safety net on the raw text, WS-04)',
    },
    { branch: 'fix/pr-log', reason: 'The log script runs only as exactly `pnpm pr:log <nummer>` (ADR 0102)' },
  ])('github-route/AC-28: $branch keeps the refusal that word already has', ({ branch, reason }) => {
    const { dir, root } = changedBranch(branch);
    expect(verdict(verdictOf(dir, secondForm('claude/plain'), { projectDir: root }))).toStrictEqual(free);
    expect(verdict(verdictOf(dir, secondForm(branch), { projectDir: root }))).toStrictEqual(only(reason));
  });
});
