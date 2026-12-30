import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { collect, main, render, report } from '../../scripts/kit/metrics-tokens.mjs';

// scripts/kit/metrics-tokens.mjs (`pnpm metrics:tokens`): tokens per role and model (spec tokens-per-model).

type Row = { model: string; calls: number; inputAndCacheCreation: number; cacheRead: number; output: number };

function line(id: string, tokens: readonly [number, number, number, number], model?: string): string {
  const [input, creation, read, output] = tokens;
  const usage = {
    input_tokens: input,
    cache_creation_input_tokens: creation,
    cache_read_input_tokens: read,
    output_tokens: output,
  };
  return JSON.stringify({
    type: 'assistant',
    message: { id, ...(model === undefined ? {} : { model }), usage, content: [] },
  });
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
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-model-'));
  dirs.push(dir);
  return dir;
}

const MAIN_LINES = [
  line('b1', [1_000_000, 100_000, 2_000_000, 3_000], 'model-b'),
  line('a1', [2_000_000, 200_000, 4_000_000, 5_000], 'model-a'),
  line('a1', [9_000_000, 9_000_000, 9_000_000, 9_000_000], 'model-z'),
  line('s1', [9_000_000, 9_000_000, 9_000_000, 9_000_000], '<synthetic>'),
  line('u1', [3_000_000, 300_000, 6_000_000, 7_000]),
  line('a2', [4_000_000, 400_000, 8_000_000, 9_000], 'model-a'),
];

function mainOnly(): string {
  const dir = temp();
  write(path.join(dir, 's1.jsonl'), MAIN_LINES.join('\n'));
  return dir;
}

function agent(dir: string, id: string, spec: { role: string; lines: string[] }): void {
  const sub = path.join(dir, 's1', 'subagents');
  write(path.join(sub, `agent-${id}.jsonl`), spec.lines.join('\n'));
  write(path.join(sub, `agent-${id}.meta.json`), JSON.stringify({ agentType: spec.role }));
}

function fixture(): string {
  const dir = mainOnly();
  agent(dir, 'd', { role: 'developer', lines: [line('d1', [5_000_000, 500_000, 10_000_000, 11_000], 'model-b')] });
  agent(dir, 'r', {
    role: 'reviewer',
    lines: [
      line('r1', [7_000_000, 700_000, 14_000_000, 13_000], 'model-b'),
      line('r2', [8_000_000, 800_000, 16_000_000, 15_000], 'Model-C'),
    ],
  });
  return dir;
}

function perModel(dir: string, role: string): readonly Row[] | undefined {
  return unsafeCast<{ roles: { role: string; perModel: Row[] }[] }>(report(collect(dir)), 'report shape')
    .roles.find((r) => r.role === role)
    ?.perModel.map(({ model, calls, inputAndCacheCreation, cacheRead, output }) => ({
      model,
      calls,
      inputAndCacheCreation,
      cacheRead,
      output,
    }));
}

const MAIN_ROWS: Row[] = [
  { model: 'model-a', calls: 2, inputAndCacheCreation: 6_600_000, cacheRead: 12_000_000, output: 14_000 },
  { model: 'model-b', calls: 1, inputAndCacheCreation: 1_100_000, cacheRead: 2_000_000, output: 3_000 },
  { model: 'unknown', calls: 1, inputAndCacheCreation: 3_300_000, cacheRead: 6_000_000, output: 7_000 },
];

test('tokens-per-model/AC-1: main perModel is ordered by calls then code unit, dedups ids and skips synthetic', () => {
  const dir = mainOnly();
  expect(perModel(dir, 'main')).toStrictEqual(MAIN_ROWS);
  const mainRole = report(collect(dir)).roles.find((r) => r.role === 'main');
  expect(mainRole?.calls).toBe(4);
  expect(mainRole?.inputAndCacheCreation).toBe(11_000_000);
  expect(mainRole?.cacheRead).toBe(20_000_000);
  expect(mainRole?.output).toBe(24_000);
  expect(mainRole?.models).toStrictEqual(['model-b', 'model-a', 'unknown']);
});

test('tokens-per-model/AC-2: each role has its own rows and ties sort by code unit', () => {
  const dir = fixture();
  expect(perModel(dir, 'developer')).toStrictEqual([
    { model: 'model-b', calls: 1, inputAndCacheCreation: 5_500_000, cacheRead: 10_000_000, output: 11_000 },
  ]);
  expect(perModel(dir, 'main')).toStrictEqual(MAIN_ROWS);
  expect(perModel(dir, 'reviewer')).toStrictEqual([
    { model: 'Model-C', calls: 1, inputAndCacheCreation: 8_800_000, cacheRead: 16_000_000, output: 15_000 },
    { model: 'model-b', calls: 1, inputAndCacheCreation: 7_700_000, cacheRead: 14_000_000, output: 13_000 },
  ]);
});

test('tokens-per-model/AC-3: text output has the per-model table after the role table', () => {
  const text = render(report(collect(fixture())));
  const lines = text.split('\n');
  const at = lines.indexOf('Tokens per model:');
  expect(at).toBeGreaterThan(1);
  expect(lines[at - 1]).toBe('');
  expect(lines[at - 2]?.startsWith('| developer |')).toBe(true);
  expect(lines.slice(at, at + 11)).toStrictEqual([
    'Tokens per model:',
    '| Role | Model | Calls | Input+create | Cache read | Output |',
    '|---|---|---|---|---|---|',
    '| reviewer | Model-C | 1 | 8.80M | 16.00M | 15K |',
    '| reviewer | model-b | 1 | 7.70M | 14.00M | 13K |',
    '| main | model-a | 2 | 6.60M | 12.00M | 14K |',
    '| main | model-b | 1 | 1.10M | 2.00M | 3K |',
    '| main | unknown | 1 | 3.30M | 6.00M | 7K |',
    '| developer | model-b | 1 | 5.50M | 10.00M | 11K |',
    '',
    lines[at + 10],
  ]);
  // CHANGED (owner decision 23 December 2026): the cost table follows the token table; it is no longer forbidden.
  expect(lines[at + 10]?.startsWith('Cost per model in dollars')).toBe(true);
});

test('tokens-per-model/AC-4: JSON roles hold perModel right after models with exact row keys', () => {
  let out = '';
  main([fixture(), '--json'], { out: (t) => (out += t) });
  const data = unsafeCast<{ roles: Record<string, unknown>[] }>(JSON.parse(out), 'JSON output of the script');
  expect(data.roles.length).toBe(3);
  for (const role of data.roles) {
    const keys = Object.keys(role);
    expect(keys.indexOf('perModel')).toBe(keys.indexOf('models') + 1);
    expect(keys.at(-1)).toBe('perModel');
    for (const row of unsafeCast<Row[]>(role.perModel, 'perModel rows')) {
      expect(Object.keys(row)).toStrictEqual([
        'model',
        'calls',
        'inputAndCacheCreation',
        'cacheRead',
        'output',
        'cost',
      ]);
    }
  }
});
