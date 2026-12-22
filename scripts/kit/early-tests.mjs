// The early CI job (spec early-tests): runs only the new and changed tests of a PR, and sets the failures that wait for
// the implementation (501 NOT_IMPLEMENTED) apart from the real ones. Not a required check: gate:fast and gate:slow
// still run everything.
//   pnpm exec node scripts/kit/early-tests.mjs unit   on the CI runner, projects unit and web
//   pnpm exec node scripts/kit/early-tests.mjs db     starts scripts/runner.sh early (pgTAP, then `int` in the container)
//   node scripts/kit/early-tests.mjs int    inside the container; reads EARLY_TESTS: all, none or one file per line
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { createVitest, startVitest } from 'vitest/node';
import { vergelijkingsbasis } from './basis.mjs';

/** @typedef {'all' | string[]} Files */
/** @typedef {{ unit: Files, int: Files, pgtap: boolean, unlinked: string[] }} Selection */
/** @typedef {{ message?: string, diff?: string }} Failure */
/** @typedef {'waiting' | 'refusal' | 'real'} Verdict */

const TEST_PATH = /^(?:test|db\/tests)\/|\.test\.tsx?$|(?:^|\/)testing\.tsx?$|\.test-helper\.ts$/;
const PGTAP = /^db\/tests\//;
const NOT_BUILT = /\bNOT_IMPLEMENTED\b/;
// A bare 501 is a status only where the test expected a status; otherwise it can be an amount or a count.
const STATUS = /\b[2-4]\d\d\b/;
// What a guard answers before the handler runs. A 501 in its place can mean that the guard let the request through.
const REFUSAL =
  /\b(?:400|401|403|413|429|VALIDATION|UNAUTHENTICATED|FORBIDDEN|MFA_REQUIRED|CSRF_REJECTED|PAYLOAD_TOO_LARGE|RATE_LIMITED)\b/;

/** The changed paths that count as a test or test helper. @param {readonly string[]} paths */
export function testPaths(paths) {
  return paths.filter((p) => TEST_PATH.test(p) && (!p.endsWith('.md') || p.includes('/fixtures/')));
}

/**
 * From changed test paths to the test files to run. Whatever cannot be linked to a test selects everything.
 * @param {string} root @param {readonly string[]} paths
 * @returns {Promise<Selection>}
 */
export async function selectTests(root, paths) {
  const sources = testPaths(paths).filter((p) => !PGTAP.test(p));
  const pgtap = paths.some((p) => PGTAP.test(p));
  if (sources.length === 0) return { unit: [], int: [], pgtap, unlinked: [] };
  /** @type {Map<string, Set<string>>} file per project group */
  const chosen = new Map([
    ['unit', new Set()],
    ['int', new Set()],
  ]);
  /** @type {string[]} */
  const unlinked = [];
  const vitest = await createVitest('test', { root, watch: false, run: true, related: [] });
  try {
    const all = await vitest.globTestSpecifications();
    for (const source of sources) {
      const file = path.join(root, source);
      let specs = all.filter((spec) => spec.moduleId === file);
      if (specs.length === 0) {
        vitest.config.related = [file];
        specs = await vitest.getRelevantTestSpecifications();
      }
      if (specs.length === 0 || source.startsWith('test/setup/')) unlinked.push(source);
      for (const { project, moduleId } of specs)
        chosen.get(project.name === 'int' ? 'int' : 'unit')?.add(path.relative(root, moduleId));
    }
  } finally {
    await vitest.close();
  }
  if (unlinked.length > 0) return { unit: 'all', int: 'all', pgtap, unlinked };
  const list = (/** @type {string} */ name) => [...(chosen.get(name) ?? [])].toSorted();
  return { unit: list('unit'), int: list('int'), pgtap, unlinked };
}

/**
 * The expected and received side of a Vitest diff. Three shapes: lines with `- ` and `+ ` under `- Expected` and
 * `+ Received`; `- Expected:` and `+ Received:` with the bare values below; and for two strings one line
 * `Expected: "a"` and one `Received: "b"`.
 * @param {string} diff
 * @returns {{ expected: string[], received: string[] }}
 */
