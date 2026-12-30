import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// The overview scripts/kit/metrics.mjs (`pnpm metrics`) as a process, with METING_DIR on a temporary directory
// (ADR 0046).
const root = process.cwd();

type Line = { t?: string; m?: string; e: string; s?: string; b?: string; k?: string; id?: string; tool?: string };

function map(files: Record<string, (Line | string)[]>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-overview-'));
  for (const [name, lines] of Object.entries(files))
    writeFileSync(
      path.join(dir, `${name}.jsonl`),
      lines
        .map((line) =>
          typeof line === 'string'
            ? line
            : JSON.stringify({ t: '2026-10-15T10:00:00.000Z', a: 'hoofdsessie', ...line }),
        )
        .join('\n') + '\n',
    );
  return dir;
}

// Fake gh (node script): `out` is the stdout, `exit` the exit code, `sleep` makes it hang (timeout).
function gh(behavior: { out?: string; exit?: number; sleep?: boolean }): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'metrics-gh-')), 'gh');
  const body =
    behavior.sleep === true
      ? 'setTimeout(() => {}, 60000);'
      : `process.stdout.write(${JSON.stringify(behavior.out ?? '[]')}); process.exit(${String(behavior.exit ?? 0)});`;
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

const ghThree = gh({
  out: JSON.stringify([1, 2, 3].map((databaseId) => ({ databaseId, createdAt: '2026-10-15T10:05:00Z' }))),
});

function overview(dir: string, ...args: string[]) {
  return overviewWith({ METING_DIR: dir, METING_GH: ghThree }, root, ...args);
}

