// Spec github-route (ADR 0120), build PR a2: the role gate on `pnpm pr:reply` and the replaced forms marked a, on real git
// repositories and worktrees. Black box: `decide` with the real `roleGateContext`; a stub context where only the form counts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { commit, git, removeFixtures, repository, worktree, write } from '../support/github-route-fixture.ts';
import { expectAbsent } from '../support/absence.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const REPLY = 'pnpm pr:reply 12 34 body.txt';
const BASE = 'equal to the anchor (ADR 0120)';
const NO_COPY = 'differs from the anchor and no unchanged copy can run.';
const released = { allow: true, deny: [], ask: [] };

interface Call {
  agent?: string;
  projectDir: string;
  remote?: boolean;
}

function verdictOf(cwd: string, command: string, { agent = '', projectDir, remote = false }: Call) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);
  vi.stubEnv('CLAUDE_CODE_REMOTE', remote ? 'true' : undefined);
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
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
function place(kind: Place) {
  const repo = repository();
  const tree = worktree(repo, 'w');
  return { ...repo, dir: kind === 'session root' ? repo.root : tree };
}

describe('role gate releases pr:reply', () => {
  const forms = [REPLY, '  pnpm  pr:reply 7  1234567890 notes/reply.md ', 'pnpm pr:reply 12 12345678901234567890 b.md'];
  test.each(PLACES.flatMap((kind) => forms.map((command) => ({ kind, command }))))(
    'github-route/AC-2: main session in the $kind: allow ($command)',
    ({ kind, command }) => {
      const { dir, root } = place(kind);
      expect(verdict(verdictOf(dir, command, { projectDir: root }))).toStrictEqual(released);
    },
  );

  test.each(PLACES)('github-route/AC-2: main session in the cloud, %s: allow', (kind) => {
    const { dir, root } = place(kind);
    expect(verdict(verdictOf(dir, REPLY, { projectDir: root, remote: true }))).toStrictEqual(released);
  });

  test('github-route/AC-2: with mode "eigenaar" in the anchor pr:reply is not released, pr:log still is', () => {
    const repo = repository();
    const gates = readFileSync(path.join(repo.root, '.claude/gates.json'), 'utf8');
    const changed = gates.replace('"merge": "niet-kritiek"', '"merge": "eigenaar"');
    expect(changed, 'the fixture holds the mode').not.toBe(gates);
    write(repo.root, '.claude/gates.json', changed);
    git(repo.root, ['update-ref', 'refs/remotes/origin/main', commit(repo.root, ['.claude/gates.json'])]);
    expect(verdict(verdictOf(repo.root, 'pnpm pr:log 12', { projectDir: repo.root }))).toStrictEqual(released);
    const decision = verdictOf(repo.root, REPLY, { projectDir: repo.root });
    const base = decision.deny.filter((reason) => reason.includes(BASE) && reason.endsWith(CARD));
    expect({ allow: decision.allow === true, base: base.length }).toStrictEqual({ allow: false, base: 1 });
  });
});

describe('repository of the release', () => {
  test('github-route/AC-7: origin is not the repository that the anchor names: pr:reply is refused', () => {
    const { dir, root } = place('worktree');
    git(root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    const reason = `pr:reply: origin is not the repository that .claude/gates.json on main names. ${CARD}`;
    expect(verdict(verdictOf(dir, REPLY, { projectDir: root }))).toStrictEqual({
      allow: false,
      deny: [reason],
      ask: [],
    });
  });
});

/** Refused with the anchor-check reason, never with the branch fallback. */
function anchorRefusal(cwd: string, projectDir: string) {
  const decision = verdictOf(cwd, REPLY, { projectDir });
  const fallback = decision.deny.some((reason) => reason.includes(NO_COPY));
  const good = decision.deny.some((reason) => reason.includes(BASE) && reason.endsWith(CARD));
  return decision.allow !== true && good && !fallback ? 'refused' : verdict(decision);
}

describe('pr:reply is under the anchor check', () => {
  test('github-route/AC-3: a subdirectory of the worktree', () => {
    const { dir, root } = place('worktree');
    expect(anchorRefusal(path.join(dir, 'scripts'), root)).toBe('refused');
  });

  test('github-route/AC-3: an untracked file under scripts/', () => {
    const { dir, root } = place('worktree');
    write(dir, 'scripts/kit/extra.mjs', '// extra\n');
    expect(anchorRefusal(dir, root)).toBe('refused');
  });
});

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

/** Only the form of the command decides here, so a stub context with a passing anchor check. */
function stubDecide(command: string, agent = '', cloud = false) {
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
      cloud,
    },
  );
}