function sides(diff) {
  /** @type {{ expected: string[], received: string[] }} */
  const out = { expected: [], received: [] };
  /** @type {'expected' | 'received' | null} */
  let bare = null;
  for (const line of stripVTControlCharacters(diff).split('\n')) {
    if (/^[-+] (?:Expected|Received)\s*$/.test(line)) continue;
    const header = /^(?:[-+] (?=\w+:\s*$))?(Expected|Received):(.*)$/.exec(line);
    if (header) bare = header[1] === 'Expected' ? 'expected' : 'received';
    const side =
      bare ?? { '-': /** @type {const} */ ('expected'), '+': /** @type {const} */ ('received') }[line[0] ?? ''];
    const text = header ? (header[2] ?? '') : line.slice(bare === null ? 1 : 0);
    // Brackets and commas alone say nothing about the value.
    if (side && /[^\s[\]{}(),]/.test(text)) out[side].push(text);
  }
  return out;
}

/** @param {Failure} error @returns {Verdict} */
function judgeOne({ message = '', diff }) {
  const text = stripVTControlCharacters(message);
  const { expected, received } = diff ? sides(diff) : { expected: [], received: [text] };
  const status = expected.some((line) => STATUS.test(line));
  const notBuilt = (/** @type {string} */ line) => NOT_BUILT.test(line) || (status && /\b501\b/.test(line));
  if (received.length === 0 || !received.every(notBuilt)) return 'real';
  return [...expected, ...received].some((line) => REFUSAL.test(line)) ? 'refusal' : 'waiting';
}

/** One verdict per test: it waits only when all its errors wait. @param {readonly Failure[]} errors @returns {Verdict} */
export function judge(errors) {
  const verdicts = errors.map((error) => judgeOne(error));
  if (verdicts.length === 0 || verdicts.includes('real')) return 'real';
  return verdicts.includes('refusal') ? 'refusal' : 'waiting';
}

/** @param {unknown} error */
const firstLine = (error) =>
  stripVTControlCharacters(error instanceof Object && 'message' in error ? String(error.message) : String(error)).split(
    '\n',
  )[0];

/** @typedef {Record<Verdict, string[]>} Report */

/** @param {import('vitest/node').TestModule} module @param {string} root @param {Report} report */
function readModule(module, root, report) {
  const file = path.relative(root, module.moduleId);
  const line = (/** @type {string} */ name, /** @type {readonly Failure[]} */ errors) =>
    `${file} > ${name}: ${firstLine(errors[0] ?? 'no error')}`;
  // A file that does not load and a failing beforeAll or afterAll are always real: no test ran behind
  // them. Vitest reports a beforeEach on its test, so that one is judged like the test itself.
  if (module.errors().length > 0) report.real.push(line('(file)', module.errors()));
  for (const suite of module.children.allSuites())
    if (suite.errors().length > 0) report.real.push(line(suite.fullName, suite.errors()));
  for (const test of module.children.allTests()) {
    const { state, errors } = test.result();
    if (state === 'failed') report[judge(errors)].push(line(test.fullName, errors));
    // In CI a skipped unit test is red (ADR 0088); a green verdict here must not hide that.
    if (state === 'skipped' && module.project.name !== 'int') report.real.push(`${file} > ${test.fullName}: skipped`);
  }
}

/** @param {Report} report @param {number} files @returns {string} */
function reportText(report, files) {
  const block = (/** @type {string} */ title, /** @type {string[]} */ lines) =>
    lines.length === 0 ? [] : [title, ...lines.map((line) => `  ${line}`)];
  const { real, refusal, waiting } = report;
  return [
    '',
    ...block(
      `… early-tests: ${String(waiting.length)} tests wait for the implementation (501 NOT_IMPLEMENTED)`,
      waiting,
    ),
    ...block(`✗ early-tests: ${String(real.length)} real failures`, real),
    ...block(`✗ early-tests: ${String(refusal.length)} tests expected a refusal and got 501`, refusal),
    ...(refusal.length > 0
      ? ['  the guard let the request through, or the handler still has to refuse it: check which']
      : []),
    ...(real.length + refusal.length === 0 ? [`✓ early-tests: no real failures in ${String(files)} test files`] : []),
    '',
  ].join('\n');
}

