// gate:fast (framework §4, ADR 0045): runs the fast gates from the registry (scripts/kit/gates.mjs) in three lanes:
// test:unit and lint (the two longest) each on their own, the rest one after another in the third. With little available
// memory the heavy gates share a queue; no check is skipped or called differently. Measured on 16 cores (2026-10-22):
// 92 s one after another, 71 s all at once (CPU pressure), 61 s in three lanes. Every gate is its own `pnpm <script>`
// with the same exit code as on its own; the output is buffered: on red first a header, then the output of the red gates
// and the list in registry order. Unlike the old &&-chain a red gate does not stop the others, so one round shows all
// errors.
// When test:unit is red, a block `Failing tests:` is in the header and at the end, so header or tail is enough (lesson
// #957, #1000).
// In CI the suite runs in three parts side by side (`--deel`, ADR 0076, spec ci-in-delen): `checks` (everything except
// test:unit) and `test-1`/`test-2` (each half of test:unit via `vitest --shard`). Without `--deel` everything runs.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { stripVTControlCharacters } from 'node:util';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { gates } from './gates.mjs';
import { littleMemory } from './geheugen.mjs';

/** @typedef {{ script: string, code: number, output: string, seconds: number }} Result */
/** @typedef {{ scripts: readonly string[], args: Readonly<Record<string, readonly string[]>> }} Part */

/** Gates with a lane of their own; the rest share the last lane. */
const OWN_JOB = new Set(['test:unit', 'lint']);

/** The fast gates, in the order of the registry. */
export function fastGates() {
  return gates.filter((gate) => gate.fast).map((gate) => gate.script);
}

/** The parts of the fast suite in CI (ADR 0076 point 3); `check:new-resource` uses the same. */
export const PARTS = Object.freeze(['checks', 'test-1', 'test-2']);

/**
 * What a part runs: the scripts and the extra arguments per script. Null for an unknown part.
 * @param {string} name
 * @param {readonly string[]} [all] the fast gates
 * @returns {Part | null}
 */
export function part(name, all = fastGates()) {
  if (name === 'checks') return { scripts: all.filter((script) => script !== 'test:unit'), args: {} };
  const half = /^test-([12])$/.exec(name)?.[1];
  if (half === undefined || !all.includes('test:unit')) return null;
  return { scripts: ['test:unit'], args: { 'test:unit': [`--shard=${half}/2`] } };
}

/**
 * @param {readonly string[]} scripts
 * @returns {string[][]}
 */
export function jobs(scripts) {
  const own = scripts.filter((script) => OWN_JOB.has(script)).map((script) => [script]);
  const rest = scripts.filter((script) => !OWN_JOB.has(script));
  return [...own, ...(rest.length === 0 ? [] : [rest])];
}

/**
 * @param {string} script
 * @param {readonly string[]} [args]
 * @returns {Promise<Result>}
 */
function runScript(script, args = []) {
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn('pnpm', [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    /** @type {Buffer[]} */
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    const done = (/** @type {number} */ code) =>
      resolve({ script, code, output: Buffer.concat(chunks).toString(), seconds: (performance.now() - start) / 1000 });
    child.on('error', (error) => {
      chunks.push(Buffer.from(`${error.message}\n`));
      done(1);
    });
    child.on('close', (code) => done(code ?? 1));
  });
}

/**
 * The output lines that start with `⚠ ` (tests-naar-vermogen AC-8): a green gate shows nothing else, but these it shows.
 * @param {string} output
 * @returns {string[]}
 */
function warnings(output) {
  return output.split(/\r?\n/).filter((line) => line.startsWith('⚠ '));
}

/**
 * Runs the lanes at the same time, each lane one after another, and prints the results in the order of `scripts`. With
 * an object it runs a part and the closing line names that part.
 * @param {readonly string[] | { scripts: readonly string[], name: string }} choice
 * @param {(script: string) => Promise<Result>} run
 * @param {(text: string) => void} write
 */
export async function gateFast(choice, run = runScript, write = (text) => process.stdout.write(text)) {
  const { scripts, name } = 'name' in choice ? choice : { scripts: choice, name: 'gate:fast' };
  /** @type {Map<string, Promise<Result>>} */
  const running = new Map();
  for (const job of jobs(scripts)) {
    let previous = Promise.resolve();
    for (const script of job) {
      const result = previous.then(() => run(script));
      running.set(script, result);
      previous = result.then(() => undefined);
    }
  }
  /** @type {Result[]} */
  const results = [];
  for (const script of scripts) {
    const result = await running.get(script);
    if (result !== undefined) results.push(result);
  }
  return report(results, name, write);
}

/**
 * Prints the results and returns the exit code: on red first a header (summary and failing tests), then the output of the
 * red gates, the ⚠ lines of the green ones, the list and the summary. So a truncated output shows in the header, and a
 * short tail in the closing part, which gates are red.
 * @param {readonly Result[]} results
 * @param {string} name
 * @param {(text: string) => void} write
 */