function overviewWith(env: Record<string, string>, cwd: string, ...args: string[]) {
  const result = spawnSync('node', [path.join(root, 'scripts/kit/metrics.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: undefined, METING_GH: undefined, METING_GH_TIMEOUT_MS: undefined, ...env }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  return { status: result.status, stdout: result.stdout };
}

function json(dir: string, ...args: string[]): Record<string, unknown> {
  const result = overview(dir, '--json', ...args);
  expect(result.status).toBe(0);
  const value: unknown = JSON.parse(result.stdout);
  return typeof value === 'object' && value !== null ? { ...value } : {};
}

function sessions(dir: string, ...args: string[]): [string, unknown][] {
  const { sessions: all } = json(dir, ...args);
  return typeof all === 'object' && all !== null ? Object.entries(all) : [];
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Object.entries(value).find(([k]) => k === name)?.[1] : undefined;
}

const s = (b: string, e: string, extra: Partial<Line> = {}): Line => ({ e, s: 'a', b, ...extra });

const sessionA: (Line | string)[] = [
  s('main', 'UserPromptSubmit'),
  s('main', 'UserPromptSubmit'),
  s('main', 'UserPromptSubmit'),
  s('main', 'PermissionRequest', { tool: 'Bash', k: 'pnpm test:db' }),
  s('main', 'PermissionRequest', { tool: 'Bash', k: 'pnpm test:db' }),
  s('main', 'PermissionRequest', { tool: 'Edit', k: 'src/a.ts' }),
  s('main', 'PreToolUse', { id: 't1', tool: 'Bash', k: 'pnpm test:db' }),
  s('main', 'PostToolUse', { id: 't1', tool: 'Bash', k: 'pnpm test:db' }),
  s('main', 'PreToolUse', { id: 't2', tool: 'Edit', k: 'src/a.ts' }),
  s('main', 'PreToolUse', { id: 't3', tool: 'Bash', k: 'rm' }),
  s('main', 'PostToolUseFailure', { id: 't3', tool: 'Bash', k: 'rm' }),
  s('main', 'PermissionDenied', { tool: 'Bash', k: 'curl' }),
  s('main', 'PostToolUse', { id: 't4', tool: 'Bash', k: 'git push' }),
  s('main', 'PostToolUse', { id: 't5', tool: 'Bash', k: 'git push' }),
  s('main', 'Stop'),
  s('main', 'Stop'),
  'this is not json',
];

test('per session: prompts, weigeringen, beurten, eigenaarberichten and ci-rondes', () => {
  const dir = map({ a: sessionA });

  const out = json(dir);

  expect(out).toMatchObject({
    sessions: {
      a: {
        prompts: 3,
        promptsPerKey: { 'pnpm test:db': 2, 'src/a.ts': 1 },
        refusals: 2,
        refusalsPerKey: { 'src/a.ts': 1, curl: 1 },
        turns: 2,
        ownerMessages: 2,
        pushes: 2,
        ciRounds: 3,
      },
    },
  });
});

test('per branch within the session', () => {
  const dir = map({
    a: [
      s('x', 'UserPromptSubmit'),
      s('x', 'PermissionRequest', { k: 'git push' }),
      s('y', 'PermissionRequest', { k: 'pnpm lint' }),
      s('y', 'PermissionRequest', { k: 'pnpm lint' }),
      s('y', 'Stop'),
    ],
  });

  expect(json(dir)).toMatchObject({
    sessions: {
      a: {
        prompts: 3,
        branches: {
          x: { prompts: 1, turns: 0 },
          y: { prompts: 2, promptsPerKey: { 'pnpm lint': 2 }, turns: 1 },
        },
      },
    },
  });
});

test('eigenaarberichten: the first message is the prompt, minimum 0', () => {
  const dir = map({
    empty: [{ e: 'Stop', s: 'leeg', b: 'm' }],
    one: [{ e: 'UserPromptSubmit', s: 'een', b: 'm' }],
    two: [
      { e: 'UserPromptSubmit', s: 'twee', b: 'm' },
      { e: 'UserPromptSubmit', s: 'twee', b: 'm' },
    ],
  });

  expect(sessions(dir).map(([name, v]) => [name, field(v, 'ownerMessages')])).toStrictEqual([
    ['een', 0],
    ['leeg', 0],
    ['twee', 1],
  ]);
});

test('refusal: PreToolUse without Post counts, a PermissionDenied counts, with Post it does not', () => {
  const dir = map({
    a: [
      s('m', 'PreToolUse', { id: 'ok', k: 'a' }),
      s('m', 'PostToolUse', { id: 'ok', k: 'a' }),
      s('m', 'PreToolUse', { id: 'gone', k: 'b' }),
    ],
  });

  expect(json(dir)).toMatchObject({ sessions: { a: { refusals: 1, refusalsPerKey: { b: 1 } } } });
});

test('filters --session and --branch', () => {
  const dir = map({
    a: [s('x', 'PermissionRequest', { k: 'k1' }), s('y', 'PermissionRequest', { k: 'k2' })],
    b: [{ e: 'PermissionRequest', s: 'b', b: 'x', k: 'k3' }],
  });

  expect(sessions(dir, '--session', 'b').map(([name]) => name)).toStrictEqual(['b']);
  expect(sessions(dir, '--branch', 'x').map(([name, v]) => [name, field(v, 'prompts')])).toStrictEqual([
    ['a', 1],
    ['b', 1],
  ]);
});

test('without --json: short text form with the session and the counts, no json', () => {
  const dir = map({ a: sessionA });

  const result = overview(dir);

  expect(result.status).toBe(0);
  expect(result.stdout).toContain('a');
  expect(result.stdout).toContain('pnpm test:db');
  expect(() => {
    JSON.parse(result.stdout);
  }).toThrow();
});

test('empty or missing directory: exit 0 and no sessions', () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'metrics-empty-'));
  const missing = path.join(empty, 'does-not-exist');

  expect([json(empty), json(missing)]).toStrictEqual([{ sessions: {} }, { sessions: {} }]);
});

const ciLines = [
  s('x', 'PostToolUse', { id: 'p1', k: 'git push' }),
  s('y', 'PostToolUse', { id: 'p2', k: 'git push' }),
];

function ciFrom(env: Record<string, string>, dir: string): unknown {
  const result = overviewWith({ METING_DIR: dir, ...env }, root, '--json');
  expect(result.status).toBe(0);
  const value: unknown = JSON.parse(result.stdout);
  return value;
}

