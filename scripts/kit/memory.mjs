// One limit for local load (little memory or high CPU load): gate:fast (scripts/kit/gate-fast.mjs) then runs lint and
// tests one after another, Playwright (playwright.config.ts) then with one worker and Vitest (vitest.config.ts) with at
// most two, or one with tight memory and high load. Only the planning changes, never which check runs. The measurement
// happens once, at the start; load that arises later switches nothing any more (lesson #1000).
import os from 'node:os';

const GIB = 1024 ** 3;

/** The host override from the environment, `GATE_LOW_MEMORY`; an empty value counts as unset. @returns {string | undefined} */
function hostOverride() {
  const value = process.env['GATE_LOW_MEMORY'];
  return value === '' ? undefined : value;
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
 * Limited planning? `GATE_LOW_MEMORY=1|0` decides for the host; otherwise tight memory or high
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
 * Tight memory and high load: then Vitest runs with one worker. `GATE_LOW_MEMORY=0` turns it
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
