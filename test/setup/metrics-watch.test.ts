import { appendFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import setup, { realMetricsDir, watchMetrics } from './tmp-root.ts';

// Spec retro, AC-8 (lesson #1622): a test run writes no metrics into the real directory, and fails when a test does.
const SESSION = '0a1b2c3d-0a1b-4c3d-8e9f-0a1b2c3d4e5f.jsonl';
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'metrics-watch-'));

test('retro/AC-8 the run has a metrics directory of its own, under one name', () => {
  expect(process.env['METING_DIR']).toBe(path.join(tmpdir(), 'agent-meting'));
  expect(process.env['METRICS_DIR']).toBeUndefined();
  expect(process.env['METING_DIR']).not.toBe(realMetricsDir());
});

test('retro/AC-8 the watch names a new and a grown file, and not the file of a real session', () => {
  const dir = tmp();
  writeFileSync(path.join(dir, 'onbekend.jsonl'), '{}\n');
  writeFileSync(path.join(dir, 'old.jsonl'), '{}\n');
  const check = watchMetrics(dir);
  expect(check).not.toThrow();
  writeFileSync(path.join(dir, SESSION), '{}\n');
  expect(check).not.toThrow();
  appendFileSync(path.join(dir, 'onbekend.jsonl'), '{}\n');
  writeFileSync(path.join(dir, 's1.jsonl'), '{}\n');
  expect(check).toThrow(/real metrics directory .*: onbekend\.jsonl, s1\.jsonl;/);
});

test('retro/AC-8 a directory that appears during the run counts; without a directory there is nothing to watch', () => {
  const dir = path.join(tmp(), 'later');
  expect(watchMetrics(null)).not.toThrow();
  const check = watchMetrics(dir);
  expect(check).not.toThrow();
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'onbekend.jsonl'), '{}\n');
  expect(check).toThrow(/onbekend\.jsonl/);
});

test('retro/AC-8 the teardown restores the environment, removes its directory and then fails on a leak', () => {
  const names = ['TMPDIR', 'METING_DIR', 'METRICS_DIR'];
  const before = names.map((name) => process.env[name]);
  const dir = tmp();
  const teardown = setup(undefined, dir);
  const root = process.env['TMPDIR'] ?? '';
  writeFileSync(path.join(dir, 'onbekend.jsonl'), '{}\n');
  expect(teardown).toThrow(/onbekend\.jsonl/);
  expect(names.map((name) => process.env[name])).toEqual(before);
  expect(existsSync(root)).toBe(false);
});
