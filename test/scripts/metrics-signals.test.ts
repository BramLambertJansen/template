import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { envWith } from '../support/env-pairs.ts';

// Spec signal-answers AC-14: `pnpm metrics` skips a `Signals` line like a `Refusal` line (refusal-rule-id/AC-7).

const root = process.cwd();

function tmp(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function storeWith(withSignals: boolean): string {
  const dir = tmp('signals-overview-');
  const base = { t: '2026-12-19T10:00:00.000Z', s: 'sess-g', b: 'feat/x', a: 'hoofdsessie' };
  const records: Record<string, unknown>[] = [
    { ...base, e: 'UserPromptSubmit' },
    { ...base, e: 'PreToolUse', tool: 'Bash', id: 'tool-1', k: 'git status' },
    { ...base, e: 'PreToolUse', tool: 'Bash', id: 'tool-2', k: 'git push' },
    { ...base, e: 'PermissionDenied', tool: 'Bash', id: 'tool-2', k: 'git push' },
    { ...base, a: 'reviewer', e: 'PreToolUse', tool: 'Read', id: 'tool-3', k: 'src/a.ts' },
    { ...base, e: 'Stop' },
  ];
  const extra = withSignals
    ? [
        { ...base, t: '2026-12-19T12:30:00.000Z', a: 'reviewer', e: 'Signals', n: 2, ans: 2, o: 0, p: 1 },
        { ...base, t: '2026-12-19T12:45:00.000Z', s: 'sess-h', a: 'reviewer', e: 'Signals', n: 3, ans: 1, o: 1, p: 1 },
      ]
    : [];
  const all = [...records.slice(0, 3), ...extra, ...records.slice(3)];
  writeFileSync(path.join(dir, 'sess-g.jsonl'), `${all.map((r) => JSON.stringify(r)).join('\n')}\n`);
  return dir;
}

function measurement(dir: string, ...args: string[]): string {
  const result = spawnSync('node', [path.join(root, 'scripts/kit/metrics.mjs'), ...args], {
    cwd: tmp('signals-overview-cwd-'),
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: dir, METING_GH: 'false' }),
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

describe('signal-answers/AC-14 pnpm metrics skips a Signals line like a Refusal line', () => {
  test('signal-answers/AC-14: the text overview with and without Signals lines is equal', () => {
    const without = measurement(storeWith(false));
    const withLines = measurement(storeWith(true));
    expect(without).toContain('feat/x');
    expect(withLines).toBe(without);
  });

  test('signal-answers/AC-14: the --json overview with and without Signals lines is equal', () => {
    const without = measurement(storeWith(false), '--json');
    const withLines = measurement(storeWith(true), '--json');
    expect(
      Object.keys(unsafeCast<Record<string, unknown>>(JSON.parse(without), 'overview JSON')).length,
    ).toBeGreaterThan(0);
    expect(withLines).toBe(without);
  });

  test('signal-answers/AC-14: per branch and per session selections are equal too', () => {
    for (const args of [
      ['--branch', 'feat/x'],
      ['--session', 'sess-g', '--json'],
    ]) {
      expect(measurement(storeWith(true), ...args)).toBe(measurement(storeWith(false), ...args));
    }
  });

  test('signal-answers/AC-14: the help text says Signals lines are skipped', () => {
    const help = spawnSync('node', [path.join(root, 'scripts/kit/metrics.mjs'), '--help'], { encoding: 'utf8' }).stdout;
    expect(help.replace(/\s+/g, ' ')).toContain(
      'Signals lines (one per reviewer stop, spec signal-answers) are skipped',
    );
  });
});