test('countCiRounds: a successful gh gives the number of runs per branch and the sum per session, pushes stays local', () => {
  const dir = map({ a: ciLines });

  expect(ciFrom({ METING_GH: ghThree }, dir)).toMatchObject({
    sessions: {
      a: { pushes: 2, ciRounds: 6, branches: { x: { pushes: 1, ciRounds: 3 }, y: { pushes: 1, ciRounds: 3 } } },
    },
  });
});

test('countCiRounds: gh gives an empty list: 0', () => {
  const dir = map({ a: ciLines });

  expect(ciFrom({ METING_GH: gh({ out: '[]' }) }, dir)).toMatchObject({ sessions: { a: { ciRounds: 0 } } });
});

test.each([
  ['non-zero exit', { METING_GH: gh({ exit: 1 }) }],
  ['invalid json', { METING_GH: gh({ out: 'no json' }) }],
  ['gh not found', { METING_GH: '/bestaat/niet/gh' }],
  ['timeout', { METING_GH: gh({ sleep: true }), METING_GH_TIMEOUT_MS: '300' }],
])('countCiRounds: %s gives onbekend, also per session; pushes stays', (_name, env) => {
  const dir = map({ a: ciLines });

  expect(ciFrom(env, dir)).toMatchObject({
    sessions: { a: { pushes: 2, ciRounds: 'onbekend', branches: { x: { ciRounds: 'onbekend' } } } },
  });
});

test('countCiRounds: one onbekend branch makes the session onbekend, the other branch keeps its count', () => {
  const dir = map({ a: ciLines });
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'metrics-gh-')), 'gh');
  const body =
    'if (process.argv.some((a) => a.includes(\'branch=y&\'))) process.exit(1); process.stdout.write(\'[{"databaseId":1,"createdAt":"2026-10-15T10:05:00Z"}]\');';
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(file, 0o755);

  expect(ciFrom({ METING_GH: file }, dir)).toMatchObject({
    sessions: { a: { ciRounds: 'onbekend', branches: { x: { ciRounds: 1 }, y: { ciRounds: 'onbekend' } } } },
  });
});

// CHANGED (github-route/AC-20): the CI runs come through `gh api` REST, not `gh run list`.
test('gh gets one api read of the runs of the branch, encoded, 100 per page', () => {
  const dir = map({ a: [s('feat/z', 'Stop')] });
  const log = path.join(mkdtempSync(path.join(tmpdir(), 'metrics-gh-')), 'args.txt');
  const file = path.join(path.dirname(log), 'gh');
  writeFileSync(
    file,
    `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' '));process.stdout.write('[]');\n`,
  );
  chmodSync(file, 0o755);

  ciFrom({ METING_GH: file }, dir);

  // CHANGED (spec retro, AC-9, R-TEST-02): the runs read also takes `run_attempt`.
  expect(readFileSync(log, 'utf8')).toBe(
    'api repos/{owner}/{repo}/actions/runs?branch=feat%2Fz&per_page=100&page=1 --jq [.workflow_runs[] | {createdAt: .created_at, headSha: .head_sha, conclusion, runAttempt: .run_attempt}]',
  );
});

test('without METING_DIR the overview reads <cwd>/.git/agent-meting', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'metrics-repo-'));
  mkdirSync(path.join(repo, '.git', 'agent-meting'), { recursive: true });
  writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(
    path.join(repo, '.git', 'agent-meting', 'a.jsonl'),
    `${JSON.stringify(s('m', 'PermissionRequest', { k: 'k1' }))}\n`,
  );

  const result = overviewWith({ METING_DIR: '', METING_GH: ghThree }, repo, '--json');

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ sessions: { a: { prompts: 1 } } });
});

test('a branch that starts with -: onbekend without a gh call', () => {
  const dir = map({ a: [s('-evil', 'Stop')] });
  const log = path.join(mkdtempSync(path.join(tmpdir(), 'metrics-gh-')), 'called');
  const file = path.join(path.dirname(log), 'gh');
  writeFileSync(
    file,
    `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(log)}, 'yes');process.stdout.write('[]');\n`,
  );
  chmodSync(file, 0o755);

  expect(ciFrom({ METING_GH: file }, dir)).toMatchObject({
    sessions: { a: { ciRounds: 'onbekend', branches: { '-evil': { ciRounds: 'onbekend' } } } },
  });
  expect(existsSync(log)).toBe(false);
});

