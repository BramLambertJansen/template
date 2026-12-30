import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { collect, render, report } from '../../scripts/kit/metrics-tokens.mjs';

// Main context mix of scripts/kit/metrics-tokens.mjs (docs/template/specs/context-mix.md): synthetic transcripts in a temp dir.

type Entry = Record<string, unknown>;

function usage(): Entry {
  return { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 1, output_tokens: 1 };
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-mix-'));
  dirs.push(dir);
  return dir;
}

function writeDir(lines: string[]): string {
  const dir = temp();
  write(path.join(dir, 's.jsonl'), lines.join('\n'));
  return dir;
}

function asst(id: string, blocks: Entry[] = [], extra: Entry = {}): string {
  return JSON.stringify({
    type: 'assistant',
    cwd: '/w',
    message: { id, model: 'model-a', usage: usage(), content: blocks },
    ...extra,
  });
}

function use(id: string, name: string, input: Entry): Entry {
  return { type: 'tool_use', id, name, input };
}

function res(id: string, content: unknown, extra: Entry = {}): string {
  return JSON.stringify({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
    ...extra,
  });
}

function mixOf(lines: string[]) {
  return report(collect(writeDir(lines))).mainContextMix;
}

test('context-mix/AC-1 groups results per source key with bytes, weight and order', () => {
  const mix = mixOf([
    asst('a1', [
      use('t1', 'Bash', { command: 'pnpm pr:verify 7' }),
      use('t2', 'Bash', { command: 'git grep -n x' }),
      use('t3', 'Bash', { command: 'FOO=1 sed -n 1p f' }),
      use('t4', 'Read', { file_path: '/w/docs/operations/a.md' }),
      use('t5', 'Read', { file_path: '/elsewhere/x/b.md' }),
      use('t6', 'Agent', { subagent_type: 'reviewer' }),
      use('t7', 'Agent', {}),
    ]),
    res('t1', 'a'.repeat(100)),
    res('t2', 'é'.repeat(10)),
    res('t3', [
      { type: 'text', text: 'abc' },
      { type: 'image', source: {} },
    ]),
    res('t4', 'x'.repeat(50)),
    res('t5', 'y'),
    res('t6', 'zz'),
    res('t7', 'w'),
    asst('a2'),
    asst('a3'),
  ]);
  expect(mix.map((m) => m.key)).toStrictEqual([
    'Bash pnpm pr:verify',
    'Read docs/operations',
    'Bash git grep',
    'Bash sed',
    'Agent reviewer',
    'Agent',
    'Read b.md',
  ]);
  expect(mix[0]).toMatchObject({ results: 1, bytes: 100, weight: 200 });
  expect(mix[2]).toMatchObject({ bytes: 20, weight: 40 });
  expect(mix[3]).toMatchObject({ bytes: 3, weight: 6 });
  const shares = mix.reduce((sum, m) => sum + m.share, 0);
  expect(Math.abs(shares - 100)).toBeLessThan(0.5);
});

test('context-mix/AC-2 counts calls once per id, skips synthetic and sidechain, honours compaction', () => {
  const mix = mixOf([
    asst('a0', [use('t1', 'Bash', { command: 'ls' })]),
    res('t1', 'x'),
    asst('a1'),
    asst('a1'),
    asst('a1'),
    JSON.stringify({ type: 'assistant', message: { id: 's', model: '<synthetic>', usage: usage() } }),
    asst('side', [], { isSidechain: true }),
    JSON.stringify({ type: 'system', subtype: 'compact_boundary' }),
    asst('a2'),
    res('gone', 'abcd'),
    asst('a3'),
  ]);
  const ls = mix.find((m) => m.key === 'Bash ls');
  expect(ls?.weight).toBe(1);
  const unknown = mix.find((m) => m.key === 'unknown');
  expect(unknown).toMatchObject({ results: 1, bytes: 4, weight: 4 });
});

test('context-mix/AC-3 uses only main transcripts and reports none without results', () => {
  const dir = temp();
  write(path.join(dir, 's.jsonl'), [asst('a', [use('t1', 'Grep', {})]), res('t1', 'main'), asst('b')].join('\n'));
  const sub = path.join(dir, 's', 'subagents');
  write(path.join(sub, 'agent-a.jsonl'), [asst('c', [use('u1', 'Glob', {})]), res('u1', 'sub'), asst('d')].join('\n'));
  const mix = report(collect(dir)).mainContextMix;
  expect(mix.map((m) => m.key)).toStrictEqual(['Grep']);
  const data = report(collect(writeDir([asst('a')])));
  expect(data.mainContextMix).toStrictEqual([]);
  expect(render(data)).toMatch(/Main context mix: none/);
});

test('context-mix/AC-4 lists at most 10 rows in text and all keys in JSON, 0% when all weights are 0', () => {
  // Weight = bytes x 1 trailing call. `b` is inserted before `C` with equal weight: code-unit order puts `C` first.
  const sizes: [string, number][] = [
    ['L1', 1],
    ['b', 7],
    ['C', 7],
    ['T8', 10],
    ['T7', 20],
    ['T6', 30],
    ['T5', 40],
    ['T4', 50],
    ['T3', 60],
    ['T2', 70],
    ['T1', 80],
    ['L2', 2],
  ];
  const lines = [
    asst(
      'a',
      sizes.map(([name], i) => use(`t${String(i)}`, name, {})),
    ),
    ...sizes.map(([, bytes], i) => res(`t${String(i)}`, 'x'.repeat(bytes))),
    asst('end'),
  ];
  const data = report(collect(writeDir(lines)));
  expect(data.mainContextMix.map((m) => m.key)).toStrictEqual([
    'T1',
    'T2',
    'T3',
    'T4',
    'T5',
    'T6',
    'T7',
    'T8',
    'C',
    'b',
    'L2',
    'L1',
  ]);
  const text = render(data);
  expect(text).toMatch(/Main context mix \(share of re-read bytes\):\n/);
  const rows = text.split('\n').filter((l) => /^\d+(\.\d)?% /.test(l));
  expect(rows).toHaveLength(10);
  for (const row of rows) expect(row).toMatch(/^\d+(\.\d)?% \S+ \(1 results, 0 KB\)$/);
  expect(rows.map((row) => row.split(' ')[1])).toStrictEqual([
    'T1',
    'T2',
    'T3',
    'T4',
    'T5',
    'T6',
    'T7',
    'T8',
    'C',
    'b',
  ]);
  const zero = render(report(collect(writeDir([asst('a', [use('t', 'Bash', { command: 'ls' })]), res('t', 'abc')]))));
  expect(zero).toMatch(/^0% Bash ls \(1 results, 0 KB\)$/m);
});
