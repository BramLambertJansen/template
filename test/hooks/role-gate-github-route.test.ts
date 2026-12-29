// Spec github-route (ADR 0120), build PR a1: the role gate on `pnpm pr:create` and the hardened anchor check, on real git
// repositories and worktrees with forged git data. Black box: `decide` with the real `roleGateContext`.
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { isPinned } from '../../rails/hooks/lib/runner-authority.mjs';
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
import { expectAbsent } from '../support/absence.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const CARD = 'All GitHub forms: docs/operations/recepten.md.';
const CREATE = 'pnpm pr:create title.txt body.txt';
const LOG = 'pnpm pr:log 12';
const EXISTING = [LOG, 'pnpm pr:snapshot 12', 'pnpm pr:merge 12'];
const HOSTS = 'scripts, rails and host files (package.json, .npmrc, …) equal to the anchor';
const LOG_BASE = `pnpm pr:log only from the repo root, with ${HOSTS} (ADR 0102)`;
const CREATE_BASE = 'equal to the anchor (ADR 0120)';
const NO_COPY = 'differs from the anchor and no unchanged copy can run.';

interface Call {
  agent?: string;
  /** `null`: CLAUDE_PROJECT_DIR is not set. */
  projectDir: string | null;
  remote?: boolean;
}

function verdictOf(cwd: string, command: string, { agent = '', projectDir, remote = false }: Call) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir ?? undefined);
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

const released = { allow: true, deny: [], ask: [] };
function verdict(decision: ReturnType<typeof verdictOf>) {
  return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
}

/** `refused` only when both `pr:create` and `pr:log` are refused with the anchor-check reason, never with the fallback. */
function anchorRefusal(cwd: string, projectDir: string | null) {
  const summary = (command: string, matches: (reason: string) => boolean) => {
    const decision = verdictOf(cwd, command, { projectDir });
    const fallback = decision.deny.some((reason) => reason.includes(NO_COPY));
    const good = decision.allow !== true && decision.deny.some(matches) && !fallback;
    return good ? 'refused' : verdict(decision);
  };
  return {
    create: summary(CREATE, (reason) => reason.includes(CREATE_BASE) && reason.endsWith(CARD)),
    log: summary(LOG, (reason) => reason === LOG_BASE),
  };
}
const REFUSED = { create: 'refused', log: 'refused' };

/** For the graft case, a committed difference: AC-3 and "Branch fallback" name different reasons; either one counts. */
function anyRouteRefusal(cwd: string, projectDir: string) {
  const summary = (command: string) => {
    const decision = verdictOf(cwd, command, { projectDir });
    const route = decision.deny.some((reason) => reason.includes('equal to the anchor (') || reason.includes(NO_COPY));
    return decision.allow !== true && route ? 'refused' : verdict(decision);
  };
  return { create: summary(CREATE), log: summary(LOG) };
}

function setup() {
  const repo = repository();
  return { ...repo, tree: worktree(repo, 'w') };
}

const PLACES = ['session root', 'worktree'] as const;
type Place = (typeof PLACES)[number];
function place(kind: Place) {
  const repo = setup();
  return { ...repo, dir: kind === 'session root' ? repo.root : repo.tree };
}

describe('role gate releases the exact forms', () => {
  const forms = [
    CREATE,
    'pnpm pr:create notes/title.md notes/body.md feat/other',
    '  pnpm  pr:create title.txt   body.txt ',
    ...EXISTING,
  ];
  test.each(PLACES.flatMap((kind) => forms.map((command) => ({ kind, command }))))(
    'github-route/AC-2: main session in the $kind: allow ($command)',
    ({ kind, command }) => {
      const { dir, root } = place(kind);
      expect(verdict(verdictOf(dir, command, { projectDir: root }))).toStrictEqual(released);
    },
  );

  test('github-route/AC-2: a worktree under .claude/worktrees: allow', () => {
    const repo = repository();
    const tree = worktree(repo, 'inner', path.join(repo.root, '.claude/worktrees/inner'));
    expect(verdict(verdictOf(tree, CREATE, { projectDir: repo.root }))).toStrictEqual(released);
  });

  test('github-route/AC-2: a committed change outside the checked files keeps the release', () => {
    const { tree, root } = setup();
    write(tree, 'README.md', 'changed\n');
    commit(tree, ['README.md']);
    expect(verdict(verdictOf(tree, CREATE, { projectDir: root }))).toStrictEqual(released);
  });
});

