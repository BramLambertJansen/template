import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { branch, cli, fixture, noGh, field, type Fixture } from './metrics-semantics-kit.ts';

// meting-kerncijfers/AC-2: `pnpm metrics --pr-table [--branch X] [--json]`.
const BRANCH = 'feat/core';

function write(f: Fixture, lines: Record<string, unknown>[]) {
  const textLines = lines.map((r) => JSON.stringify({ s: 'sessie', b: BRANCH, a: 'main-session', ...r }));
  writeFileSync(path.join(f.storage, 'sessie.jsonl'), textLines.join('\n') + '\n');
}

// Fake gh: every call returns the runs as JSON, or fails with exit 1.
function ghStub(f: Fixture, runs: unknown[] | 'error'): Fixture {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'core-gh-')), 'gh');
  const body =
    runs === 'error' ? 'process.exit(1);' : 'process.stdout.write(' + JSON.stringify(JSON.stringify(runs)) + ');';
  writeFileSync(file, '#!/usr/bin/env node\n' + body + '\n');
  chmodSync(file, 0o755);
  return { ...f, gh: file };
}

const run = (conclusion: string) => ({ databaseId: 1, createdAt: '2026-10-15T10:05:00.000Z', conclusion });

const events = [
  { e: 'PreToolUse', t: '2026-10-15T10:00:00.000Z', tool: 'Bash', id: 'a', k: 'pnpm lint' },
  { e: 'PostToolUse', t: '2026-10-15T10:00:01.000Z', tool: 'Bash', id: 'a', k: 'pnpm lint' },
  { e: 'PreToolUse', t: '2026-10-15T10:10:00.000Z', tool: 'Agent', id: 'r1', k: 'agent reviewer' },
  { e: 'PreToolUse', t: '2026-10-15T10:10:00.000Z', tool: 'Agent', id: 'r1', k: 'agent reviewer' },
  { e: 'PreToolUse', t: '2026-10-15T10:20:00.000Z', tool: 'Agent', id: 'r2', k: 'agent reviewer' },
  { e: 'PreToolUse', t: '2026-10-15T10:21:00.000Z', tool: 'Agent', id: 't1', k: 'agent tester' },
  { e: 'PreToolUse', t: '2026-10-15T10:25:30.000Z', tool: 'Bash', id: 'w', k: 'git' },
  { e: 'PermissionDenied', t: '2026-10-15T10:25:30.000Z', tool: 'Bash', id: 'w', k: 'git' },
];

function row(stdout: string, name: RegExp): string {
  return stdout.split('\n').find((l) => l.startsWith('|') && name.test(l)) ?? '';
}

function table(f: Fixture) {
  branch(f, BRANCH);
  const result = cli(f, ['--pr-table', '--branch', BRANCH]);
  expect(result.status).toBe(0);
  return result.stdout;
}

test('meting-kerncijfers/AC-2: the table has a row per key metric', () => {
  const f = ghStub(fixture(), [run('failure'), run('success'), run('failure')]);
  write(f, events);

  const out = table(f);

  expect(out).toMatch(/^\|[^\n]*\|\n\|[\s:|-]+\|$/m);
  // CHANGED (agent-samenvoegen/AC-11, R-TEST-02): the metrics no longer count findings of an external review service;
  // that row is gone.
  for (const name of [/reading path/i, /lead time/i, /review rounds/i, /CI red/i, /refusals/i])
    expect(row(out, name), String(name)).not.toBe('');
});

test('meting-kerncijfers/AC-2: reading path points to pnpm reading-path', () => {
  const f = ghStub(fixture(), []);
  write(f, events);
  expect(row(table(f), /reading path/i)).toMatch(/pnpm reading-path/);
});

test('meting-kerncijfers/AC-2: lead time is last minus first t, readable', () => {
  const f = ghStub(fixture(), []);
  write(f, events);
  expect(row(table(f), /lead time/i)).toMatch(/25:30/);
});

test('meting-kerncijfers/AC-2: lead time is unknown without events of the branch', () => {
  const f = ghStub(fixture(), []);
  write(f, [{ e: 'Stop', b: 'other/branch', t: '2026-10-15T10:00:00.000Z' }]);
  expect(row(table(f), /lead time/i)).toMatch(/unknown/i);
});

test('meting-kerncijfers/AC-2: review rounds counts agent reviewer, deduplicated on tool_use_id', () => {
  const f = ghStub(fixture(), []);
  write(f, events);
  expect(row(table(f), /review rounds/i)).toMatch(/\b2\b/);
});

test('meting-kerncijfers/AC-2: CI red counts runs with conclusion failure', () => {
  const f = ghStub(fixture(), [run('failure'), run('success'), run('failure'), run('cancelled')]);
  write(f, events);
  expect(row(table(f), /CI red/i)).toMatch(/\b2\b/);
});

test('meting-kerncijfers/AC-2: CI red is unknown on a gh error, never 0', () => {
  const f = ghStub(fixture(), 'error');
  write(f, events);
  const r = row(table(f), /CI red/i);
  expect(r).toMatch(/unknown/i);
  expect(r).not.toMatch(/\b0\b/);
});

test('meting-kerncijfers/AC-2: refusals carries the label upper bound', () => {
  const f = ghStub(fixture(), []);
  write(f, events);
  const r = row(table(f), /refusals/i);
  expect(r).toMatch(/upper bound/i);
  expect(r).toMatch(/\b1\b/);
});

test('meting-kerncijfers/AC-2: --json holds the same fields under prTable', () => {
  const f = ghStub(fixture(), [run('failure')]);
  write(f, events);
  branch(f, BRANCH);

  const result = cli(f, ['--pr-table', '--json', '--branch', BRANCH]);

  expect(result.status).toBe(0);
  const data: unknown = JSON.parse(result.stdout);
  expect(field(data, 'prTable', 'leadTime')).toBe(1530); // seconds, or 'unknown'
  expect(field(data, 'prTable', 'reviewRounds')).toBe(2);
  expect(field(data, 'prTable', 'ciRed')).toBe(1);
  expect(field(data, 'prTable', 'refusals')).toBe(1);
  expect(String(field(data, 'prTable', 'readPath'))).toContain('reading-path');
});

test('meting-kerncijfers/AC-2: --json gives unknown (not 0) on a gh error', () => {
  const f = ghStub(fixture(), 'error');
  write(f, events);
  const result = cli(f, ['--pr-table', '--json', '--branch', BRANCH]);
  expect(field(JSON.parse(result.stdout), 'prTable', 'ciRed')).toBe('unknown');
});

test('meting-kerncijfers/AC-2: --help names --pr-table and does not call gh', () => {
  const f = fixture();
  const result = cli(f, ['--help', '--pr-table']);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('--pr-table');
  noGh(f);
});
