// gate:push (pre-push, R-CI-04): the fast gates of gate:fast, with the three slow ones scoped to what the branch
// changed against its base (scripts/kit/basis.mjs): Prettier and ESLint only on the changed files, Vitest only on the
// tests that import a changed file (`vitest related`) and on the by-path tests (scripts/kit/push-by-path.mjs). The other
// fast gates (typecheck, ratchet, the checks) run as in gate:fast. CI runs the whole gate:fast and stays the boundary;
// this only makes the push fast.
// Without a base, or when the branch changes a file that steers every check (configuration, the lint rules, the test
// setup, `.claude/`, the workflows), it runs the whole gate:fast instead.
// Known limit (owner decision 16 December 2026, ADR 0118): other tests that read a file by path, and a type-aware lint
// error in an unchanged importer, show up only in CI.
// As the pre-push hook (lefthook.yml sets GATE_PUSH_REFS) it also refuses a push whose checkout or outgoing ref is not,
// or no longer, the commit it checks (scripts/kit/push-drift.mjs, lesson #1517), and a push with skill, agent or hook
// files that differ from that commit (scripts/kit/push-old-files.mjs).
import { Buffer } from 'node:buffer';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { limitHeavyJobs, gateFast, fastGates } from './gate-fast.mjs';
import { comparisonBase } from './basis.mjs';
import { littleMemory } from './geheugen.mjs';
import { byPathTests } from './push-by-path.mjs';
import { guardPush } from './push-drift.mjs';

/** @typedef {{ script: string, code: number, output: string, seconds: number }} Result */
/** @typedef {{ changed: string[], existing: string[], added: string[] }} Diff changed = every path, existing = without deleted */
/** @typedef {{ complete: true, reason: string } | { complete: false, format: string[], lint: string[], related: string[] }} Plan */

/** Files that steer every check: a change to one of them runs the whole gate:fast. */
const AFFECTS_EVERYTHING = [
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^\.npmrc$/,
  /^eslint\.config\.js$/,
  /^eslint-suppressions\.json$/,
  /^vitest\.config\.ts$/,
  /^tsconfig[^/]*\.json$/,
  /^\.prettierrc\.json$/,
  /^\.prettierignore$/,
  /^\.editorconfig$/,
  /^\.dependency-cruiser\.mjs$/,
  /^lefthook\.yml$/,
  /^mise\.toml$/,
  /^rails\/eslint\//,
  /^test\/setup\//,
  /^test\/support\//,
  /^\.claude\//,
  /^\.github\/workflows\//,
  /^scripts\/kit\/(gate-fast|gate-push|format-check|basis)\.mjs$/,
  /^scripts\/kit\/gates\.mjs$/,
  /^scripts\/kit\/push-drift\.mjs$/,
  /^scripts\/kit\/push-old-files\.mjs$/,
  /^scripts\/kit\/push-by-path\.mjs$/,
];

const LINTABLE = /\.(ts|tsx|js|mjs|cjs)$/;

/** Above this many changed files the scoped command lines get long and the gain small: run the whole gate:fast. */
const MAX_FILES = 500;

/**
 * What gate:push runs for the changed files.
 * @param {Diff} diff
 * @param {ReturnType<typeof byPathTests>} byPath
 * @returns {Plan}
 */
export function plan(diff, byPath) {
  const changed = diff.changed;
  const touches = changed.find((path) => AFFECTS_EVERYTHING.some((pattern) => pattern.test(path)));
  if (touches !== undefined) return { complete: true, reason: `${touches} steers every check` };
  if (changed.length > MAX_FILES)
    return { complete: true, reason: `${String(changed.length)} changed files, more than ${String(MAX_FILES)}` };
  return {
    complete: false,
    format: [...diff.existing],
    lint: diff.existing.filter((path) => LINTABLE.test(path)),
    related: [...new Set([...changed, ...byPath])],
  };
}

/**
 * The command per fast gate in a scoped run; null for a gate without files, which then counts as green.
 * @param {string} script
 * @param {{ format: readonly string[], lint: readonly string[], related: readonly string[] }} files
 * @returns {{ command: string, args: string[] } | null}
 */
