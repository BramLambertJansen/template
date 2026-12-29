// Spec issue-leerpunt AC-1 and AC-10 (ADR 0120), build PR c: the role gate on `pnpm issue:leerpunt`, on real git
// repositories and worktrees. Black box: `decide` with the real `roleGateContext`; a stub context where only the form counts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { commit, git, removeFixtures, repository, worktree, write } from '../support/github-route-fixture.ts';
import { expectAbsent } from '../support/absence.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const COMMENT = 'pnpm issue:leerpunt comment 5 body.txt';
const BASE = 'equal to the anchor (';
const NO_COPY = 'differs from the anchor and no unchanged copy can run.';
const SCRIPT = 'scripts/kit/issue-leerpunt.mjs';
const released = { allow: true, deny: [], ask: [] };

const FORMS = [
  'pnpm issue:leerpunt create title.txt body.txt',
  COMMENT,
  'pnpm issue:leerpunt update 5 title.txt body.txt',
  'pnpm issue:leerpunt close-duplicate 5 3',
  `pnpm issue:leerpunt close-resolved 5 ${SHA}`,
];
// A bare `#12` is a shell comment, so the reference form `#<nr>` is typed in quotes.
const MORE_FORMS = [
  "pnpm issue:leerpunt close-resolved 5 '#12'",
  'pnpm issue:leerpunt close-resolved 5 "#12"',
  'pnpm issue:leerpunt close-resolved 5 docs/template/adr/0120-one-github-route.md',
  '  pnpm  issue:leerpunt comment 1234567890   .pr-text/body.md ',
];

interface Call {
  /** `null`: CLAUDE_PROJECT_DIR is not set. */
  projectDir: string | null;
  remote?: boolean;
}

function verdictOf(cwd: string, command: string, { projectDir, remote = false }: Call) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir ?? undefined);
  vi.stubEnv('CLAUDE_CODE_REMOTE', remote ? 'true' : undefined);
  vi.stubEnv('RAILS_ANKER', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: '' };
    return decide(payload, roleGateContext(projectRoot(cwd), cwd));
  } finally {
    vi.unstubAllEnvs();
  }
}

function verdict(decision: ReturnType<typeof verdictOf>) {
  return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
}

const PLACES = ['session root', 'worktree'] as const;
type Place = (typeof PLACES)[number];

/** The route fixture with the lesson script in the anchor. */
function place(kind: Place) {
  const repo = repository();
  write(repo.root, SCRIPT, '// fixture; never run\n');
  git(repo.root, ['update-ref', 'refs/remotes/origin/main', commit(repo.root, [SCRIPT])]);
  const tree = worktree(repo, 'w');
  return { ...repo, dir: kind === 'session root' ? repo.root : tree };
}

describe('role gate releases the exact issue:leerpunt forms', () => {
  test.each(PLACES.flatMap((kind) => [...FORMS, ...MORE_FORMS].map((command) => ({ kind, command }))))(
    'issue-leerpunt/AC-1: main session in the $kind: allow ($command)',
    ({ kind, command }) => {
      const { dir, root } = place(kind);
      expect(verdict(verdictOf(dir, command, { projectDir: root }))).toStrictEqual(released);
    },
  );

  test.each(FORMS)('issue-leerpunt/AC-1: main session in the cloud: allow (%s)', (command) => {
    const { dir, root } = place('worktree');
    expect(verdict(verdictOf(dir, command, { projectDir: root, remote: true }))).toStrictEqual(released);
  });
});

/** Refused with the anchor-check reason of this script and the card line, never with the fallback. */
function anchorRefusal(cwd: string, projectDir: string | null) {
  const decision = verdictOf(cwd, COMMENT, { projectDir });
  const fallback = decision.deny.some((reason) => reason.includes(NO_COPY));
  const good = decision.deny.some(
    (reason) => reason.includes('issue:leerpunt') && reason.includes(BASE) && reason.endsWith(CARD),
  );
  return decision.allow !== true && good && !fallback ? 'refused' : verdict(decision);
}