/**
 * Runs the files in the projects and prints the closing block.
 * @param {string} root @param {string[]} project @param {Files} files
 * @returns {Promise<number>} exit code
 */
async function run(root, project, files) {
  if (files.length === 0) {
    process.stdout.write(
      `✓ early-tests: no new or changed ${project.includes('int') ? 'integration' : 'unit'} tests\n`,
    );
    return 0;
  }
  const filters = files === 'all' ? [] : files;
  // The native loader: the container mounts the repo read-only (compose.yaml, service runner).
  const vitest = await startVitest('test', filters, { root, project, watch: false, run: true, configLoader: 'native' });
  const modules = vitest.state.getTestModules();
  /** @type {Report} */
  const report = { real: [], refusal: [], waiting: [] };
  for (const module of modules) readModule(module, root, report);
  for (const error of vitest.state.getUnhandledErrors()) report.real.push(`unhandled error: ${firstLine(error)}`);
  const ran = new Set(modules.map((module) => path.relative(root, module.moduleId)));
  for (const file of filters) if (!ran.has(file)) report.real.push(`${file}: selected but did not run`);
  if (ran.size === 0) report.real.push('no test file ran');
  await vitest.close();
  // Vitest sets this itself on a red test, but also when a teardown or a reporter fails.
  const red = report.real.length + report.refusal.length + report.waiting.length > 0;
  if (!red && process.exitCode) report.real.push(`Vitest ended with exit code ${String(process.exitCode)}, see above`);
  process.stdout.write(reportText(report, ran.size));
  return report.real.length + report.refusal.length > 0 ? 1 : 0;
}

/** The changed and new paths against the comparison base; throws when git cannot tell. @param {string} root */
function changedPaths(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (basis === null) throw new Error(fout ?? 'no base: the first commit has nothing to compare with');
  const args = ['diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', basis, 'HEAD'];
  const git = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (git.status !== 0) throw new Error(`git diff failed: ${git.error?.message ?? git.stderr.trim()}`);
  return git.stdout.split('\0').filter(Boolean);
}

/** @param {string} root @param {Selection} selection @returns {number} */
function startRunner(root, { int, pgtap }) {
  if (int.length === 0 && !pgtap) {
    process.stdout.write('✓ early-tests: no new or changed integration tests\n');
    return 0;
  }
  const list = int === 'all' ? 'all' : int.join('\n') || 'none';
  const runner = spawnSync('scripts/runner.sh', ['early'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, EARLY_TESTS: list },
  });
  if (runner.error) throw runner.error;
  return runner.status ?? 1;
}

/** @param {string} root */
async function inContainer(root) {
  const list = (process.env['EARLY_TESTS'] ?? '').split('\n').filter(Boolean);
  if (list.length === 0) throw new Error('EARLY_TESTS is empty: all, none or one file per line');
  if (list[0] === 'all') return run(root, ['int'], 'all');
  return run(root, ['int'], list[0] === 'none' ? [] : list);
}

/** @param {string | undefined} part @param {string} root @returns {Promise<number>} */
async function main(part, root) {
  if (part === 'int') return inContainer(root);
  if (part !== 'unit' && part !== 'db') {
    process.stderr.write('Usage: pnpm exec node scripts/kit/early-tests.mjs unit|db|int\n');
    return 2;
  }
  const selection = await selectTests(root, changedPaths(root));
  for (const file of selection.unlinked)
    process.stdout.write(`early-tests: cannot link ${file} to a test; running the whole suite\n`);
  return part === 'unit' ? run(root, ['unit', 'web'], selection.unit) : startRunner(root, selection);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    // Set last: Vitest sets exit code 1 itself on every red test, also on one that only waits.
    process.exitCode = await main(process.argv[2], process.cwd());
  } catch (error) {
    process.stderr.write(`✗ early-tests: ${firstLine(error) ?? ''}\n`);
    process.exitCode = 1;
  }
}