function report(results, name, write) {
  const red = results.filter((result) => result.code !== 0);
  const green = results.filter((result) => result.code === 0);
  const summary = `✗ ${name} red: ${red.map(({ script }) => script).join(', ')}\n`;
  const tests = failingTests(red.find(({ script }) => script === 'test:unit')?.output ?? '');
  const testBlock = tests.length > 0 ? `Failing tests:\n${tests.join('\n')}\n` : '';
  // Header on red (lesson #1000): an output that is cut off halfway (pre-push in the cloud) still shows which gates and
  // tests are red. The closing part below stays for whoever reads only the tail.
  if (red.length > 0) write(`${summary}${testBlock}`);
  for (const { script, output } of red) write(`── ${script} ──\n${output}${output.endsWith('\n') ? '' : '\n'}`);
  // The ⚠ lines of a red gate are already in its output above.
  for (const line of green.flatMap(({ output }) => warnings(output))) write(`${line}\n`);
  for (const { script, code, seconds } of results)
    write(`${code === 0 ? '✓' : '✗'} ${script} (${seconds.toFixed(1)} s)\n`);
  write(red.length === 0 ? `✓ ${name} green\n` : summary);
  write(testBlock);
  return red.length === 0 ? 0 : 1;
}

/** How many failing tests the closing block names at most. */
const MAX_FAILING_TESTS = 20;

/**
 * The failing tests from the vitest output of test:unit (lesson #957): every `FAIL` line without `FAIL`, project marker
 * and leading whitespace, deduplicated, in order, at most MAX_FAILING_TESTS and then `… en <n> meer`.
 * @param {string} output
 * @returns {string[]}
 */
function failingTests(output) {
  /** @type {Set<string>} */
  const names = new Set();
  // Without ANSI colour codes: vitest colours its output when the environment allows it (e.g. FORCE_COLOR in CI).
  for (const line of stripVTControlCharacters(output).split(/\r?\n/)) {
    const name = /^\s*FAIL\s+(?:\|[^|]*\|\s*)?(.+?)\s*$/.exec(line)?.[1];
    if (name !== undefined) names.add(name);
  }
  const list = [...names];
  if (list.length <= MAX_FAILING_TESTS) return list;
  return [...list.slice(0, MAX_FAILING_TESTS), `… en ${String(list.length - MAX_FAILING_TESTS)} meer`];
}

/** @param {(script: string) => Promise<Result>} run */
export function limitHeavyJobs(run) {
  let previous = Promise.resolve();
  return (/** @type {string} */ script) => {
    if (!OWN_JOB.has(script)) return run(script);
    const result = previous.then(() => run(script));
    previous = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

/**
 * `--deel <naam>` (or `--shard <naam>`, AC-19) from the arguments; null without a part choice. Both names together throw
 * an Error (AC-35); `script` is the file name in that message.
 * @param {readonly string[]} argv
 * @param {string} [script]
 * @returns {{ name: string, part: Part | null } | null}
 */
export function partFromArgs(argv, script = 'gate-fast.mjs') {
  const args = dutchFlags(script, argv, ['gateFastFlags']);
  const spot = args.indexOf('--deel');
  if (spot === -1) return null;
  const name = args[spot + 1] ?? '';
  return { name, part: part(name) };
}

/**
 * `partFromArgs` for the CLI: both names of `--deel` stop with exit code 1 and the message (AC-35).
 * @param {readonly string[]} argv
 */
function partChoice(argv) {
  try {
    return partFromArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (import.meta.main) {
  // The part choice first: an unknown part stops without other output (ci-in-delen AC-4), also with little memory.
  const choice = partChoice(process.argv.slice(2));
  if (choice !== null && choice.part === null) {
    console.error(
      `✗ gate:fast: unknown shard ${choice.name}; pick ${PARTS.join(', ').replace(/, (?=[^,]*$)/, ' or ')}`,
    );
    process.exit(1);
  }
  // During this hardening: an ESLint process of 1,8 GiB next to the tests on a shared 8-GiB host filled the swap too.
  // Leave room for the third lane and other processes; also under high CPU load (lesson #1000). This limit
  // (scripts/kit/geheugen.mjs) changes only the planning.
  const limited = littleMemory();
  if (limited)
    console.info(
      'gate:fast: little memory or high CPU load (scripts/kit/geheugen.mjs); lint and tests run one after the other',
    );
  const args = choice?.part?.args ?? {};
  const run = (/** @type {string} */ script) => runScript(script, args[script] ?? []);
  const scripts = choice?.part?.scripts ?? fastGates();
  process.exitCode = await gateFast(
    choice === null ? scripts : { scripts, name: `gate:fast (${choice.name})` },
    limited ? limitHeavyJobs(run) : run,
  );
}