describe('issue:leerpunt is under the anchor check', () => {
  test.each(PLACES)('issue-leerpunt/AC-1: a subdirectory of the %s', (kind) => {
    const { dir, root } = place(kind);
    expect(anchorRefusal(path.join(dir, 'scripts'), root)).toBe('refused');
  });

  test.each(PLACES)('issue-leerpunt/AC-1: an untracked file under scripts/ (%s)', (kind) => {
    const { dir, root } = place(kind);
    write(dir, 'scripts/kit/extra.mjs', '// extra\n');
    expect(anchorRefusal(dir, root)).toBe('refused');
  });

  test('issue-leerpunt/AC-1: the script changed on disk only', () => {
    const { dir, root } = place('worktree');
    write(dir, SCRIPT, '// changed on disk\n');
    expect(anchorRefusal(dir, root)).toBe('refused');
  });

  test('issue-leerpunt/AC-1: CLAUDE_PROJECT_DIR is not set', () => {
    const { dir } = place('worktree');
    expect(anchorRefusal(dir, null)).toBe('refused');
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

// The spec gives no verbatim text for the two messages of github-route/AC-4, so their fixed shape is matched.
const FORM = /runs only as exactly `pnpm issue:leerpunt/;
const SUBAGENT = /^Only the main session [^]*pnpm issue:leerpunt/;
const refusals = (command: string, agent: string, shape: RegExp) =>
  stubDecide(command, agent).deny.filter((reason) => shape.test(reason) && reason.endsWith(CARD));

const OTHER_FORMS = [
  // Number of arguments.
  'pnpm issue:leerpunt',
  'pnpm issue:leerpunt create',
  'pnpm issue:leerpunt create title.txt',
  'pnpm issue:leerpunt create title.txt body.txt extra',
  'pnpm issue:leerpunt comment 5',
  'pnpm issue:leerpunt comment 5 body.txt extra',
  'pnpm issue:leerpunt update 5 title.txt',
  'pnpm issue:leerpunt update 5 title.txt body.txt extra',
  'pnpm issue:leerpunt close-duplicate 5',
  'pnpm issue:leerpunt close-duplicate 5 3 4',
  'pnpm issue:leerpunt close-resolved 5',
  `pnpm issue:leerpunt close-resolved 5 ${SHA} extra`,
  // Another subcommand or an option.
  'pnpm issue:leerpunt reopen 5',
  'pnpm issue:leerpunt delete 5',
  'pnpm issue:leerpunt --help',
  'pnpm issue:leerpunt create title.txt body.txt --label bug',
  'pnpm issue:leerpunt comment --repo o/r 5 body.txt',
  // Not a number.
  'pnpm issue:leerpunt comment five body.txt',
  'pnpm issue:leerpunt comment 0 body.txt',
  'pnpm issue:leerpunt update 05 title.txt body.txt',
  'pnpm issue:leerpunt comment 123456789012345678901 body.txt',
  'pnpm issue:leerpunt close-duplicate 5 other',
  "pnpm issue:leerpunt close-duplicate 5 '#3'",
  // A reference in a wrong form; a bare `#12` is a shell comment, so there the reference is missing.
  'pnpm issue:leerpunt close-resolved 5 #12',
  'pnpm issue:leerpunt close-resolved 5 12',
  'pnpm issue:leerpunt close-resolved 5 0123456',
  `pnpm issue:leerpunt close-resolved 5 ${SHA.slice(1)}`,
  `pnpm issue:leerpunt close-resolved 5 ${SHA}a`,
  'pnpm issue:leerpunt close-resolved 5 main',
  'pnpm issue:leerpunt close-resolved 5 docs/adr/0120-one-github-route.md',
  'pnpm issue:leerpunt close-resolved 5 docs/template/adr/12-short.md',
  'pnpm issue:leerpunt close-resolved 5 https://github.com/o/r/pull/12',
  // Text instead of a file.
  'pnpm issue:leerpunt create "A title" body.txt',
  'pnpm issue:leerpunt create "$(cat title.txt)" body.txt',
  // Env prefix, wrapper, chain.
  `X=1 ${COMMENT}`,
  `env ${COMMENT}`,
  `timeout 5 ${COMMENT}`,
  `${COMMENT} | tail -1`,
  `${COMMENT} && ls`,
  `${COMMENT}; ls`,
  'pnpm run issue:leerpunt comment 5 body.txt',
  'node scripts/kit/issue-leerpunt.mjs comment 5 body.txt',
  `bash -c "${COMMENT}"`,
];
const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer', 'unknown'];

describe('role gate on another form of issue:leerpunt', () => {
  test.each(OTHER_FORMS)('issue-leerpunt/AC-1: main session gets the form message (%s)', (command) => {
    expect(refusals(command, '', FORM), stubDecide(command).deny.join('\n')).toHaveLength(1);
  });

  test.each(SUBAGENTS.flatMap((agent) => [...FORMS, ...OTHER_FORMS].map((command) => ({ agent, command }))))(
    'issue-leerpunt/AC-1: subagent $agent gets the subagent message ($command)',
    ({ agent, command }) => {
      expect(refusals(command, agent, SUBAGENT), stubDecide(command, agent).deny.join('\n')).toHaveLength(1);
    },
  );

  test.each(['cat scripts/kit/issue-leerpunt.mjs', 'grep -n close scripts/kit/issue-leerpunt.mjs'])(
    'issue-leerpunt/AC-1: reading the script stays free (%s)',
    (command) => {
      expect(stubDecide(command, 'developer').deny).toStrictEqual([]);
    },
  );
});

/** The no-root message; `create` is the form of the filing command as the message names it. */
const noRoot = (file: string, create: string) =>
  `issue:leerpunt is refused here: ${file} ${NO_COPY} Put the lesson text in the PR body under "## Lesson (to file)" ` +
  `and file it with the same pnpm issue:leerpunt create ${create} once the PR has landed. ${CARD}`;

/** A repository whose branch in `kind` commits a change to a checked file; the disk equals HEAD. */
function changedBranch(kind: Place, file: string) {
  const repo = place(kind);
  write(repo.dir, file, '# changed on the branch\n');
  commit(repo.dir, [file]);
  return repo;
}

const flat = (reasons: readonly string[]) => reasons.map((reason) => reason.replace(/\s+/g, ' '));

interface Fallback {
  kind: Place;
  remote: boolean;
  file?: string;
}

function fallback(command: string, { kind, remote, file = SCRIPT }: Fallback) {
  const { dir, root } = changedBranch(kind, file);
  const decision = verdictOf(dir, command, { projectDir: root, remote });
  return { outcome: decision.allow === true ? 'released' : 'held', deny: flat(decision.deny) };
}

const CASES = PLACES.flatMap((kind) => [false, true].map((remote) => ({ kind, remote })));

describe('role gate: issue:leerpunt in the no-root state', () => {
  test.each(CASES.flatMap((row) => FORMS.slice(1).map((command) => ({ ...row, command }))))(
    'issue-leerpunt/AC-10: $kind, cloud $remote, gets the no-root message verbatim ($command)',
    ({ kind, command, remote }) => {
      const { outcome, deny } = fallback(command, { kind, remote });
      expect(outcome).toBe('held');
      expect(deny).toContain(noRoot(SCRIPT, '<title-file> <body-file>'));
    },
  );

  // For `create` the message may name the placeholders of the spec or the files of the refused call.
  test.each(CASES)(
    'issue-leerpunt/AC-10: $kind, cloud $remote, create gets the no-root message',
    ({ kind, remote }) => {
      const { outcome, deny } = fallback(FORMS[0] ?? '', { kind, remote });
      const accepted = [noRoot(SCRIPT, '<title-file> <body-file>'), noRoot(SCRIPT, 'title.txt body.txt')];
      expect(outcome).toBe('held');
      expect(
        deny.filter((reason) => accepted.includes(reason)),
        deny.join('\n'),
      ).toHaveLength(1);
    },
  );

  test.each(['rails/hooks/lib/x.mjs', 'package.json', 'mise.toml'])(
    'issue-leerpunt/AC-10: a committed %s is the file the message names',
    (file) => {
      expect(fallback(COMMENT, { kind: 'worktree', remote: true, file }).deny).toContain(
        noRoot(file, '<title-file> <body-file>'),
      );
    },
  );

  test.each(CASES)('issue-leerpunt/AC-10: $kind, cloud $remote, names no MCP tool and no owner step', (row) => {
    const { deny } = fallback(COMMENT, row);
    expect(deny).toContain(noRoot(SCRIPT, '<title-file> <body-file>'));
    const text = deny.join(' ');
    expectAbsent(text, /mcp__|\bMCP\b/i, { recognizes: ['mcp__github__issue_write', 'the MCP tool'] });
    expectAbsent(text, /\bowner\b|terminal/i, {
      recognizes: ['The owner lands this PR', 'in a terminal'],
      allows: [noRoot(SCRIPT, '<title-file> <body-file>')],
    });
  });
});
