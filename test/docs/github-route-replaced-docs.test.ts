// Spec github-route (ADR 0120), build PR b: agent texts and kit scripts use the replacing forms, and the card holds them.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/workflow.mjs';

const CARD = 'docs/operations/recipes.md';
const REPLACED =
  /mcp__github__|gh pr (?:create|ready|view|diff|checks|list|status)\b|gh run (?:view|list|watch)\b|gh repo view\b|api graphql|\[\s*'(?:pr|run)',/;

/**
 * Lines that may name such a form: they call it refused or not a route, or give the fallback of `pr:create` (the owner's
 * command, the MCP tool in the cloud).
 */
const ALLOWED: readonly (readonly [file: string, part: string])[] = [
  ['docs/ENVIRONMENT.md', 'only in that case (the role gate refuses it otherwise)'],
  ['docs/ENVIRONMENT.md', 'the role gate refuses the `gh pr`, `gh run` and `gh repo view` reads'],
  ['docs/ENVIRONMENT.md', '`mcp__github__push_files`), skip lefthook'],
  ['docs/operations/agent-walkthrough.md', 'open the PR there with `mcp__github__create_pull_request`'],
  // CHANGED (plan §9 candidate 14, piece 2): the role gate text moved from agent-walkthrough.md to gate-limits.md.
  ['docs/operations/gate-limits.md', "`git grep -n -F -e 'gh pr list' -- docs`"],
  ['docs/operations/gate-limits.md', 'give an ask or deny (substitution and heredoc)'],
  ['docs/operations/agent-walkthrough.md', '`gh pr checks --watch` does not replace that evidence'],
  [CARD, 'Open a PR when the branch changes `scripts/`'],
  [CARD, 'the GitHub MCP issue tools) and names the row to'],
  [CARD, 'gh pr create --repo <owner>/<repo> --head <branch> --base main'],
  ['rails/hooks/lib/role-gate-readers.mjs', '(`gh pr view <url>` reads another repo)'],
  // A pattern table for issue references, not a `gh` argument list.
  ['scripts/kit/lesson-check.mjs', "['pr', /^#("],
  ['scripts/kit/metrics-trend.mjs', 'Via REST (`gh api`), not `gh pr list`'],
];

const files = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    'AGENTS.md',
    'CLAUDE.md',
    ':(glob).claude/agents/*.md',
    // CHANGED (deliver/AC-9, R-TEST-02): the detail files of a skill too.
    ':(glob).claude/skills/*/*.md',
    '.claude/repo.md',
    ':(glob).claude/rules/*.md',
    'docs/ENVIRONMENT.md',
    ':(glob)docs/operations/*.md',
    ':(glob)scripts/kit/*.mjs',
    ':(glob)rails/hooks/lib/*.mjs',
  ],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file !== '' && file !== 'rails/hooks/lib/role-gate.mjs');

const read = (file: string): string => readFileSync(file, 'utf8');
const agentTexts = files.filter((file) => /^\.claude\/(?:agents\/|skills\/|repo\.md$)/.test(file));

function hits(file: string, text: string): string[] {
  return text
    .split('\n')
    .flatMap((line, index) => (REPLACED.test(line) ? [`${file}:${String(index + 1)}: ${line.trim()}`] : []));
}

const isAllowed = (hit: string): boolean =>
  ALLOWED.some(([file, part]) => hit.startsWith(`${file}:`) && hit.includes(part));

describe('github-route/AC-20 replaced forms in agent texts and scripts', () => {
  test('github-route/AC-20: the file list covers every kind and the pattern finds each form', () => {
    for (const part of ['AGENTS.md', '.claude/agents/', '.claude/skills/', '.claude/rules/', 'scripts/kit/', 'rails/'])
      expect(
        files.some((file) => file.startsWith(part)),
        part,
      ).toBe(true);
    const forms = ['`gh pr view 1`', 'gh run list', 'gh repo view', 'gh api graphql', "gh(['pr', 'view'])", 'mcp__github__x'];
    expect(forms.flatMap((form) => hits('x', form))).toHaveLength(forms.length);
  });

  test('github-route/AC-20: no line names a replaced form outside the allowlist', () => {
    const found = files.flatMap((file) => hits(file, read(file)));
    expect(found.filter((hit) => !isAllowed(hit))).toStrictEqual([]);
  });

  test('github-route/AC-20: every allowlist entry still matches a line', () => {
    const found = files.flatMap((file) => hits(file, read(file)));
    expect(
      ALLOWED.filter(([file, part]) => !found.some((hit) => hit.startsWith(`${file}:`) && hit.includes(part))),
    ).toStrictEqual([]);
  });

  test('github-route/AC-20: the cloud start line and the skill deliver name the route', () => {
    const start = sessionStart({
      run: () => ({ code: 1, output: '' }),
      changed: () => [],
      read: () => null,
      env: { CLAUDE_CODE_REMOTE: 'true' },
    });
    const line = (start.stdout ?? '').split('\n').find((one) => one.startsWith('Cloud:'));
    expect(line).toContain('pnpm pr:create');
    expect(read('.claude/skills/deliver/pull-request.md')).toContain(
      'When `pr:create` is refused because the branch changes `scripts/`, `rails/` or a host file',
    );
  });
});

