import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Refusals and subagents per role in `pnpm metrics` (spec agents-leveren, PR-1), with METING_DIR on a temporary
// directory.
const root = process.cwd();
const BRANCH = 'feat/x';

type Line = { e: string; a?: string; id?: string; tool?: string; k?: string; tc?: unknown };

// Without a default role: a line without `a` is an old metrics line (role unknown).
function map(files: Record<string, (Line | string)[]>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-per-role-'));
  for (const [name, lines] of Object.entries(files))
    writeFileSync(
      path.join(dir, `${name}.jsonl`),
      lines
        .map((r) =>
          typeof r === 'string' ? r : JSON.stringify({ t: '2026-11-19T10:00:00.000Z', s: name, b: BRANCH, ...r }),
        )
        .join('\n') + '\n',
    );
  return dir;
}

const ghEmpty = (() => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'metrics-per-role-gh-')), 'gh');
  writeFileSync(file, '#!/usr/bin/env node\nprocess.stdout.write("[]");\n');
  chmodSync(file, 0o755);
  return file;
})();

function measurement(dir: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/kit/metrics.mjs'), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: dir, METING_GH: ghEmpty, METING_GH_TIMEOUT_MS: undefined }), // GEWIJZIGD (english-conversion-expand/AC-44, AC text holds)
  });
  expect(result.status).toBe(0);
  return result.stdout;
}

function field(value: unknown, ...path: string[]): unknown {
  let current = value;
  for (const name of path)
    current =
      typeof current === 'object' && current !== null
        ? Object.entries(current).find(([k]) => k === name)?.[1]
        : undefined;
  return current;
}

const refusalsAc2: Line[] = [
  { e: 'PermissionDenied', a: 'reviewer', id: 'r-d', tool: 'Bash', k: 'docker' },
  { e: 'PreToolUse', a: 'reviewer', id: 'r-p', tool: 'Bash', k: 'curl' },
  { e: 'PreToolUse', a: 'hoofdsessie', id: 'h', tool: 'Bash', k: 'git' },
  { e: 'PermissionDenied', a: 'hoofdsessie', id: 'h', tool: 'Bash', k: 'git' },
  { e: 'PermissionDenied', id: 'o', tool: 'Bash', k: 'rm' },
];

const runsAc3: Line[] = [
  { e: 'PostToolUse', a: 'hoofdsessie', id: 'r1', tool: 'Agent', k: 'agent reviewer', tc: 20 },
  { e: 'PostToolUse', a: 'hoofdsessie', id: 'r2', tool: 'Agent', k: 'agent reviewer', tc: 28 },
  { e: 'PostToolUseFailure', a: 'hoofdsessie', id: 'r3', tool: 'Agent', k: 'agent reviewer' },
  { e: 'PostToolUse', a: 'hoofdsessie', id: 'd1', tool: 'Agent', k: 'agent developer', tc: 30 },
  { e: 'PreToolUse', a: 'hoofdsessie', id: 'd2', tool: 'Agent', k: 'agent developer' },
];

const withoutAny: Line[] = [
  { e: 'PreToolUse', a: 'hoofdsessie', id: 'x', tool: 'Bash', k: 'pnpm lint' },
  { e: 'PostToolUse', a: 'hoofdsessie', id: 'x', tool: 'Bash', k: 'pnpm lint' },
];

test('agents-leveren/AC-2: refusalsPerRole per session and per branch, with onbekend for a line without a', () => {
  const data: unknown = JSON.parse(measurement(map({ sessie: refusalsAc2 }), '--json'));
  const expected = { reviewer: 2, hoofdsessie: 1, onbekend: 1 };
  expect(field(data, 'sessions', 'sessie', 'refusalsPerRole')).toEqual(expected);
  expect(field(data, 'sessions', 'sessie', 'branches', BRANCH, 'refusalsPerRole')).toEqual(expected);
});

test('agents-leveren/AC-2: the text line per role, descending by count and then by name', () => {
  const out = measurement(map({ sessie: refusalsAc2 }));
  expect(out).toContain('  weigeringen per rol: reviewer 2, hoofdsessie 1, onbekend 1\n');
});

test('agents-leveren/AC-2: without refusals the line is missing and the value is {}', () => {
  const dir = map({ sessie: withoutAny });
  expect(measurement(dir)).not.toContain('weigeringen per rol');
  const data: unknown = JSON.parse(measurement(dir, '--json'));
  expect(field(data, 'sessions', 'sessie', 'refusalsPerRole')).toEqual({});
  expect(field(data, 'sessions', 'sessie', 'branches', BRANCH, 'refusalsPerRole')).toEqual({});
});