describe('repository of the release', () => {
  test('github-route/AC-7: origin is not the repository that the anchor names, only pr:create is refused', () => {
    const { tree, root } = setup();
    git(root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    const reason = `pr:create: origin is not the repository that .claude/gates.json on main names. ${CARD}`;
    expect(verdict(verdictOf(tree, CREATE, { projectDir: root }))).toStrictEqual({
      allow: false,
      deny: [reason],
      ask: [],
    });
    expect(verdict(verdictOf(tree, LOG, { projectDir: root }))).toStrictEqual(released);
  });

  test('github-route/AC-7: an unreadable or missing gates.json in the anchor names nothing', () => {
    const authority = (text: string | null) => ({
      registry: { version: 1 as const, requiredChecks: [], decisions: [] },
      repository: REPOSITORY,
      branch: 'x',
      trusted: () => text,
      working: () => null,
      safe: () => true,
    });
    expect([null, 'no json', '{}'].map((text) => isPinned(authority(text)))).toStrictEqual([false, false, true]);
  });
});

describe('anchor check: place of the call', () => {
  test.each(PLACES)('github-route/AC-3: a subdirectory of the %s', (kind) => {
    const { dir, root } = place(kind);
    expect(anchorRefusal(path.join(dir, 'scripts'), root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: an unregistered directory (a clone)', () => {
    const { base, root } = repository();
    const clone = path.join(base, 'clone');
    git(base, ['clone', '-q', root, clone]);
    git(clone, ['config', 'remote.origin.url', `https://github.com/${REPOSITORY}.git`]);
    git(clone, ['update-ref', 'refs/remotes/origin/main', git(root, ['rev-parse', 'main'])]);
    expect(anchorRefusal(clone, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: a link to a worktree', () => {
    const { base, tree, root } = setup();
    const link = path.join(base, 'link');
    symlinkSync(tree, link);
    expect(anchorRefusal(link, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: a .git file that names the admin directory of another worktree', () => {
    const repo = setup();
    worktree(repo, 'v');
    writeFileSync(path.join(repo.tree, '.git'), `gitdir: ${path.join(repo.root, '.git/worktrees/v')}\n`);
    expect(git(repo.tree, ['status', '--porcelain'])).toBe('');
    expect(anchorRefusal(repo.tree, repo.root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: an admin gitdir file that does not point back', () => {
    const { base, tree, root } = setup();
    writeFileSync(path.join(root, '.git/worktrees/w/gitdir'), `${path.join(base, 'elsewhere/.git')}\n`);
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test.each(PLACES)('github-route/AC-3: CLAUDE_PROJECT_DIR is not set (%s)', (kind) => {
    const { dir } = place(kind);
    expect(anchorRefusal(dir, null)).toStrictEqual(REFUSED);
  });

  test.each(['mise.local.toml', '.claude/mise.local.toml', '.claude/worktrees/.tool-versions'])(
    'github-route/AC-3: a worktree inside the session root with an uncommitted %s above it',
    (file) => {
      const repo = repository();
      const tree = worktree(repo, 'inside', path.join(repo.root, '.claude/worktrees/inside'));
      write(repo.root, file, '# above the worktree\n');
      expect(anchorRefusal(tree, repo.root)).toStrictEqual(REFUSED);
    },
  );

  test.each(['.tool-versions', '.mise/config.local.toml'])(
    'github-route/AC-3: a worktree outside the session root with %s in a directory above it',
    (file) => {
      const repo = repository();
      const tree = worktree(repo, 'far', path.join(repo.base, 'elsewhere/far'));
      expect(verdict(verdictOf(tree, CREATE, { projectDir: repo.root }))).toStrictEqual(released);
      write(path.join(repo.base, 'elsewhere'), file, '# above the worktree\n');
      expect(anchorRefusal(tree, repo.root)).toStrictEqual(REFUSED);
    },
  );
});

describe('anchor check: files on disk', () => {
  const lies = [
    { kind: 'session root' as const, bit: '--skip-worktree' },
    { kind: 'worktree' as const, bit: '--assume-unchanged' },
  ];
  test.each(lies)('github-route/AC-3: an index that reports clean ($bit, $kind)', ({ kind, bit }) => {
    const { dir, root } = place(kind);
    git(dir, ['update-index', bit, 'scripts/kit/pr-log.mjs']);
    write(dir, 'scripts/kit/pr-log.mjs', '// changed behind the index\n');
    expect(git(dir, ['status', '--porcelain'])).toBe('');
    expect(anchorRefusal(dir, root)).toStrictEqual(REFUSED);
  });

  test.each([
    'scripts/kit/extra.mjs',
    'rails/hooks/lib/extra.mjs',
    'scripts/kit/ignored.local.mjs',
    'rails/ignored.local.mjs',
  ])('github-route/AC-3: an extra or untracked file (%s)', (file) => {
    const { tree, root } = setup();
    write(tree, file, '// extra\n');
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test.each([
    'mise.toml',
    'mise.local.toml',
    'mise.ci.toml',
    '.mise.toml',
    '.mise.local.toml',
    '.mise.ci.toml',
    '.tool-versions',
    '.config/mise.toml',
    '.config/mise/config.toml',
    '.config/mise/conf.d/x.toml',
    'mise/config.toml',
    '.mise/config.toml',
    '.miserc.toml',
    '.config/mise.local.toml',
    '.config/mise/mise.local.toml',
    '.config/mise/conf.d/a/mise.toml',
    'mise/config.local.toml',
    'mise/conf.d/x.toml',
    '.mise/config.local.toml',
    '.mise/conf.d/a/mise.local.toml',
  ])('github-route/AC-3: a changed or added mise path (%s)', (file) => {
    const { tree, root } = setup();
    write(tree, file, '# changed\n');
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test.each(['.pnpmfile.cjs', '.pnpmfile.mjs', '.pnp.cjs'])(
    'github-route/AC-3: a file pnpm loads by itself (%s)',
    (file) => {
      const { tree, root } = setup();
      write(tree, file, '// loaded by pnpm\n');
      expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
    },
  );

  test.each(['gh', 'git', 'node', 'issue:lesson', 'pr:create'])(
    'github-route/AC-3: node_modules/.bin/%s',
    (program) => {
      const { tree, root } = setup();
      write(tree, `node_modules/.bin/${program}`, '#!/bin/sh\n');
      expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
    },
  );

  test('github-route/AC-3: a disk change next to a committed one gets the anchor-check reason', () => {
    const { tree, root } = setup();
    write(tree, 'scripts/kit/pr-log.mjs', '// committed\n');
    commit(tree, ['scripts/kit/pr-log.mjs']);
    write(tree, 'rails/hooks/lib/x.mjs', '// only on disk\n');
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: a core.fsmonitor in the worktree config does not run', () => {
    const { base, tree, root } = setup();
    const marker = path.join(base, 'fsmonitor-ran');
    const hook = path.join(base, 'fsmonitor.sh');
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`);
    chmodSync(hook, 0o755);
    git(root, ['config', 'extensions.worktreeConfig', 'true']);
    git(tree, ['config', '--worktree', 'core.fsmonitor', hook]);
    git(tree, ['update-index', '--refresh']);
    expect(existsSync(marker), 'the hook runs under plain git').toBe(true);
    rmSync(marker);
    verdictOf(tree, CREATE, { projectDir: root });
    verdictOf(tree, LOG, { projectDir: root });
    expect(existsSync(marker)).toBe(false);
  });
});

/** A tree that equals disk and index after `file` changed; HEAD stays on the anchor commit. */
function stagedTree(dir: string): string {
  write(dir, 'scripts/kit/pr-log.mjs', '// forged\n');
  git(dir, ['add', 'scripts/kit/pr-log.mjs']);
  return git(dir, ['write-tree']);
}

/** Rewrites the root tree of `sha` in the commit-graph file (CDAT chunk) and fixes the trailing checksum. */
function forgeCommitGraph(root: string, sha: string, tree: string): void {
  git(root, ['commit-graph', 'write', '--reachable']);
  const file = path.join(root, '.git/objects/info/commit-graph');
  const data = readFileSync(file);
  const chunks = new Map<string, number>();
  for (let index = 0; index < data.readUInt8(6); index += 1) {
    const row = 8 + index * 12;
    chunks.set(data.toString('latin1', row, row + 4), Number(data.readBigUInt64BE(row + 4)));
  }
  const fanout = chunks.get('OIDF') ?? 0;
  const names = chunks.get('OIDL') ?? 0;
  const total = data.readUInt32BE(fanout + 255 * 4);
  const position = Array.from({ length: total }, (_, index) => names + index * 20).findIndex(
    (offset) => data.toString('hex', offset, offset + 20) === sha,
  );
  Buffer.from(tree, 'hex').copy(data, (chunks.get('CDAT') ?? 0) + position * 36);
  createHash('sha1')
    .update(data.subarray(0, -20))
    .digest()
    .copy(data, data.length - 20);
  chmodSync(file, 0o644);
  writeFileSync(file, data);
}

/** Overwrites the loose object `oid` with `content`, so that its hash no longer matches. */
function forgeCommitObject(root: string, oid: string, content: string): void {
  const file = path.join(root, '.git/objects', oid.slice(0, 2), oid.slice(2));
  chmodSync(file, 0o644);
  const body = Buffer.from(content);
  writeFileSync(file, deflateSync(Buffer.concat([Buffer.from(`commit ${String(body.length)}\0`), body])));
}

describe('anchor check: forged git data', () => {
  test('github-route/AC-3: a replace ref on the merge-base', () => {
    const { tree, root, sha } = setup();
    const forged = git(tree, ['commit-tree', stagedTree(tree), '-m', 'forged']);
    git(root, ['replace', sha, forged]);
    expect(git(tree, ['status', '--porcelain'])).toBe('');
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: a forged commit-graph', () => {
    const { tree, root, sha } = setup();
    const forged = stagedTree(tree);
    forgeCommitGraph(root, sha, forged);
    expect(git(tree, ['log', '-1', '--format=%T', sha]), 'plain git reads the forged graph').toBe(forged);
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: an info/grafts file', () => {
    const { tree, root, sha } = setup();
    write(tree, 'scripts/kit/pr-log.mjs', '// committed, hidden by a graft\n');
    const head = commit(tree, ['scripts/kit/pr-log.mjs']);
    write(root, '.git/info/grafts', `${head}\n${sha} ${head}\n`);
    expect(git(tree, ['merge-base', sha, 'HEAD']), 'plain git follows the graft').toBe(head);
    expect(anyRouteRefusal(tree, root)).toStrictEqual(REFUSED);
  });

  test('github-route/AC-3: a forged ancestor commit that names another parent', () => {
    const repo = repository();
    const { root, sha: start } = repo;
    write(root, 'README.md', 'main 1\n');
    const middle = commit(root, ['README.md']);
    write(root, 'README.md', 'main 2\n');
    git(root, ['update-ref', 'refs/remotes/origin/main', commit(root, ['README.md'])]);
    const tree = worktree(repo, 'w', path.join(repo.base, 'w'));
    git(tree, ['reset', '-q', '--hard', start]);
    write(tree, 'scripts/kit/pr-log.mjs', '// the branch changes a script\n');
    const changed = commit(tree, ['scripts/kit/pr-log.mjs']);
    write(tree, 'README.md', 'on top\n');
    commit(tree, ['README.md']);
    const original = git(root, ['cat-file', 'commit', middle]);
    forgeCommitObject(root, middle, `${original.replace(`parent ${start}`, `parent ${changed}`)}\n`);
    expect(git(tree, ['merge-base', 'refs/remotes/origin/main', 'HEAD']), 'plain git believes it').toBe(changed);
    expect(anchorRefusal(tree, root)).toStrictEqual(REFUSED);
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
// CHANGED (github-route/AC-4 and AC-23, R-TEST-02): `--draft` as the last word is an exact form now; anywhere else it is not.
const OTHER_FORMS = [
  'pnpm pr:create',
  'pnpm pr:create title.txt',
  'pnpm pr:create title.txt body.txt feat/x extra',
  'pnpm pr:create "A title" body.txt',
  'pnpm pr:create "$(cat title.txt)" body.txt',
  'pnpm pr:create title.txt body.txt main',
  'pnpm pr:create --draft title.txt body.txt',
  'pnpm pr:create title.txt body.txt | tail -1',
  'pnpm pr:create title.txt body.txt && ls',
  'pnpm pr:create title.txt body.txt; ls',
  'node scripts/kit/pr-create.mjs title.txt body.txt',
  'env pnpm pr:create title.txt body.txt',
  'pnpm run pr:create title.txt body.txt',
  'bash -c "pnpm pr:create title.txt body.txt"',
];
const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer', 'unknown'];

describe('role gate on another form of pr:create', () => {
  test.each(OTHER_FORMS)('github-route/AC-4: main session gets the form message (%s)', (command) => {
    expect(stubDecide(command).deny).toContain(FORM);
  });

  test.each(SUBAGENTS.flatMap((agent) => [CREATE, ...OTHER_FORMS].map((command) => ({ agent, command }))))(
    'github-route/AC-4: subagent $agent gets the subagent message ($command)',
    ({ agent, command }) => {
      expect(stubDecide(command, agent).deny).toContain(SUBAGENT);
    },
  );

  test.each(['cat scripts/kit/pr-create.mjs', 'grep -n run scripts/kit/pr-create.mjs'])(
    'github-route/AC-4: reading the script stays free (%s)',
    (command) => {
      expect(stubDecide(command, 'developer').deny).toStrictEqual([]);
    },
  );
});

const flat = (reasons: readonly string[]) => reasons.map((reason) => reason.replace(/\s+/g, ' '));
const refusedHere = (script: string, file: string) => `${script} is refused here: ${file} ${NO_COPY}`;
const [OWNER = '', REPO = ''] = REPOSITORY.split('/');

// CHANGED (github-route/AC-5, R-TEST-02): the cloud message names a second form after the MCP tool (spec revision #1785).
function cloudMessage(file: string, branch: string): string {
  return (
    `${refusedHere('pr:create', file)} Open the PR with mcp__github__create_pull_request (owner ${OWNER}, repo ${REPO}, ` +
    `head ${branch}, base main), title and body the content of title.txt and body.txt; the owner confirms the permission ` +
    `prompt. Only when that tool is not in this session, also not after a tool search, run as a command of its own: ` +
    `gh api -X POST "repos/${OWNER}/${REPO}/pulls" -f head=${branch} -f base=main -F title=@title.txt ` +
    `-F body=@body.txt --jq .html_url; it prints the PR URL. Whether the owner gets a prompt depends on the permission ` +
    `mode of the session. This command skips the file rules and the push check: push first. Write the title ` +
    `file without a closing newline, because GitHub keeps it. A declined prompt is a stop. ${CARD}`
  );
}

function localMessage(file: string, branch: string, dir: string): string {
  return (
    `${refusedHere('pr:create', file)} The owner runs in ${dir}, in a terminal: gh pr create --repo ${REPOSITORY} ` +
    `--head ${branch} --base main --title "$(cat 'title.txt')" --body-file 'body.txt'; it prints the PR URL. The owner ` +
    `command skips the file rules. ${CARD}`
  );
}

/** A repository whose branch in `kind` commits a change to each of `files`; the disk equals HEAD. */
function changedBranch(kind: Place, files: readonly string[]) {
  const repo = place(kind);
  for (const file of files) write(repo.dir, file, '# changed on the branch\n');
  commit(repo.dir, files);
  return { ...repo, branch: kind === 'session root' ? 'feat/x' : 'feat/w' };
}

const SCRIPT = 'scripts/kit/pr-log.mjs';

describe('role gate: branch fallback', () => {
  test.each(PLACES)('github-route/AC-5: pr:create in the cloud, %s', (kind) => {
    const { dir, root, branch } = changedBranch(kind, [SCRIPT]);
    const decision = verdictOf(dir, CREATE, { projectDir: root, remote: true });
    expect(flat(decision.deny)).toContain(cloudMessage(SCRIPT, branch));
    expectAbsent(decision.deny.join(' '), /terminal/i, { recognizes: ['in a terminal', 'Terminal'] });
  });

  test.each(PLACES)('github-route/AC-5: pr:create locally, %s', (kind) => {
    const { dir, root, branch } = changedBranch(kind, [SCRIPT]);
    const decision = verdictOf(dir, CREATE, { projectDir: root });
    expect(flat(decision.deny)).toContain(localMessage(SCRIPT, branch, dir));
  });

  test('github-route/AC-5: pr:create with a branch argument names that head', () => {
    const { dir, root } = changedBranch('worktree', [SCRIPT]);
    git(root, ['branch', 'feat/other', 'feat/w']);
    const decision = verdictOf(dir, `${CREATE} feat/other`, { projectDir: root, remote: true });
    expect(flat(decision.deny)).toContain(cloudMessage(SCRIPT, 'feat/other'));
  });

  const scripts = [
    {
      command: LOG,
      // Changed expectation (R-TEST-02): github-route/AC-25 reads a long log from the file the Bash tool names.
      expected: (file: string) =>
        `${refusedHere('pr:log', file)} Read the failed job as on the card: job ids from check-runs, then its log (a long ` +
        `log is in the file the Bash tool names; no redirect), read around ##[error]. ${CARD}`,
    },
    {
      command: 'pnpm pr:snapshot 12',
      expected: (file: string) =>
        `${refusedHere('pr:snapshot', file)} Put the schema change in a PR of its own, without this change (one topic ` +
        `per PR). ${CARD}`,
    },
    {
      command: 'pnpm pr:merge 12',
      expected: (file: string) => `${refusedHere('pr:merge', file)} The owner lands this PR on GitHub. ${CARD}`,
    },
  ];
  test.each(PLACES.flatMap((kind) => scripts.map((script) => ({ kind, ...script }))))(
    'github-route/AC-5: $command in the $kind',
    ({ kind, command, expected }) => {
      const { dir, root } = changedBranch(kind, [SCRIPT]);
      const decision = verdictOf(dir, command, { projectDir: root, remote: true });
      expect(flat(decision.deny).join('\n')).toContain(expected(SCRIPT));
      expectAbsent(decision.deny.join(' '), /terminal/i, { recognizes: ['in a terminal', 'Terminal'] });
    },
  );

  test.each([
    { files: ['rails/hooks/lib/x.mjs'], first: 'rails/hooks/lib/x.mjs' },
    { files: ['package.json'], first: 'package.json' },
    { files: ['mise.toml'], first: 'mise.toml' },
    { files: ['.tool-versions'], first: '.tool-versions' },
    { files: [SCRIPT, 'rails/hooks/lib/x.mjs', 'mise.toml'], first: 'mise.toml' },
  ])('github-route/AC-5: committed $files names $first', ({ files, first }) => {
    const { dir, root, branch } = changedBranch('worktree', files);
    const decision = verdictOf(dir, CREATE, { projectDir: root, remote: true });
    expect(flat(decision.deny)).toContain(cloudMessage(first, branch));
  });
});

const rules = z.array(z.string()).default([]);
const settingsShape = z.object({
  permissions: z.object({ allow: rules, ask: rules, deny: rules }),
  sandbox: z.object({ excludedCommands: rules }),
});

function settings(file: string) {
  return settingsShape.parse(JSON.parse(readFileSync(file, 'utf8')));
}

describe('settings and package.json', () => {
  test('github-route/AC-14: excludedCommands holds pnpm pr:create *', () => {
    expect(settings('.claude/settings.json').sandbox.excludedCommands).toContain('pnpm pr:create *');
  });

  test('github-route/AC-14: pr:create is in neither allow nor ask', () => {
    const { allow, ask } = settings('.claude/settings.json').permissions;
    expect(
      [...allow, ...ask].filter((rule) => rule.includes('pr:create') && !rule.startsWith('Bash(gh ')),
    ).toStrictEqual([]);
  });

  test('github-route/AC-14: package.json runs pr:create through the kit script', () => {
    const scripts = z.object({ scripts: z.record(z.string(), z.string()) });
    const pkg = scripts.parse(JSON.parse(readFileSync('package.json', 'utf8')));
    expect(pkg.scripts['pr:create']).toBe('node scripts/kit/pr-create.mjs');
  });

  test('github-route/AC-14: the starter settings do not name pr:create', () => {
    expect(readFileSync('starter/.claude/settings.json', 'utf8')).not.toContain('pr:create');
  });
});