function ghRuns(createdAt: string[]): string {
  return gh({ out: JSON.stringify(createdAt.map((c, i) => ({ databaseId: i + 1, createdAt: c }))) });
}

test('countCiRounds: only runs within the session window (first t to last t + 60 minutes)', () => {
  const dir = map({
    a: [
      s('x', 'UserPromptSubmit', { t: '2026-10-15T10:00:00.000Z' }),
      s('x', 'Stop', { t: '2026-10-15T10:30:00.000Z' }),
    ],
  });
  const runs = ghRuns([
    '2026-10-14T09:00:00Z',
    '2026-10-15T09:59:00Z',
    '2026-10-15T10:10:00Z',
    '2026-10-15T11:25:00Z',
    '2026-10-15T11:31:00Z',
    '2026-10-16T10:00:00Z',
  ]);

  expect(ciFrom({ METING_GH: runs }, dir)).toMatchObject({
    sessions: { a: { ciRounds: 2, branches: { x: { ciRounds: 2 } } } },
  });
});

test('countCiRounds: one round per head SHA, so the workflow runs of one push count once (owner decision 2026-12-21)', () => {
  const dir = map({
    a: [
      s('x', 'UserPromptSubmit', { t: '2026-10-15T10:00:00.000Z' }),
      s('x', 'Stop', { t: '2026-10-15T10:30:00.000Z' }),
    ],
  });
  const runs = gh({
    out: JSON.stringify([
      { databaseId: 1, createdAt: '2026-10-15T10:05:00Z', headSha: 'aaa' },
      { databaseId: 2, createdAt: '2026-10-15T10:05:00Z', headSha: 'aaa' },
      { databaseId: 3, createdAt: '2026-10-15T10:06:00Z', headSha: 'aaa' },
      { databaseId: 4, createdAt: '2026-10-15T10:20:00Z', headSha: 'bbb' },
      { databaseId: 5, createdAt: '2026-10-16T10:00:00Z', headSha: 'ccc' },
    ]),
  });

  expect(ciFrom({ METING_GH: runs }, dir)).toMatchObject({
    sessions: { a: { ciRounds: 2, branches: { x: { ciRounds: 2 } } } },
  });
});

test('countCiRounds: a run without a head SHA counts as its own round', () => {
  const dir = map({ a: [s('x', 'Stop', { t: '2026-10-15T10:00:00.000Z' })] });
  const runs = gh({
    out: JSON.stringify([
      { databaseId: 1, createdAt: '2026-10-15T10:05:00Z', headSha: 'aaa' },
      { databaseId: 2, createdAt: '2026-10-15T10:05:00Z', headSha: 'aaa' },
      { databaseId: 3, createdAt: '2026-10-15T10:06:00Z' },
    ]),
  });

  expect(ciFrom({ METING_GH: runs }, dir)).toMatchObject({ sessions: { a: { ciRounds: 2 } } });
});

test('countCiRounds: an empty head SHA counts as a run without a head SHA', () => {
  const dir = map({ a: [s('x', 'Stop', { t: '2026-10-15T10:00:00.000Z' })] });
  const runs = gh({
    out: JSON.stringify([
      { databaseId: 1, createdAt: '2026-10-15T10:05:00Z', headSha: '' },
      { databaseId: 2, createdAt: '2026-10-15T10:06:00Z', headSha: '' },
    ]),
  });

  expect(ciFrom({ METING_GH: runs }, dir)).toMatchObject({ sessions: { a: { ciRounds: 2 } } });
});

test('countCiRounds: runs outside the window do not count, also when the list is otherwise empty', () => {
  const dir = map({ a: [s('x', 'Stop', { t: '2026-10-15T10:00:00.000Z' })] });

  expect(ciFrom({ METING_GH: ghRuns(['2026-10-01T10:00:00Z', '2026-10-20T10:00:00Z']) }, dir)).toMatchObject({
    sessions: { a: { ciRounds: 0 } },
  });
});

