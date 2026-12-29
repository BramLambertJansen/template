// Quality trend over the last twenty merged PRs (ADR 0065 point 4, leesbudget/AC-7): `pnpm meting --trend`.
// Per measure the average over the newest ten against the ten before; only a real step is "let op: <maat> steeg"
// (`echteStap`, ADR 0070 point 2, meting-stuurt/AC-2). Measures:
// CI red (the runs of the head branch from the opening of the PR to its merge, via `gh api`, conclusion failure) and
// review rounds (local metrics data; without data "onbekend", never 0). A gh error gives "onbekend" for that PR. The PR list comes via REST
// (`gh api .../pulls?state=closed`), so it also works in cloud sessions.
// Fewer than twenty PRs: "too little data". Never measures more than twenty PRs; no exit code.
import { execFileSync } from 'node:child_process';
import { runsArgs } from './ci-runs.mjs';
import { fieldOf } from './veld.mjs';

const COUNT = 20;
const HALF = 10;

/** @typedef {number | 'onbekend'} Value */
/** @typedef {{ number: number, ciRed: Value, reviewRounds: Value }} Pr */
/** @typedef {{ gh: string, timeout: number }} GhOptions */

/** @type {readonly { key: 'ciRed' | 'reviewRounds', name: string }[]} */
const SIZES = [
  { key: 'ciRood', name: 'CI-rood' },
  { key: 'reviewrondes', name: 'reviewrondes' },
];

/** Average of the known values; without a known value "onbekend". @param {readonly Value[]} values @returns {Value} */
function average(values) {
  const known = values.filter((w) => typeof w === 'number');
  return known.length === 0 ? 'onbekend' : known.reduce((a, b) => a + b, 0) / known.length;
}

/** @param {Value} w */
function number(w) {
  return typeof w === 'number' ? String(Math.round(w * 100) / 100) : w;
}

/**
 * A real step up (meting-stuurt/AC-2): rounded to two decimals and compared in hundredths at least 0,5 higher and, with
 * a previous average above 0, also at least 25 % higher. Absolute and relative together ignore noise for small and large
 * averages.
 * @param {number} last @param {number} previous
 */
export function realStep(last, previous) {
  const now = Math.round(last * 100);
  const was = Math.round(previous * 100);
  return now - was >= 50 && (was <= 0 || now * 4 >= was * 5);
}

/**
 * The trend over the newest twenty PRs (newest first).
 * @param {readonly Pr[]} prs
 */
export function trend(prs) {
  const list = prs.slice(0, COUNT);
  const tooLittleData = list.length < COUNT;
  const sizes = Object.fromEntries(
    SIZES.map(({ key }) => {
      const last = average(list.slice(0, HALF).map((p) => p[key]));
      const previous = average(list.slice(HALF).map((p) => p[key]));
      const rose =
        !tooLittleData && typeof last === 'number' && typeof previous === 'number' && realStep(last, previous);
      return [key, { last, previous, rose }];
    }),
  );
  const messages = SIZES.filter(({ key }) => sizes[key]?.rose === true).map(
    ({ key, name }) =>
      `let op: ${name} rose: on average ${number(sizes[key]?.last ?? 'onbekend')} over the last ten merged PRs, ${number(sizes[key]?.previous ?? 'onbekend')} over the ten before`,
  );
  return { count: list.length, tooLittleData, sizes, messages };
}

/** JSON output of `<gh> <args>` (without a shell, with a timeout), or null on an error. @param {GhOptions} options @param {readonly string[]} args */
function gh({ gh: bin, timeout }, args) {
  try {
    /** @type {unknown} */
    const out = JSON.parse(execFileSync(bin, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] }));
    return out;
  } catch {
    return null;
  }
}

/**
 * Red runs of a PR: those on its branch from its opening to its merge, over the newest hundred.
 * @param {GhOptions} options @param {string} branch @param {{ from: string, to: string }} period @returns {Value}
 */
function ciRed(options, branch, period) {
  if (branch === '' || branch.startsWith('-') || period.from === '') return 'onbekend';
  const runs = gh(options, runsArgs(branch, 1, period));
  return Array.isArray(runs) ? runs.filter((r) => fieldOf(r, 'conclusion') === 'failure').length : 'onbekend';
}

/**
 * The newest twenty merged PRs with their measures; null when the list fails. Via REST (`gh api`), not `gh pr list`:
 * that goes via GraphQL and is refused in cloud sessions. One call fetches the hundred most recently updated closed
 * PRs, reduced with `--jq` to the fields that count (the full list is larger than the buffer of execFileSync); of
 * those the twenty newest merges count, sorted by `merged_at`. A merge updates `updated_at`; only when more than eighty
 * other closed PRs were updated after the twentieth merge (bulk labels, bots) do merges fall outside the window. With
 * fewer than twenty no further gh calls follow.
 * @param {GhOptions} options
 * @param {(branch: string) => Value} reviewRounds
 * @returns {Pr[] | null}
 */
export function prsFromGh(options, reviewRounds) {
  const list = gh(options, [
    'api',
    'repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100',
    '--jq',
    '[.[] | {number, head: {ref: .head.ref}, created_at, merged_at}]',
  ]);
  if (!Array.isArray(list)) return null;
  const prs = list
    .map((p) => ({
      number: Number(fieldOf(p, 'number')),
      branch: String(fieldOf(fieldOf(p, 'head'), 'ref') ?? ''),
      from: String(fieldOf(p, 'created_at') ?? ''),
      t: fieldOf(p, 'merged_at'),
    }))
    .filter(({ t }) => typeof t === 'string')
    .sort((a, b) => String(b.t).localeCompare(String(a.t)))
    .slice(0, COUNT);
  if (prs.length < COUNT) return prs.map(({ number }) => ({ number, ciRed: 'onbekend', reviewRounds: 'onbekend' }));
  return prs.map(({ number, branch, from, t }) => ({
    number,
    ciRed: ciRed(options, branch, { from: from, to: String(t) }),
    reviewRounds: reviewRounds(branch),
  }));
}

/** @param {ReturnType<typeof trend> | null} t */
export function trendText(t) {
  if (t === null) return 'meting --trend: the PR list via gh api gave no usable output; trend unknown\n';
  if (t.tooLittleData) return `too little data: ${String(t.count)} merged PRs, the trend needs ${String(COUNT)}\n`;
  const lines = SIZES.map(({ key, name }) => {
    const m = t.sizes[key];
    return `${name}: last ten ${number(m?.last ?? 'onbekend')}, ten before ${number(m?.previous ?? 'onbekend')}`;
  });
  return `${[`Trend over ${String(COUNT)} merged PRs (average per PR):`, ...lines, ...t.messages].join('\n')}\n`;
}