test('agents-leveren/AC-3: subagentsPerRole per session and per branch; a PreToolUse is no run', () => {
  const data: unknown = JSON.parse(measurement(map({ sessie: runsAc3 }), '--json'));
  const expected = {
    reviewer: { runs: 3, toolcalls: 48, withoutCount: 1 },
    developer: { runs: 1, toolcalls: 30, withoutCount: 0 },
  };
  expect(field(data, 'sessions', 'sessie', 'subagentsPerRole')).toEqual(expected);
  expect(field(data, 'sessions', 'sessie', 'branches', BRANCH, 'subagentsPerRole')).toEqual(expected);
});

test('agents-leveren/AC-3: the text line with runs, toolcalls and without a count', () => {
  const out = measurement(map({ sessie: runsAc3 }));
  expect(out).toContain(
    '  subagents: reviewer 3 runs, 48 toolcalls (1 without a count); developer 1 runs, 30 toolcalls\n',
  );
});

test('agents-leveren/AC-3: without runs the line is missing and the value is {}', () => {
  const dir = map({ sessie: withoutAny });
  expect(measurement(dir)).not.toContain('subagents:');
  const data: unknown = JSON.parse(measurement(dir, '--json'));
  expect(field(data, 'sessions', 'sessie', 'subagentsPerRole')).toEqual({});
});

test('agents-leveren/AC-3: a run without a subagent type counts as onbekend; an invalid tc as without a count', () => {
  const dir = map({
    sessie: [
      { e: 'PostToolUse', a: 'hoofdsessie', id: 'o1', tool: 'Task', k: 'agent', tc: 4 },
      { e: 'PostToolUse', a: 'hoofdsessie', id: 'o2', tool: 'Agent', k: 'agent tester', tc: -1 },
      { e: 'PostToolUse', a: 'hoofdsessie', id: 'o3', tool: 'Agent', k: 'agent tester', tc: '5' },
      { e: 'PostToolUse', a: 'hoofdsessie', id: 'o4', tool: 'Agent', k: 'agent tester', tc: 2.5 },
      { e: 'PostToolUse', a: 'hoofdsessie', id: 'o5', tool: 'Bash', k: 'agent tester', tc: 9 },
    ],
  });
  const data: unknown = JSON.parse(measurement(dir, '--json'));
  expect(field(data, 'sessions', 'sessie', 'subagentsPerRole')).toEqual({
    tester: { runs: 3, toolcalls: 0, withoutCount: 3 },
    onbekend: { runs: 1, toolcalls: 4, withoutCount: 0 },
  });
});

test('agents-leveren/AC-4: --pr-tabel has the rows per role after Weigeringen (bovengrens)', () => {
  const dir = map({ sessie: [...refusalsAc2, ...runsAc3] });
  const lines = measurement(dir, '--pr-tabel', '--branch', BRANCH).split('\n');
  const i = lines.findIndex((l) => l.startsWith('| Weigeringen (bovengrens) |'));
  expect(i).toBeGreaterThan(-1);
  expect(lines.slice(i + 1, i + 3)).toStrictEqual([
    '| Weigeringen per rol | reviewer 2 · hoofdsessie 1 · onbekend 1 |',
    '| Subagents per rol | reviewer 3 runs, 48 toolcalls · developer 1 runs, 30 toolcalls |',
  ]);
});

test('agents-leveren/AC-4: --pr-tabel --json has refusalsPerRole and subagentsPerRole under prTable, across sessions', () => {
  const dir = map({ one: refusalsAc2, two: runsAc3 });
  const data: unknown = JSON.parse(measurement(dir, '--pr-tabel', '--json', '--branch', BRANCH));
  expect(field(data, 'prTable', 'refusalsPerRole')).toEqual({ reviewer: 2, hoofdsessie: 1, onbekend: 1 });
  expect(field(data, 'prTable', 'subagentsPerRole')).toEqual({
    reviewer: { runs: 3, toolcalls: 48, withoutCount: 1 },
    developer: { runs: 1, toolcalls: 30, withoutCount: 0 },
  });
});

test('agents-leveren/AC-4: without refusals or runs the value of both rows is 0 and in JSON {}', () => {
  const dir = map({ sessie: withoutAny });
  const out = measurement(dir, '--pr-tabel', '--branch', BRANCH);
  expect(out).toContain('| Weigeringen per rol | 0 |\n');
  expect(out).toContain('| Subagents per rol | 0 |\n');
  const data: unknown = JSON.parse(measurement(dir, '--pr-tabel', '--json', '--branch', BRANCH));
  expect(field(data, 'prTable', 'refusalsPerRole')).toEqual({});
  expect(field(data, 'prTable', 'subagentsPerRole')).toEqual({});
});

test('agents-leveren/AC-2 and AC-3: --help names both count definitions literally', () => {
  const out = measurement(map({}), '--help');
  expect(out).toContain(
    'weigeringen per rol: the same refusals, by the role (a) of the refused event; without a role: onbekend.',
  );
  expect(out).toContain(
    'subagents per rol: PostToolUse and PostToolUseFailure of Agent (or Task), by subagent type; tool calls from totalToolUseCount of the tool_response; if that is missing (a run in the background, an error), then without a count, no zero.',
  );
});