function ownKeys(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value) : [];
}

test.each(['__proto__', 'constructor'])(
  'branch name %s simply counts, without a crash or prototype pollution',
  (name) => {
    const dir = map({
      a: [s(name, 'PermissionRequest', { k: name }), s(name, 'PermissionRequest', { k: name }), s('x', 'Stop')],
    });

    const out = json(dir);
    const allSessions = sessions(dir);
    const session = allSessions[0]?.[1];
    const branches = field(session, 'branches');
    const own: unknown = Object.getOwnPropertyDescriptor(Object(branches), name)?.value;

    expect(out).toHaveProperty('sessions');
    expect(ownKeys(branches).sort()).toStrictEqual([name, 'x'].sort());
    expect(field(own, 'prompts')).toBe(2);
    expect(field(field(session, 'promptsPerKey'), name)).toBe(2);
    expect(Object.getOwnPropertyDescriptor(Object(field(session, 'promptsPerKey')), name)?.value).toBe(2);
    expect(overview(dir).status).toBe(0);
    expect(Object.prototype).not.toHaveProperty('prompts');
  },
);

test('pushes counts only k === "git push": git push --dry-run does not count', () => {
  const dir = map({
    a: [
      s('x', 'PostToolUse', { k: 'git push' }),
      s('x', 'PostToolUse', { k: 'git push --dry-run' }),
      s('x', 'PostToolUse', { k: 'git push --dry-run' }),
    ],
  });

  expect(ciFrom({ METING_GH: ghThree }, dir)).toMatchObject({
    sessions: { a: { pushes: 1, branches: { x: { pushes: 1 } } } },
  });
});

test('text form also shows the promptsPerKey keys per branch', () => {
  const dir = map({
    a: [s('feat/one', 'PermissionRequest', { k: 'pnpm lint' }), s('feat/one', 'PermissionRequest', { k: 'pnpm lint' })],
  });

  const text = overview(dir).stdout;

  expect(text).toContain('feat/one');
  expect(text.split('pnpm lint').length - 1).toBeGreaterThanOrEqual(2);
});

// Metrics per mode: `m` on a PermissionRequest line; missing counts as `onbekend`.
const modeLines = (b: string): (Line | string)[] => [
  s(b, 'PermissionRequest', { k: 'pnpm lint', m: 'default' }),
  s(b, 'PermissionRequest', { k: 'pnpm lint', m: 'default' }),
  ...[1, 2, 3, 4, 5].map((n) => s(b, 'PermissionRequest', { k: `k${String(n)}`, m: 'auto' })),
  s(b, 'PermissionRequest', { k: 'rm' }),
];

test('promptsPerMode per session: default 2, auto 5, missing onbekend', () => {
  const dir = map({ a: modeLines('x') });

  expect(json(dir)).toMatchObject({
    sessions: { a: { prompts: 8, promptsPerMode: { default: 2, auto: 5, onbekend: 1 } } },
  });
});

test('promptsPerMode per branch within the session', () => {
  const dir = map({ a: [...modeLines('x'), s('y', 'PermissionRequest', { k: 'git push', m: 'plan' })] });

  expect(json(dir)).toMatchObject({
    sessions: {
      a: {
        promptsPerMode: { default: 2, auto: 5, onbekend: 1, plan: 1 },
        branches: { x: { promptsPerMode: { default: 2, auto: 5, onbekend: 1 } }, y: { promptsPerMode: { plan: 1 } } },
      },
    },
  });
});

test('promptsPerMode counts only PermissionRequest, no other events', () => {
  const dir = map({
    a: [s('x', 'PreToolUse', { id: 't1', m: 'auto' }), s('x', 'Stop', { m: 'auto' })],
  });

  const session = sessions(dir)[0]?.[1];

  expect(field(session, 'promptsPerMode')).toStrictEqual({});
});

test('text form names the modes with their count', () => {
  const dir = map({ a: modeLines('x') });

  const text = overview(dir).stdout;

  expect(text).toMatch(/default\D{0,5}2/);
  expect(text).toMatch(/auto\D{0,5}5/);
  expect(text).toContain('onbekend');
});
