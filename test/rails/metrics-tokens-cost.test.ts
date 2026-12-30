import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { collect, main, render, report } from '../../scripts/kit/metrics-tokens.mjs';
import { PRICES_DATE, PRICES_SOURCE } from '../../scripts/kit/token-prices.mjs';

// `pnpm metrics:tokens`: the cost at list price per role and model (spec tokens-per-model, AC-6).

const OPUS = 'claude-opus-5-6';
const SONNET = 'claude-sonnet-5-6';

function line(id: string, model: string, usage: Record<string, unknown>): string {
  return JSON.stringify({ type: 'assistant', message: { id, model, usage, content: [] } });
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-cost-'));
  dirs.push(dir);
  return dir;
}

const OPUS_USAGE = {
  input_tokens: 1_000_000,
  cache_creation_input_tokens: 600_000,
  cache_creation: { ephemeral_5m_input_tokens: 100_000, ephemeral_1h_input_tokens: 500_000 },
  cache_read_input_tokens: 10_000_000,
  output_tokens: 100_000,
};

function fixture(): string {
  const dir = temp();
  const sub = path.join(dir, 's1', 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(
    path.join(dir, 's1.jsonl'),
    [
      line('o1', OPUS, OPUS_USAGE),
      line('o1', OPUS, OPUS_USAGE),
      line('n1', SONNET, {
        input_tokens: 500_000,
        cache_creation_input_tokens: 400_000,
        cache_read_input_tokens: 3_000_000,
        output_tokens: 20_000,
      }),
      line('x1', 'model-x', { input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, output_tokens: 1_000_000 }),
    ].join('\n'),
  );
  const small = { input_tokens: 100_000, cache_read_input_tokens: 1_000_000, output_tokens: 10_000 };
  writeFileSync(
    path.join(sub, 'agent-d.jsonl'),
    [line('d1', SONNET, small), line('d2', SONNET, { ...small, speed: 'fast' })].join('\n'),
  );
  writeFileSync(path.join(sub, 'agent-d.meta.json'), JSON.stringify({ agentType: 'developer' }));
  return dir;
}

const HEADER = [
  `Cost per model in dollars, at list price of ${PRICES_DATE} (${PRICES_SOURCE}):`,
  '| Role | Model | Input | Cache write | Cache read | Output | Total |',
  '|---|---|---|---|---|---|---|',
];

/** The lines from the cost heading up to and including the total line. */
function costLines(text: string): string[] {
  const lines = text.split('\n');
  const at = lines.indexOf(HEADER[0] ?? '');
  expect(at).toBeGreaterThan(0);
  expect(lines[at - 1]).toBe('');
  return lines.slice(at, lines.findIndex((l) => l.startsWith('Total tokens')) + 1);
}

test('tokens-per-model/AC-6: the cost table, its sum row and the total line', () => {
  expect(costLines(render(report(collect(fixture()))))).toStrictEqual([
    ...HEADER,
    `| main | ${OPUS} | $4.00 | $4.50 | $2.00 | $2.00 | $12.50 |`,
    `| main | ${SONNET} | $1.00 | $1.00 | $0.30 | $0.20 | $2.50 |`,
    '| main | model-x | ? | ? | ? | ? | ? |',
    `| developer | ${SONNET} | $0.20 | $0.00 | $0.10 | $0.10 | $0.40 + ? |`,
    '| all | all | $5.20 | $5.50 | $2.40 | $2.30 | $15.40 + ? |',
    '',
    `Total tokens 20.84M; cost $15.40 + ? at list price (2 calls without a list price: ${SONNET}, model-x); cache-read share of input 81.2%`,
  ]);
});

test('tokens-per-model/AC-6: JSON holds the cost per row and in total', () => {
  let out = '';
  main([fixture(), '--json'], { out: (t) => (out += t) });
  const data = unsafeCast<ReturnType<typeof report>>(JSON.parse(out), 'JSON output of the script');
  expect(data.roles.flatMap((r) => r.perModel.map((m) => m.cost))).toStrictEqual([
    { input: 4, cacheWrite: 4.5, cacheRead: 2, output: 2, total: 12.5, unpricedCalls: 0 },
    { input: 1, cacheWrite: 1, cacheRead: 0.3, output: 0.2, total: 2.5, unpricedCalls: 0 },
    { input: null, cacheWrite: null, cacheRead: null, output: null, total: null, unpricedCalls: 1 },
    { input: 0.2, cacheWrite: 0, cacheRead: 0.1, output: 0.1, total: 0.4, unpricedCalls: 1 },
  ]);
  expect(data.cost).toStrictEqual({
    input: 5.2,
    cacheWrite: 5.5,
    cacheRead: 2.4,
    output: 2.3,
    total: 15.4,
    unpricedCalls: 2,
    unpricedModels: [SONNET, 'model-x'],
    pricesDate: PRICES_DATE,
    pricesSource: PRICES_SOURCE,
  });
});

test('tokens-per-model/AC-6: without any call only the header and a zero cost', () => {
  expect(costLines(render(report(collect(temp()))))).toStrictEqual([
    ...HEADER,
    '',
    'Total tokens 0.00M; cost $0.00 at list price; cache-read share of input 0%',
  ]);
});

test('tokens-per-model/AC-6: only calls without a list price give no amount at all', () => {
  const dir = temp();
  writeFileSync(path.join(dir, 's1.jsonl'), line('x1', 'model-x', { input_tokens: 10 }));
  const lines = costLines(render(report(collect(dir))));
  expect(lines[4]).toBe('| all | all | ? | ? | ? | ? | ? |');
  expect(lines.at(-1)).toContain('; cost ? at list price (1 call without a list price: model-x);');
});

test('tokens-per-model/AC-6: a model without a list price in two roles is named once', () => {
  const dir = temp();
  const sub = path.join(dir, 's1', 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(path.join(dir, 's1.jsonl'), line('x1', 'model-x', { input_tokens: 10 }));
  writeFileSync(path.join(sub, 'agent-d.jsonl'), line('x2', 'model-x', { input_tokens: 10 }));
  expect(report(collect(dir)).cost.unpricedModels).toStrictEqual(['model-x']);
});