/** Per replaced form (spec, table under Reuse and UX, rows b): the start of its card row, the exact form, what it prints, its roles. */
const ROWS: readonly (readonly [form: string, task: string, command: string])[] = [
  [
    'gh pr view',
    'State and head of a PR, also whether it landed (every role); prints one object',
    "`gh api \"repos/{owner}/{repo}/pulls/<nr>\" --jq '{state, merged_at, merge_commit_sha, closed_at, draft, ref: .head.ref, sha: .head.sha}'`",
  ],
  [
    'gh pr view --comments',
    'PR comments (every role); prints one object per comment',
    "`gh api --paginate \"repos/{owner}/{repo}/issues/<nr>/comments\" --jq '.[] \\| {id, user: .user.login, body}'`",
  ],
  ['gh pr diff', 'The diff of the branch (every role); prints the diff', '`git diff origin/main...HEAD`'],
  [
    'gh pr checks, gh run view|list|watch: main session',
    'Wait for CI (main session;',
    '`pnpm pr:verify <nr> --watch`; prints the conclusion per check',
  ],
  [
    'gh pr checks, gh run view|list|watch: reviewer',
    'Checks of a commit (every role;',
    "`gh api --paginate \"repos/{owner}/{repo}/commits/<sha>/check-runs\" --jq '.check_runs[] \\| {id, name, status, conclusion}'`",
  ],
  ['gh run view --log-failed: main session', 'Summary of the red jobs (main session only)', '`pnpm pr:log <nr>`; prints the cause per red job'],
  [
    'gh run view --log-failed: by job',
    'Log of a job',
    'Main session, developer and reviewer: `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` prints the job log',
  ],
  [
    'gh pr list, gh pr status',
    'Open PRs (every role); prints one object per PR',
    "`gh api --paginate \"repos/{owner}/{repo}/pulls?state=open\" --jq '.[] \\| {number, title, ref: .head.ref}'`",
  ],
  ['gh pr create', 'Open a PR', 'Main session only, after the push: `pnpm pr:create <title-file> <body-file>`'],
  [
    'gh repo view',
    'Facts of the repository (every role except the reviewer); prints one object',
    "`gh api \"repos/{owner}/{repo}\" --jq '{name, default_branch, private}'`",
  ],
];

describe('github-route/AC-21 the card replaces every form marked b', () => {
  const lines = read(CARD).split('\n');

  test.each(ROWS)('github-route/AC-21: %s has its card row', (_form, task, command) => {
    const row = lines.find((line) => line.startsWith(`| ${task}`));
    expect(row).toContain(command);
  });

  test('github-route/AC-21: the card holds the unknown-task row verbatim, as in the spec', () => {
    const spec = read('docs/template/specs/github-route.md').replaceAll(/\s+/g, ' ');
    const row = lines.find((line) => line.startsWith('Task not on this card:'));
    expect(row).toMatch(/never improvise a write\./);
    expect(spec).toContain(`Unknown-task row on the card, verbatim: \`${row ?? ''}\``);
  });

  // CHANGED (spec retro, ticket 69, R-TEST-02): a missing recipe is a signal line, no lesson (ADR 0127). Title kept.
  test('github-route/AC-21: skill deliver adds a needed form to the card or files a lesson', () => {
    const skill = read('.claude/skills/deliver/pull-request.md').replaceAll(/\s+/g, ' ');
    expect(skill).toContain('add it as a row in this PR when it fits the topic, otherwise write a signal line `missing recipe`');
    expect(skill).toContain('docs/operations/recipes.md');
  });

  // The role gate quotes the unknown-task sentence of the card (spec github-route).
  test('github-route/AC-21: the refusal of an unknown gh task ends with the sentence of the card', () => {
    const row = lines.find((line) => line.startsWith('Task not on this card:')) ?? '';
    const source = read('rails/hooks/lib/replaced-forms.mjs').replaceAll(/'\s*\+\s*'/g, '');
    expect(row).toContain('(name: missing recipe)');
    expect(source).toContain(row.replaceAll('`', ''));
  });

  test('github-route/AC-21: agents and skills repeat no REST read of the card', () => {
    expect(agentTexts.length).toBeGreaterThan(5);
    expect(agentTexts.filter((file) => read(file).includes('gh api "repos/'))).toStrictEqual([]);
  });

  test('github-route/AC-21: agents and skills that use the gh command name the card', () => {
    const using = agentTexts.filter((file) => /\bgh (?:api|issue|pr|run)\b/.test(read(file)));
    expect(using.filter((file) => !read(file).includes('recepten'))).toStrictEqual([]);
  });
});
