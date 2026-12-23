// The cost of counted calls: sums per role and model, the cost table and the total (spec tokens-per-model, "Cost at list
// price"). A call without a list price is counted apart and shown as `?`, never as zero.
import { callCost, PRICES_DATE, PRICES_SOURCE } from './token-prices.mjs';

/**
 * @typedef {{ input: number, cacheWrite: number, cacheRead: number, output: number, pricedCalls: number,
 *   unpricedCalls: number }} CostSum
 * @typedef {{ input: number | null, cacheWrite: number | null, cacheRead: number | null, output: number | null,
 *   total: number | null, unpricedCalls: number }} Cost
 * @typedef {{ roles: readonly { role: string, perModel: readonly { model: string, cost: Cost }[] }[],
 *   cost: Cost & { unpricedModels: readonly string[] } }} CostReport
 */

/** @returns {CostSum} */
export function newCost() {
  return { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, pricedCalls: 0, unpricedCalls: 0 };
}

/** Adds one call. @param {CostSum} sum @param {string} model @param {unknown} usage */
export function addCall(sum, model, usage) {
  const cost = callCost(model, usage);
  if (cost === null) {
    sum.unpricedCalls += 1;
    return;
  }
  sum.pricedCalls += 1;
  sum.input += cost.input;
  sum.cacheWrite += cost.cacheWrite;
  sum.cacheRead += cost.cacheRead;
  sum.output += cost.output;
}

/** Dollars to 6 decimals. @param {number} n */
function round(n) {
  return Math.round(n * 1e6) / 1e6;
}

/** The reported form of a sum. @param {CostSum} sum @returns {Cost} */
export function costOf(sum) {
  const { unpricedCalls } = sum;
  if (sum.pricedCalls === 0 && unpricedCalls > 0)
    return { input: null, cacheWrite: null, cacheRead: null, output: null, total: null, unpricedCalls };
  return {
    input: round(sum.input),
    cacheWrite: round(sum.cacheWrite),
    cacheRead: round(sum.cacheRead),
    output: round(sum.output),
    total: round(sum.input + sum.cacheWrite + sum.cacheRead + sum.output),
    unpricedCalls,
  };
}

/** The cost over all roles and models. @param {readonly (readonly [string, CostSum])[]} entries model and its sum */
export function totalCost(entries) {
  const all = newCost();
  for (const [, sum] of entries) {
    all.input += sum.input;
    all.cacheWrite += sum.cacheWrite;
    all.cacheRead += sum.cacheRead;
    all.output += sum.output;
    all.pricedCalls += sum.pricedCalls;
    all.unpricedCalls += sum.unpricedCalls;
  }
  const unpriced = entries.filter(([, sum]) => sum.unpricedCalls > 0).map(([model]) => model);
  return {
    ...costOf(all),
    unpricedModels: [...new Set(unpriced)].sort((a, b) => (a < b ? -1 : 1)),
    pricesDate: PRICES_DATE,
    pricesSource: PRICES_SOURCE,
  };
}

/** @param {number | null} n */
function dollars(n) {
  return n === null ? '?' : `$${n.toFixed(2)}`;
}

/** The total of a row; `+ ?` when some of its calls have no list price. @param {Cost} cost */
function totalText(cost) {
  return `${dollars(cost.total)}${cost.total !== null && cost.unpricedCalls > 0 ? ' + ?' : ''}`;
}

/** The line above the cost table. */
export function costHeading() {
  return `Cost per model in dollars, at list price of ${PRICES_DATE} (${PRICES_SOURCE}):`;
}

/** Header, separator, one row per role and model and a row with the sums. @param {CostReport} data */
export function costTable(data) {
  const row = (/** @type {string} */ role, /** @type {string} */ model, /** @type {Cost} */ c) =>
    `| ${role} | ${model} | ${dollars(c.input)} | ${dollars(c.cacheWrite)} | ${dollars(c.cacheRead)} | ${dollars(c.output)} | ${totalText(c)} |`;
  const rows = data.roles.flatMap((r) => r.perModel.map((m) => row(r.role, m.model, m.cost)));
  return [
    '| Role | Model | Input | Cache write | Cache read | Output | Total |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    ...(rows.length === 0 ? [] : [row('all', 'all', data.cost)]),
  ];
}

/** The cost in the total line. @param {CostReport} data */
export function costText({ cost }) {
  const text = `${totalText(cost)} at list price`;
  if (cost.unpricedCalls === 0) return text;
  const calls = `${String(cost.unpricedCalls)} call${cost.unpricedCalls === 1 ? '' : 's'}`;
  return `${text} (${calls} without a list price: ${cost.unpricedModels.join(', ')})`;
}
