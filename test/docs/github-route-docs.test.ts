// Spec github-route (ADR 0120), build PR a1: the toolbox card holds the `pr:create` part, and the session-start line names it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

const CARD = 'docs/operations/recepten.md';
const card = readFileSync(CARD, 'utf8');

/** The cells of every table row; `\|` is a pipe inside a cell. */
const rows = card
  .split('\n')
  .filter((line) => line.startsWith('| '))
  .map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );

function onlyRow(task: string): string[] {
  const found = rows.filter(([name = '']) => name === task || name.startsWith(`${task} (`));
  expect(found, task).toHaveLength(1);
  return found[0] ?? [];
}

const SECOND_FORM =
  'gh api -X POST "repos/{owner}/{repo}/pulls" -f head=<branch> -f base=main -F title=@<title-file> ' +
  '-F body=@<body-file> --jq .html_url';
/** The condition on the second form: only for a session that has no MCP tool. */
const ONLY_WITHOUT_TOOL =
  /only (?:when|if) (?:(?:that|the) (?:MCP )?tool is not in (?:this|the) session|the session has no such tool)/i;

const FALLBACK = 'Open a PR when the branch changes `scripts/`, `rails/` or a host file';

describe('toolbox card', () => {
  test('github-route/AC-15: one pr:create row with both forms, what it prints and who runs it', () => {
    const [, local = '', cloud = ''] = onlyRow('Open a PR');
    expect(local).toContain('`pnpm pr:create <title-file> <body-file>`');
    expect(local).toContain('`pnpm pr:create <title-file> <body-file> <branch>`');
    expect(local).toContain('prints `PR #<n> <url>`');
    expect(local).toContain('Main session only');
    expect(cloud).toBe('same');
  });

  test('github-route/AC-15: the card names --draft and .pr-text/, for the answer to a bot thread too', () => {
    const [, create = ''] = onlyRow('Open a PR');
    const [, reply = ''] = onlyRow('Answer a bot thread');
    expect(create).toContain('`--draft` as the last word');
    expect(create).toContain('`.pr-text/`');
    expect(reply).toContain('`.pr-text/`');
  });

  test('github-route/AC-15: one row for the branch fallback, locally and in the cloud', () => {
    const [task = '', local = '', cloud = ''] = onlyRow(FALLBACK);
    expect(task).toContain('main session only');
    expect(local).toContain('(#open-a-pr-when-prcreate-is-refused)');
    expect(local).toContain('prints the PR URL');
    expect(cloud).toContain('`mcp__github__create_pull_request`');
    expect(cloud).toContain('the owner confirms the prompt');
  });

  test('github-route/AC-15: the cloud cell names the second form after the MCP tool, only without that tool', () => {
    const [, , cloud = ''] = onlyRow(FALLBACK);
    const spans = [...cloud.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
    const second = spans.indexOf(SECOND_FORM);
    expect(second, cloud).toBeGreaterThan(spans.indexOf('mcp__github__create_pull_request'));
    expect(spans).toContain('-F draft=true');
    expect(cloud).toMatch(ONLY_WITHOUT_TOOL);
    expect(cloud).toContain('prints the PR URL');
  });

  test('github-route/AC-15: the block below the table holds the local command as in the spec', () => {
    const block = /## Open a PR when pr:create is refused\n[\s\S]*?```sh\n(.+)\n```/.exec(card)?.[1];
    expect(block).toBe(
      `gh pr create --repo <owner>/<repo> --head <branch> --base main --title "$(cat '<title-file>')" ` +
        `--body-file '<body-file>'`,
    );
  });

  test('github-route/AC-15: the session-start line in the cloud names the card', () => {
    const start = sessionStart({
      run: () => ({ code: 1, output: '' }),
      changed: () => [],
      read: () => null,
      env: { CLAUDE_CODE_REMOTE: 'true' },
    });
    const line = (start.stdout ?? '').split('\n').find((one) => one.startsWith('Cloud:'));
    expect(line).toContain(`All GitHub forms: ${CARD}.`);
  });
});

describe('cloud texts for a session without the MCP tool', () => {
  const PLACES = [
    { file: 'docs/operations/agent-doorloop.md', start: '**In a cloud session**', end: '\n\n' },
    { file: 'docs/ENVIRONMENT.md', start: '| Open PR |', end: '\n' },
  ];
  test.each(PLACES)(
    'github-route/AC-29: $file names the MCP tool first, then the second form only without that tool',
    ({ file, start, end }) => {
      const text = readFileSync(file, 'utf8');
      const from = text.indexOf(`\n${start}`) + 1;
      expect(from, start).toBeGreaterThan(0);
      const to = text.indexOf(end, from);
      expect(to, start).toBeGreaterThan(from);
      const part = text.slice(from, to).replace(/\s+/g, ' ');
      const tool = part.indexOf('mcp__github__create_pull_request');
      const second = part.indexOf('gh api -X POST "repos/{owner}/{repo}/pulls"');
      expect(tool, part).toBeGreaterThan(-1);
      expect(second, part).toBeGreaterThan(tool);
      expect(part.slice(tool, second)).toMatch(ONLY_WITHOUT_TOOL);
      expect(part.slice(second)).toContain('recepten.md');
    },
  );
});

// Spec issue-leerpunt (ADR 0120), build PR c: no agent text or kit script names a `gh issue` form, and the card holds the
// lesson rows.
const LESSON_FORMS =
  /mcp__github__|gh issue (?:create|comment|edit|close|view|list|status)\b|\[\s*'issue',/;

/** Lines that may name the MCP server: the fallback of `pr:create`, or a tool that is refused. */
const MCP_ALLOWED: readonly (readonly [file: string, part: string])[] = [
  ['docs/ENVIRONMENT.md', 'only in that case (the role gate refuses it otherwise)'],
  ['docs/ENVIRONMENT.md', '`mcp__github__push_files`), skip lefthook'],
  ['docs/operations/agent-doorloop.md', 'open the PR there with `mcp__github__create_pull_request`'],
  [CARD, 'Open a PR when the branch changes `scripts/`'],
];

const agentFiles = execFileSync(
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
    ':(glob).claude/rules/*.md',
    'docs/ENVIRONMENT.md',
    ':(glob)docs/operations/*.md',
    ':(glob)scripts/kit/*.mjs',
    ':(glob)rails/hooks/lib/*.mjs',
  ],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file !== '' && file !== 'rails/hooks/lib/rolhek.mjs');

const lessonHits = (file: string, text: string): string[] =>
  text
    .split('\n')
    .flatMap((line, index) => (LESSON_FORMS.test(line) ? [`${file}:${String(index + 1)}: ${line.trim()}`] : []));

describe('lesson forms in agent texts and scripts', () => {
  test('issue-leerpunt/AC-8: no line names a gh issue form or an MCP tool outside the fallback', () => {
    expect(agentFiles).toContain('.claude/skills/deliver/pull-request.md');
    const forms = ['gh issue view 1', 'mcp__github__issue_write', "gh(['issue', 'list'])"];
    expect(forms.flatMap((form) => lessonHits('x', form))).toHaveLength(forms.length);
    const found = agentFiles.flatMap((file) => lessonHits(file, readFileSync(file, 'utf8')));
    const allowed = (hit: string) =>
      MCP_ALLOWED.some(([file, part]) => hit.startsWith(`${file}:`) && hit.includes(part));
    expect(found.filter((hit) => !allowed(hit))).toStrictEqual([]);
  });
});

/** The start of the task cell, what the local cell holds (form and output) and the roles in the task cell. */
const LESSON_ROWS = [
  ['Create a lesson', '`pnpm issue:leerpunt create <title-file> <body-file>`', 'prints `lesson #<n> <url>`'],
  ['Comment on a lesson', '`pnpm issue:leerpunt comment <nr> <body-file>`', 'prints `comment on #<n> <url>`'],
  [
    'Update the title and body of a lesson',
    '`pnpm issue:leerpunt update <nr> <title-file> <body-file>`',
    'prints `lesson #<n> updated`',
  ],
  [
    'Close a lesson as a duplicate',
    '`pnpm issue:leerpunt close-duplicate <nr> <nr>`',
    'prints `lesson #<n> closed as duplicate of #<m>`',
  ],
  [
    'Close a lesson as resolved',
    "`pnpm issue:leerpunt close-resolved <nr> '#<nr>'`",
    'prints `lesson #<n> closed as completed: <reference>`',
  ],
  [
    'File a lesson when `issue:leerpunt` is refused',
    '`pnpm issue:leerpunt create <title-file> <body-file>`',
    'under `## Lesson (to file)`',
  ],
] as const;
const LESSON_READS = [
  [
    'Search lessons',
    // CHANGED (english-conversion-names, rule 5 point 7): the search names both labels.
    '`gh api "search/issues?q=repo:<template.repository>+is:issue+is:open+label:lesson,leerpunt+<term>" ' +
      "--jq '[.items[] | {number, title, user: .user.login}]'`",
  ],
  [
    'View a lesson',
    '`gh api "repos/<template.repository>/issues/<n>" --jq ' +
      "'{state, title, user: .user.login, labels: [.labels[].name], pr: (.pull_request != null)}'`",
  ],
] as const;

describe('toolbox card lesson rows', () => {
  test.each(LESSON_ROWS)('issue-leerpunt/AC-9: %s has its one row for the main session', (task, form, printed) => {
    const [name = '', local = '', cloud = ''] = onlyRow(task);
    expect(name).toContain('main session only');
    expect(local).toContain(form);
    expect(local).toContain(printed);
    expect(cloud).toBe('same');
  });

  test.each(LESSON_READS)('issue-leerpunt/AC-9: %s has its one row for every role', (task, form) => {
    const [name = '', local = '', cloud = ''] = onlyRow(task);
    expect(name).toContain('every role');
    expect(local.replaceAll('\\|', '|')).toContain(form);
    expect(local).toContain('prints');
    expect(cloud).toBe('same');
  });
});
