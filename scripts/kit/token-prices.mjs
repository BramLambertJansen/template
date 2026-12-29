// List prices of Claude models and the cost of one call (spec tokens-per-model, "Cost at list price").
// A price change or a new model: read PRICES_SOURCE again, then change the table and PRICES_DATE together.
import { fieldOf } from './field.mjs';

export const PRICES_SOURCE = 'https://platform.claude.com/docs/en/about-claude/pricing';
/** The day the table was copied from PRICES_SOURCE. */
export const PRICES_DATE = '2026-12-23';

const MILLION = 1_000_000;
const LONG_PROMPT = 100_000;

/**
 * Dollars per million tokens: input, 5-minute cache write, 1-hour cache write, cache read, output.
 * @typedef {readonly [number, number, number, number, number]} Prices
 * @typedef {{ input: number, cacheWrite: number, cacheRead: number, output: number }} CallCost
 */

/** @type {ReadonlyMap<string, Prices>} */
export const PRICES = new Map([
  ['claude-fable-5-2', [8, 10, 16, 0.2, 40]],
  ['claude-fable-5-1', [10, 12.5, 20, 0.25, 50]],
  ['claude-fable-5', [10, 12.5, 20, 1, 50]],
  ['claude-opus-5-6', [4, 5, 8, 0.2, 20]],
  ['claude-opus-5-5', [4, 5, 8, 0.2, 20]],
  ['claude-opus-5', [5, 6.25, 10, 0.5, 25]],
  ['claude-opus-4-8', [5, 6.25, 10, 0.5, 25]],
  ['claude-opus-4-7', [5, 6.25, 10, 0.5, 25]],
  ['claude-opus-4-6', [5, 6.25, 10, 0.5, 25]],
  ['claude-sonnet-5-6', [2, 2.5, 4, 0.1, 10]],
  ['claude-sonnet-5-5', [2, 2.5, 4, 0.1, 10]],
  ['claude-sonnet-5', [2, 2.5, 4, 0.2, 10]],
  ['claude-sonnet-4-6', [3, 3.75, 6, 0.3, 15]],
  ['claude-haiku-5-5', [0.1, 0.125, 0.2, 0.01, 0.5]],
  ['claude-haiku-4-5', [1, 1.25, 2, 0.1, 5]],
]);

/** Prices of a call whose prompt is over LONG_PROMPT tokens. @type {ReadonlyMap<string, Prices>} */
export const LONG_PROMPT_PRICES = new Map([['claude-haiku-5-5', [0.5, 0.625, 1, 0.05, 2.5]]]);

/** @param {unknown} usage @param {string} key */
function tokens(usage, key) {
  const value = fieldOf(usage, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * The cost of one call in dollars, or null when it has no list price (unknown model, fast mode, US-only inference).
 * @param {string} model @param {unknown} usage the `usage` of the message
 * @returns {CallCost | null}
 */
export function callCost(model, usage) {
  if (fieldOf(usage, 'speed') === 'fast' || fieldOf(usage, 'inference_geo') === 'us') return null;
  const name = model.replace(/-\d{8}$/, '');
  const input = tokens(usage, 'input_tokens');
  const write = tokens(usage, 'cache_creation_input_tokens');
  const read = tokens(usage, 'cache_read_input_tokens');
  const long = input + write + read > LONG_PROMPT ? LONG_PROMPT_PRICES.get(name) : undefined;
  const prices = long ?? PRICES.get(name);
  if (prices === undefined) return null;
  const [inputPrice, write5m, write1h, readPrice, outputPrice] = prices;
  const oneHour = tokens(fieldOf(usage, 'cache_creation'), 'ephemeral_1h_input_tokens');
  return {
    input: (input * inputPrice) / MILLION,
    cacheWrite: ((write - oneHour) * write5m + oneHour * write1h) / MILLION,
    cacheRead: (read * readPrice) / MILLION,
    output: (tokens(usage, 'output_tokens') * outputPrice) / MILLION,
  };
}