export function command(script, { format, lint, related }) {
  if (script === 'format:check')
    return format.length === 0
      ? null
      : { command: 'pnpm', args: ['exec', 'prettier', '--ignore-unknown', '--check', '--', ...format] };
  if (script === 'lint')
    return lint.length === 0
      ? null
      : {
          command: 'node',
          args: [
            '--max-old-space-size=4096',
            'node_modules/eslint/bin/eslint.js',
            '--max-warnings',
            '0',
            '--no-warn-ignored',
            '--',
            ...lint,
          ],
        };
  if (script === 'test:unit') {
    const vitest = ['exec', 'vitest', 'related', '--run', '--project', 'unit', '--project', 'web', '--passWithNoTests'];
    // Behind `--` Vitest drops the paths, so a file name that looks like an option gets `./` in front.
    const paths = related.map((file) => (file.startsWith('-') ? `./${file}` : file));
    return { command: 'pnpm', args: [...vitest, ...paths] };
  }
  return { command: 'pnpm', args: [script] };
}

/**
 * @param {string} script the name in the report
 * @param {{ command: string, args: string[] } | null} command
 * @returns {Promise<Result>}
 */
function runScript(script, command) {
  if (command === null) return Promise.resolve({ script, code: 0, output: 'no changed files\n', seconds: 0 });
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn(command.command, command.args, { stdio: ['ignore', 'pipe', 'pipe'] });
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
 * NUL-delimited status and path pairs. Without -z git quotes and escapes a path with a non-ASCII character, a tab or a
 * quote, and Prettier and ESLint would get a path that does not exist.
 * @param {string} output the output of `git diff -z --name-status --no-renames`
 * @returns {Diff}
 */
export function diffFromGit(output) {
  const fields = output.split('\0').filter(Boolean);
  /** @type {Diff} */
  const diff = { changed: [], existing: [], added: [] };
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const status = fields[i] ?? '';
    const path = fields[i + 1] ?? '';
    diff.changed.push(path);
    if (status !== 'D') diff.existing.push(path);
    if (status === 'A') diff.added.push(path);
  }
  return diff;
}

/**
 * The plan for the diff between the base and HEAD in `root`; null when git fails.
 * @param {string} root
 * @param {string} baseRef
 * @returns {Plan | null}
 */
export function planFor(root, baseRef) {
  const args = ['diff', '-z', '--name-status', '--no-renames', baseRef, 'HEAD'];
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return null;
  const diff = diffFromGit(r.stdout);
  return plan(diff, byPathTests(root, diff));
}

/** Runs the whole gate:fast as its own process, with its exit code. */
function wholeGateFast() {
  return spawnSync('node', ['scripts/kit/gate-fast.mjs'], { stdio: 'inherit' }).status ?? 1;
}

/** The gates for this branch: scoped, or the whole gate:fast. @returns {Promise<number>} the exit code */
async function runGate() {
  const { baseRef, error } = comparisonBase(process.cwd());
  const choice = baseRef === null ? null : planFor(process.cwd(), baseRef);
  if (baseRef === null || choice === null || choice.complete) {
    const reason = choice?.complete === true ? choice.reason : (error ?? 'the changed files could not be read');
    console.info(`gate:push: whole gate:fast (${reason})`);
    return wholeGateFast();
  }
  console.info(
    `gate:push: ${String(choice.format.length)} changed files against ${baseRef.slice(0, 8)}; CI runs the whole gate:fast`,
  );
  const run = (/** @type {string} */ script) => runScript(script, command(script, choice));
  // Like gate:fast (lesson #1000): with little memory, lint and the tests run one after the other.
  const limited = littleMemory();
  if (limited) console.info('gate:push: little memory or high CPU load; lint and tests run one after the other');
  return gateFast({ scripts: fastGates(), name: 'gate:push' }, limited ? limitHeavyJobs(run) : run);
}

if (import.meta.main) {
  process.exitCode = process.env['GATE_PUSH_REFS'] === '1' ? await guardPush(process.cwd(), runGate) : await runGate();
}
