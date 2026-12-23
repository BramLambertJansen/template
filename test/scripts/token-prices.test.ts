import { describe, expect, test } from 'vitest';
import { callCost, LONG_PROMPT_PRICES, PRICES, PRICES_DATE, PRICES_SOURCE } from '../../scripts/kit/token-prices.mjs';

// scripts/kit/token-prices.mjs (spec tokens-per-model, AC-5): the list price of one call, per kind of token.

type Usage = Record<string, unknown>;

function usage(tokens: { input?: number; write?: number; read?: number; output?: number }, extra: Usage = {}): Usage {
  return {
    input_tokens: tokens.input ?? 0,
    cache_creation_input_tokens: tokens.write ?? 0,
    cache_read_input_tokens: tokens.read ?? 0,
    output_tokens: tokens.output ?? 0,
    ...extra,
  };
}

const split = (fiveMinutes: number, oneHour: number): Usage => ({
  cache_creation: { ephemeral_5m_input_tokens: fiveMinutes, ephemeral_1h_input_tokens: oneHour },
});

function total(model: string, used: Usage): number | null {
  const cost = callCost(model, used);
  return cost === null ? null : cost.input + cost.cacheWrite + cost.cacheRead + cost.output;
}

describe('tokens-per-model/AC-5 the list price of a call', () => {
  // Real calls of 23 December 2026: usage and total_cost_usd as `claude -p --output-format json` gave them.
  test.each([
    ['claude-sonnet-5-6', { input: 4, write: 35_263, read: 63_960, output: 66 }, 0.148116],
    ['claude-opus-5-6', { input: 4, write: 34_914, read: 63_611, output: 73 }, 0.2935102],
  ])('tokens-per-model/AC-5 %s costs what Claude Code reported', (model, tokens, reported) => {
    expect(total(model, usage(tokens, split(0, tokens.write)))).toBeCloseTo(reported, 9);
  });

  // Literal amounts from the price page: input, 5-minute write, 1-hour write, cache read, output per million tokens.
  test('tokens-per-model/AC-5 the prices in use are those of the price page', () => {
    expect(PRICES.get('claude-opus-5-6')).toStrictEqual([4, 5, 8, 0.2, 20]);
    expect(PRICES.get('claude-sonnet-5-6')).toStrictEqual([2, 2.5, 4, 0.1, 10]);
    expect(PRICES.get('claude-haiku-5-5')).toStrictEqual([0.1, 0.125, 0.2, 0.01, 0.5]);
    expect(LONG_PROMPT_PRICES.get('claude-haiku-5-5')).toStrictEqual([0.5, 0.625, 1, 0.05, 2.5]);
  });

  test.each([...PRICES, ...LONG_PROMPT_PRICES])(
    'tokens-per-model/AC-5 %s keeps the cache write ratios',
    (_m, prices) => {
      const [input, write5m, write1h, read, output] = prices;
      expect(write5m).toBeCloseTo(input * 1.25, 9);
      expect(write1h).toBeCloseTo(input * 2, 9);
      expect(read).toBeLessThanOrEqual(input * 0.1);
      expect(output).toBeCloseTo(input * 5, 9);
    },
  );

  test('tokens-per-model/AC-5 each kind of token has its own price', () => {
    const million = 1_000_000;
    const cost = callCost(
      'claude-opus-5-6',
      usage({ input: million, write: 2 * million, read: million, output: million }, split(million, million)),
    );
    expect(cost).toStrictEqual({ input: 4, cacheWrite: 13, cacheRead: 0.2, output: 20 });
  });

  test('tokens-per-model/AC-5 a cache write outside the split counts at the 5-minute price', () => {
    expect(callCost('claude-opus-5-6', usage({ write: 1_000_000 }))?.cacheWrite).toBe(5);
    expect(callCost('claude-opus-5-6', usage({ write: 2_000_000 }, split(0, 1_000_000)))?.cacheWrite).toBe(13);
  });

  test('tokens-per-model/AC-5 a date suffix on the model is ignored', () => {
    expect(total('claude-haiku-4-5-20251001', usage({ output: 1_000_000 }))).toBe(5);
  });

  test('tokens-per-model/AC-5 Haiku 5.5 costs more per token for a prompt over 100,000 tokens', () => {
    const prompt = (input: number): Usage => usage({ input, write: 30_000, read: 60_000, output: 1000 });
    expect(total('claude-haiku-5-5', prompt(10_000))).toBeCloseTo(0.001 + 0.00375 + 0.0006 + 0.0005, 12);
    expect(total('claude-haiku-5-5', prompt(10_001))).toBeCloseTo(0.0050005 + 0.01875 + 0.003 + 0.0025, 12);
  });

  test.each([
    ['a model outside the table', 'model-x', {}],
    ['a property name of an object', 'constructor', {}],
    ['fast mode', 'claude-opus-5-6', { speed: 'fast' }],
    ['US-only inference', 'claude-opus-5-6', { inference_geo: 'us' }],
  ])('tokens-per-model/AC-5 %s has no list price', (_name, model, extra) => {
    expect(callCost(model, usage({ input: 1 }, extra))).toBeNull();
  });

  test('tokens-per-model/AC-5 standard speed and global inference have the list price', () => {
    const used = usage({ input: 1_000_000 }, { speed: 'standard', inference_geo: 'global' });
    expect(total('claude-opus-5-6', used)).toBe(4);
  });

  test('tokens-per-model/AC-5 the prices carry their source and date', () => {
    expect(PRICES_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(PRICES_DATE))).toBe(false);
    expect(new URL(PRICES_SOURCE).hostname).toBe('platform.claude.com');
  });
});