const SUBAGENT = `Only the main session answers a bot thread via pnpm pr:reply (ADR 0120). ${CARD}`;
const FORM = `The reply script runs only as exactly \`pnpm pr:reply <nr> <id> <body-file>\` (ADR 0120). ${CARD}`;
const OTHER_FORMS = [
  'pnpm pr:reply',
  'pnpm pr:reply 12',
  'pnpm pr:reply 12 34',
  'pnpm pr:reply 12 34 body.txt extra',
  'pnpm pr:reply 0 34 body.txt',
  'pnpm pr:reply 12 034 body.txt',
  'pnpm pr:reply 12 123456789012345678901 body.txt',
  'pnpm pr:reply 12 34 "Fixed in the last commit"',
  'pnpm pr:reply 12 34 "$(cat body.txt)"',
  'pnpm pr:reply 12 34 body.txt | tail -1',
  'pnpm pr:reply 12 34 body.txt && ls',
  'node scripts/kit/pr-reply.mjs 12 34 body.txt',
  'env pnpm pr:reply 12 34 body.txt',
  'pnpm run pr:reply 12 34 body.txt',
  'bash -c "pnpm pr:reply 12 34 body.txt"',
];
const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer', 'unknown'];

describe('role gate on another form of pr:reply', () => {
  test.each(OTHER_FORMS)('github-route/AC-4: main session gets the form message (%s)', (command) => {
    expect(stubDecide(command).deny).toContain(FORM);
  });

  test.each(SUBAGENTS.flatMap((agent) => [REPLY, ...OTHER_FORMS].map((command) => ({ agent, command }))))(
    'github-route/AC-4: subagent $agent gets the subagent message ($command)',
    ({ agent, command }) => {
      expect(stubDecide(command, agent).deny).toContain(SUBAGENT);
    },
  );

  test.each(['cat scripts/kit/pr-reply.mjs', 'grep -n resolveReviewThread rails/hooks/lib/role-gate.mjs'])(
    'github-route/AC-4: reading stays free (%s)',
    (command) => {
      expect(stubDecide(command, 'developer').deny).toStrictEqual([]);
    },
  );
});

const REPLY_FORM = 'pnpm pr:reply <nr> <id> <body-file>';
const ROOT_READ =
  'gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq ' +
  "'.[] | select(.in_reply_to_id == null) | {id, path, line, user: .user.login, body}'";
const REPLACED = [
  'pnpm pr:resolve',
  'pnpm pr:resolve 12',
  'pnpm pr:resolve 12 --force',
  'node scripts/kit/pr-resolve.mjs 12',
  'gh api graphql -f query=\'mutation { resolveReviewThread(input: {threadId: "x"}) { thread { id } } }\'',
  "gh api graphql -F threadId=x -f query='mutation($threadId: ID!) { resolveReviewThread(input: {threadId: $threadId}) { thread { isResolved } } }'",
];
const ROLES = [
  { role: 'main session', agent: '' },
  { role: 'developer', agent: 'developer' },
  { role: 'reviewer', agent: 'reviewer' },
];

describe('replaced forms marked a', () => {
  const rows = REPLACED.flatMap((command) =>
    ROLES.flatMap((role) => [false, true].map((cloud) => ({ ...role, command, cloud }))),
  );
  test.each(rows)(
    'github-route/AC-4: $role, cloud $cloud, is refused with both card rows ($command)',
    ({ agent, command, cloud }) => {
      const decision = stubDecide(command, agent, cloud);
      const named = decision.deny.filter(
        (reason) => reason.includes(REPLY_FORM) && reason.includes(ROOT_READ) && reason.endsWith(CARD),
      );
      const outcome = { allow: decision.allow === true, named: named.length };
      expect(outcome, decision.deny.join('\n')).toStrictEqual({ allow: false, named: 1 });
    },
  );

  test('github-route/AC-4: the root-id read itself is not refused for the main session', () => {
    expect(stubDecide(ROOT_READ.replace('<nr>', '12')).deny).toStrictEqual([]);
  });
});

/** A repository whose branch in `kind` commits a change to a script; the disk equals HEAD. */
function changedBranch(kind: Place) {
  const repo = place(kind);
  write(repo.dir, 'scripts/kit/pr-log.mjs', '# changed on the branch\n');
  commit(repo.dir, ['scripts/kit/pr-log.mjs']);
  return repo;
}

describe('role gate: branch fallback of pr:reply', () => {
  test.each(PLACES.flatMap((kind) => [false, true].map((remote) => ({ kind, remote }))))(
    'github-route/AC-5: pr:reply in the $kind, cloud $remote: the owner lands it',
    ({ kind, remote }) => {
      const { dir, root } = changedBranch(kind);
      const decision = verdictOf(dir, REPLY, { projectDir: root, remote });
      expect(decision.allow === true ? 'released' : 'held').toBe('held');
      expect(decision.deny.map((reason) => reason.replace(/\s+/g, ' '))).toContain(
        `pr:reply is refused here: scripts/kit/pr-log.mjs ${NO_COPY} The owner lands this PR on GitHub. ${CARD}`,
      );
      expectAbsent(decision.deny.join(' '), /terminal/i, { recognizes: ['in a terminal', 'Terminal'] });
    },
  );
});
