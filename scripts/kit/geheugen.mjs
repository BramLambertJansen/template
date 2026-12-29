// One limit for local load (little memory or high CPU load): gate:fast (scripts/kit/gate-fast.mjs) then runs lint and
// tests one after another, Playwright (playwright.config.ts) then with one worker and Vitest (vitest.config.ts) with at
// most two, or one with tight memory and high load. Only the planning changes, never which check runs. The measurement
// happens once, at the start; load that arises later switches nothing any more (lesson #1000).
import os from 'node:os';

const GIB = 1024 ** 3;

/**
 * The fixed pair of the `memoryEnv` concept (Dutch name, English name). This file goes to the starter and imports no
 * factory code, so the pair is held here; test/scripts/geheugen-pair.test.ts keeps it equal to the word table.
 * @type {readonly [string, string]}
 */
export const MEMORY_ENV_PAIR = ['GATE_WEINIG_GEHEUGEN', 'GATE_LOW_MEMORY'];

/**
 * The host override from the environment, under `GATE_WEINIG_GEHEUGEN` or `GATE_LOW_MEMORY` (spec
 * english-conversion-expand, AC-44); an empty value counts as unset; both names set throws the D23 error, so the
 * command that plans stops.
 * @returns {string | undefined}
 */
function hostOverride() {
  const env = process.env;
  const [dutch, english] = MEMORY_ENV_PAIR;
  const dutchValue = env[dutch] === '' ? undefined : env[dutch];
  const englishValue = env[english] === '' ? undefined : env[english];
  if (dutchValue !== undefined && englishValue !== undefined) {
    throw new Error(`environment: "${dutch}" and "${english}" both set`);
  }
  return dutchValue ?? englishValue;
}

/** @typedef {{ override?: string, total?: number, available?: number, platform?: string, last?: number, cpus?: number }} Measurement */

/**
 * Tight memory: less than 6 GiB available. On macOS libuv counts only free pages (no inactive or cache), so
 * `availableMemory()` is structurally low there; there a total of at most 8 GiB counts as tight. Elsewhere no total
 * limit: a CI runner with 8 GB stays parallel.
 * @param {Measurement} [measurement]
 */
export function memoryTight({
  total = os.totalmem(),
  available = process.availableMemory(),
  platform = process.platform,
} = {}) {
  return platform === 'darwin' ? total <= 8 * GIB : available < 6 * GIB;
}

/**
 * High CPU load: a loadavg over 1 minute of at least the number of cores, for example from a second session (lesson
 * #1000). It is an average that lags behind. On Windows loadavg is always 0, there the load is never high.
 * @param {Measurement} [measurement]
 */
export function highLoad({ last = os.loadavg()[0] ?? 0, cpus = os.availableParallelism() } = {}) {
  return last >= cpus;
}

/**
 * Limited planning? `GATE_WEINIG_GEHEUGEN=1|0` (or `GATE_LOW_MEMORY`) decides for the host; otherwise tight memory or high
 * CPU load. The name is older than the load check.
 * @param {Measurement} [measurement]
 */
export function littleMemory(measurement = {}) {
  const { override = hostOverride() } = measurement;
  if (override === '1') return true;
  if (override === '0') return false;
  return memoryTight(measurement) || highLoad(measurement);
}

/**
 * Tight memory and high load: then Vitest runs with one worker. `GATE_WEINIG_GEHEUGEN=0` (or `GATE_LOW_MEMORY=0`) turns it
 * off; `1` alone does not make it true.
 * @param {Measurement} [measurement]
 */
export function tightAndLoaded(measurement = {}) {
  const { override = hostOverride() } = measurement;
  if (override === '0') return false;
  return memoryTight(measurement) && highLoad(measurement);
}

/**
 * The number of Vitest workers: at most four, with a limited planning at most two, with tight memory and high load one,
 * at least one. With four workers web tests ran into their limit of 5 s with less than 6 GiB free, while on their own
 * they passed in 1,4 s (lesson #866).
 * @param {{ limited: boolean, cpus: number, tightAndLoaded?: boolean }} options
 * @returns {number}
 */
export function vitestWorkers({ limited, cpus, tightAndLoaded: andLoaded = false }) {
  if (andLoaded) return 1;
  return Math.max(1, Math.min(limited ? 2 : 4, cpus));
}
