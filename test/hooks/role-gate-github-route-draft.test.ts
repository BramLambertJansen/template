// Spec github-route AC-23 (ADR 0120): the role gate on `pnpm pr:create … --draft`, on real git repositories and worktrees.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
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
const CREATE = 'pnpm pr:create title.txt body.txt';

function verdictOf(
  cwd: string,
  command: string,
  { projectDir, remote = false }: { projectDir: string; remote?: boolean },
) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);
  vi.stubEnv('CLAUDE_CODE_REMOTE', remote ? 'true' : undefined);
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: '' };
    return decide(payload, roleGateContext(projectRoot(cwd), cwd));
  } finally {
    vi.unstubAllEnvs();
  }
}

const PLACES = ['session root', 'worktree'] as const;
type Place = (typeof PLACES)[number];
function place(kind: Place) {
  const repo = repository();
  const tree = worktree(repo, 'w');
  return { ...repo, dir: kind === 'session root' ? repo.root : tree };
}

describe('role gate releases the draft forms', () => {
  const forms = [
    `${CREATE} --draft`,
    `${CREATE} feat/other --draft`,
    'pnpm pr:create .pr-text/title.txt .pr-text/body.md --draft',
  ];
  test.each(PLACES.flatMap((kind) => forms.map((command) => ({ kind, command }))))(
    'github-route/AC-23: main session in the $kind: allow ($command)',
    ({ kind, command }) => {
      const { dir, root } = place(kind);
      const { allow, deny, ask } = verdictOf(dir, command, { projectDir: root });
      expect({ allow: allow === true, deny, ask }).toStrictEqual({ allow: true, deny: [], ask: [] });
    },
  );
});

const [OWNER = '', REPO = ''] = REPOSITORY.split('/');
const SCRIPT = 'scripts/kit/pr-log.mjs';
const REFUSED_HERE = `pr:create is refused here: ${SCRIPT} differs from the anchor and no unchanged copy can run.`;

function changedBranch(kind: Place) {
  const repo = place(kind);
  write(repo.dir, SCRIPT, '// changed on the branch\n');
  commit(repo.dir, [SCRIPT]);
  const branch = kind === 'session root' ? 'feat/x' : 'feat/w';
  git(repo.root, ['branch', 'feat/other', branch]);
  return { ...repo, branch };
}

const flat = (reasons: readonly string[]) => reasons.map((reason) => reason.replace(/\s+/g, ' '));
const HEADS = PLACES.flatMap((kind) => [
  { kind, given: '' },
  { kind, given: ' feat/other' },
]);

describe('role gate: branch fallback of pr:create --draft', () => {
  // CHANGED (github-route/AC-23, R-TEST-02): the cloud message names a second form too, with `-F draft=true` (#1785).
  test.each(HEADS)('github-route/AC-23: cloud message with draft true, $kind (<branch>:$given)', ({ kind, given }) => {
    const { dir, root, branch } = changedBranch(kind);
    const head = given === '' ? branch : given.trim();
    const decision = verdictOf(dir, `${CREATE}${given} --draft`, { projectDir: root, remote: true });
    expect(flat(decision.deny)).toContain(
      `${REFUSED_HERE} Open the PR with mcp__github__create_pull_request (owner ${OWNER}, repo ${REPO}, head ${head}, ` +
        `base main, draft true), title and body the content of title.txt and body.txt; the owner confirms the ` +
        `permission prompt. Only when that tool is not in this session, also not after a tool search, run as a command ` +
        `of its own: gh api -X POST "repos/${OWNER}/${REPO}/pulls" -f head=${head} -f base=main -F title=@title.txt ` +
        `-F body=@body.txt -F draft=true --jq .html_url; it prints the PR URL. Whether the owner gets a prompt depends ` +
        `on the permission mode of the session. This command skips the file rules and the push check: push first. ` +
        `Write the title file without a closing newline, because GitHub keeps it. A declined prompt is a stop. ${CARD}`,
    );
  });

  test.each(HEADS)('github-route/AC-23: local command with --draft, $kind (<branch>:$given)', ({ kind, given }) => {
    const { dir, root, branch } = changedBranch(kind);
    const head = given === '' ? branch : given.trim();
    const decision = verdictOf(dir, `${CREATE}${given} --draft`, { projectDir: root });
    expect(flat(decision.deny)).toContain(
      `${REFUSED_HERE} The owner runs in ${dir}, in a terminal: gh pr create --repo ${REPOSITORY} --head ${head} ` +
        `--base main --title "$(cat 'title.txt')" --body-file 'body.txt' --draft; it prints the PR URL. The owner ` +
        `command skips the file rules. ${CARD}`,
    );
  });
});

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

/** Only the form of the command decides here, so a stub context with a passing anchor check. */
function stubDecide(command: string, agent = '') {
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
      networkForms: [],
    },
  );
}

const SUBAGENT = `Only the main session opens a PR via pnpm pr:create (ADR 0120). ${CARD}`;
const FORM = `The PR script runs only as exactly \`pnpm pr:create <title-file> <body-file> [<branch>] [--draft]\` (ADR 0120). ${CARD}`;
const OTHER_DRAFT_FORMS = [
  `${CREATE} --draft --draft`,
  `${CREATE} feat/x --draft --draft`,
  'pnpm pr:create --draft title.txt body.txt',
  'pnpm pr:create title.txt --draft body.txt',
  `${CREATE} --draft feat/x`,
  `${CREATE} --draft=true`,
  `${CREATE} -d`,
  'pnpm pr:create title.txt --draft',
  `${CREATE} feat/x extra --draft`,
  `${CREATE} main --draft`,
];

describe('role gate on another form with --draft', () => {
  test.each(OTHER_DRAFT_FORMS)('github-route/AC-23: main session is refused with the form message (%s)', (command) => {
    const decision = stubDecide(command);
    expect(decision.deny).toContain(FORM);
  });

  test.each(['developer', 'tester', 'reviewer'])(
    'github-route/AC-23: subagent %s gets no release for --draft, but the subagent message',
    (agent) => {
      expect(stubDecide(`${CREATE} --draft`, agent).deny).toContain(SUBAGENT);
    },
  );
});
