import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Proposed spec ci-bewijs/AC-8 (issue #1310): when the PR is merged, `pr:verify` stops early in both paths (normal and
// `--zonder-werkmap`) with a message that says the PR is merged, names the merge SHA and says to start new work from
// `origin/main`. The merged check comes before the head/branch comparison. A closed, not merged PR and a head or branch
// mismatch keep the existing "wijkt af" message.
const CLI = path.resolve(import.meta.dirname, '../../scripts/kit/pr-verify.mjs');
const BRANCH = 'claude/merged-pr';
const REPOSITORY = 'example/template';
const MERGE_SHA = 'c0ffee'.repeat(6) + 'c0ff';
const AFWIJKING = 'PR, branch of werkmap wijkt af van de gecontroleerde commit';
const AFWIJKING_ZONDER = 'PR, branch of head wijkt af van de gecontroleerde commit';
const ROOTS: string[] = [];
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

interface Fixture {
  root: string;
  bin: string;
  head: string;
}

interface PrState {
  state: 'open' | 'closed';
  merged: boolean;
  headSha: string;
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, file: string, content: string) {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** The stub answers every PR read with `pr`; checks are green for `fixture.head`. */
function stubGh(fixture: Fixture, pr: PrState) {
  const checks = {
    check_runs: [
      {
        id: 1,
        name: 'gate:fast',
        head_sha: fixture.head,
        status: 'completed',
        conclusion: 'success',
        app: { id: 15368 },
      },
    ],
  };
  const body = {
    number: 329,
    state: pr.state,
    merged: pr.merged,
    merge_commit_sha: pr.merged ? MERGE_SHA : null,
    base: { ref: 'main', repo: { full_name: REPOSITORY } },
    head: { repo: { full_name: REPOSITORY }, ref: BRANCH, sha: pr.headSha },
  };
  const script = `#!${process.execPath}
const endpoint = process.argv[3] ?? '';
if (endpoint === 'repos/${REPOSITORY}/pulls/329') {
  console.log(${JSON.stringify(JSON.stringify(body))});
} else if (endpoint.startsWith('repos/${REPOSITORY}/commits/${fixture.head}/check-runs')) {
  console.log(${JSON.stringify(JSON.stringify(checks))});
} else {
  process.exitCode = 2;
}
`;
  write(fixture.bin, 'gh', script);
  chmodSync(path.join(fixture.bin, 'gh'), 0o755);
}

function fixture(): Fixture {
  const temp = mkdtempSync(path.join(tmpdir(), 'pr-verify-merged-'));
  ROOTS.push(temp);
  const root = path.join(temp, 'repo');
  mkdirSync(root);
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'remote.origin.url', `https://github.com/${REPOSITORY}.git`]);
  write(root, '.claude/gates.json', JSON.stringify({ werkmapNegeer: ['.claude/launch.json'] }));
  write(root, '.claude/decisions.json', JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], decisions: [] }));
  write(root, 'README.md', '# basis\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: basis']);
  const head = git(root, ['rev-parse', 'HEAD']);
  git(root, ['update-ref', 'refs/remotes/origin/main', head]);
  git(root, ['switch', '-q', '-c', BRANCH]);
  return { root, head, bin: path.join(temp, 'bin') };
}

function run(setup: Fixture, args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, ...GIT_ENV, PATH: `${setup.bin}:${process.env['PATH'] ?? ''}` };
  delete env['CLAUDE_CODE_REMOTE'];
  if (args.includes('--zonder-werkmap')) env['CLAUDE_CODE_REMOTE'] = 'true';
  const result = spawnSync(process.execPath, [CLI, '329', ...args], { cwd: setup.root, encoding: 'utf8', env });
  expect(result.error).toBeUndefined();
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

const PADEN: { naam: string; args: string[]; afwijking: string }[] = [
  { naam: 'normaal pad', args: [], afwijking: AFWIJKING },
  { naam: '--zonder-werkmap', args: ['--zonder-werkmap'], afwijking: AFWIJKING_ZONDER },
];

describe.each(PADEN)('pr:verify, $naam', ({ args, afwijking }) => {
  test('ci-bewijs/AC-8: een gemergde PR stopt met exit 1 en een melding met "merged", de merge-SHA en origin/main', () => {
    const setup = fixture();
    stubGh(setup, { state: 'closed', merged: true, headSha: setup.head });

    const result = run(setup, args);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/merged/i);
    expect(result.stderr).toContain(MERGE_SHA);
    expect(result.stderr).toContain('origin/main');
    expect(result.stderr).not.toContain('wijkt af');
    expect(result.stdout).not.toContain('gate:fast: success');
  });

  test('ci-bewijs/AC-8: een gesloten, niet gemergde PR houdt de bestaande afwijkingsmelding', () => {
    const setup = fixture();
    stubGh(setup, { state: 'closed', merged: false, headSha: setup.head });

    const result = run(setup, args);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(afwijking);
    expect(result.stderr).not.toContain(MERGE_SHA);
  });
});

describe('pr:verify, normaal pad: volgorde van de controles', () => {
  test('ci-bewijs/AC-8: gemergd gaat voor de head-vergelijking, ook als de PR-head afwijkt', () => {
    const setup = fixture();
    stubGh(setup, { state: 'closed', merged: true, headSha: 'f'.repeat(40) });

    const result = run(setup, []);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(MERGE_SHA);
    expect(result.stderr).not.toContain('wijkt af');
  });

  test('ci-bewijs/AC-8: een open PR met afwijkende head houdt de bestaande afwijkingsmelding', () => {
    const setup = fixture();
    stubGh(setup, { state: 'open', merged: false, headSha: 'f'.repeat(40) });

    const result = run(setup, []);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(AFWIJKING);
    expect(result.stderr).not.toContain(MERGE_SHA);
  });
});
