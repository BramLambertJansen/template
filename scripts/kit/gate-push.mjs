// gate:push (pre-push, R-CI-04): the fast gates of gate:fast, with the three slow ones scoped to what the branch
// changed against its base (scripts/kit/basis.mjs): Prettier and ESLint only on the changed files, Vitest only on the
// tests that a change touches (`vitest --changed`). The other fast gates (typecheck, ratchet, the checks) run as in
// gate:fast. CI runs the whole gate:fast and stays the boundary; this only makes the push fast.
// Without a base, or when the branch changes a file that steers every check (configuration, the lint rules, the test
// setup, `.claude/`, the workflows), it runs the whole gate:fast instead.
// Known limit (owner decision 16 December 2026, ADR 0118): `vitest --changed` follows the import graph only. A test that
// reads a doc by path, a deleted or renamed path, and a type-aware lint error in an unchanged importer show up
// only in CI, which runs the whole gate:fast.
// As the pre-push hook (lefthook.yml sets GATE_PUSH_REFS) it also refuses a push whose checkout or outgoing ref is not,
// or no longer, the commit it checks (scripts/kit/push-drift.mjs, lesson #1517).
import { Buffer } from 'node:buffer';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { begrensZwareBanen, gateFast, snelleGates } from './gate-fast.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { weinigGeheugen } from './geheugen.mjs';
import { bewaakPush } from './push-drift.mjs';

/** @typedef {{ script: string, code: number, output: string, seconds: number }} Uitslag */
/** @typedef {{ changed: string[], existing: string[], added: string[] }} Diff changed = every path, existing = without deleted */
/** @typedef {{ volledig: true, reden: string } | { volledig: false, format: string[], lint: string[], related: string[] }} Plan */

/** Files that steer every check: a change to one of them runs the whole gate:fast. */
const ALLES_RAAKT = [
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
];

const LINTBAAR = /\.(ts|tsx|js|mjs|cjs)$/;

/** Above this many changed files the scoped command lines get long and the gain small: run the whole gate:fast. */
const MAX_BESTANDEN = 500;

/**
 * What gate:push runs for the changed files.
 * @param {Diff} diff
 * @param {ReturnType<typeof import('./push-by-path.mjs').byPathTests>} byPath
 * @returns {Plan}
 */
export function plan(diff, byPath) {
  void byPath; // stub: the by-path tests are not added to `related` yet
  const gewijzigd = diff.existing;
  const raakt = gewijzigd.find((pad) => ALLES_RAAKT.some((patroon) => patroon.test(pad)));
  if (raakt !== undefined) return { volledig: true, reden: `${raakt} steers every check` };
  if (gewijzigd.length > MAX_BESTANDEN)
    return { volledig: true, reden: `${String(gewijzigd.length)} changed files, more than ${String(MAX_BESTANDEN)}` };
  return {
    volledig: false,
    format: [...gewijzigd],
    lint: gewijzigd.filter((pad) => LINTBAAR.test(pad)),
    related: [],
  };
}

/**
 * The command per fast gate in a scoped run; null for a gate without files, which then counts as green.
 * @param {string} script
 * @param {{ format: readonly string[], lint: readonly string[], related: readonly string[] }} files
 * @param {string} [basis] until `test:unit` uses `related`; without it that command is not built yet
 * @returns {{ command: string, args: string[] } | null}
 */
export function commando(script, { format, lint }, basis) {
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
    if (basis === undefined) return null;
    return {
      command: 'pnpm',
      args: ['exec', 'vitest', 'run', '--project', 'unit', '--project', 'web', '--changed', basis, '--passWithNoTests'],
    };
  }
  return { command: 'pnpm', args: [script] };
}

/**
 * @param {string} script the name in the report
 * @param {{ command: string, args: string[] } | null} opdracht
 * @returns {Promise<Uitslag>}
 */
function draai(script, opdracht) {
  if (opdracht === null) return Promise.resolve({ script, code: 0, output: 'no changed files\n', seconds: 0 });
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn(opdracht.command, opdracht.args, { stdio: ['ignore', 'pipe', 'pipe'] });
    /** @type {Buffer[]} */
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    const klaar = (/** @type {number} */ code) =>
      resolve({ script, code, output: Buffer.concat(chunks).toString(), seconds: (performance.now() - start) / 1000 });
    child.on('error', (error) => {
      chunks.push(Buffer.from(`${error.message}\n`));
      klaar(1);
    });
    child.on('close', (code) => klaar(code ?? 1));
  });
}

/**
 * The paths in NUL-delimited `git diff -z --name-only` output. Without -z git quotes and escapes a path with a non-ASCII
 * character, a tab or a quote, and Prettier and ESLint would get a path that does not exist.
 * @param {string} uitvoer
 * @returns {string[]}
 */
export function namenUitDiff(uitvoer) {
  return uitvoer.split('\0').filter(Boolean);
}

/**
 * @param {string} uitvoer the output of `git diff -z --name-status --no-renames`
 * @returns {Diff}
 */
export function diffUitGit(uitvoer) {
  throw new Error('not implemented', { cause: uitvoer });
}

/**
 * The plan for the diff between the base and HEAD in `root`; null when git fails.
 * @param {string} root
 * @param {string} basis
 * @returns {Plan | null}
 */
export function planVoor(root, basis) {
  throw new Error('not implemented', { cause: { root, basis } });
}

/**
 * The files changed between the base and HEAD, without deleted ones; null when git fails.
 * @param {string} basis
 * @returns {string[] | null}
 */
function gewijzigdeBestanden(basis) {
  const r = spawnSync('git', ['diff', '-z', '--name-only', '--diff-filter=d', basis, 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return namenUitDiff(r.stdout);
}

/** Runs the whole gate:fast as its own process, with its exit code. */
function heleGateFast() {
  return spawnSync('node', ['scripts/kit/gate-fast.mjs'], { stdio: 'inherit' }).status ?? 1;
}

/** The gates for this branch: scoped, or the whole gate:fast. @returns {Promise<number>} the exit code */
async function draaiPoort() {
  const { basis, fout } = vergelijkingsbasis(process.cwd());
  const gewijzigd = basis === null ? null : gewijzigdeBestanden(basis);
  const keuze =
    gewijzigd === null ? null : plan({ changed: gewijzigd, existing: gewijzigd, added: [] }, { tests: [], fout: null });
  if (basis === null || keuze === null || keuze.volledig) {
    const reden = keuze?.volledig === true ? keuze.reden : (fout ?? 'the changed files could not be read');
    console.info(`gate:push: whole gate:fast (${reden})`);
    return heleGateFast();
  }
  console.info(
    `gate:push: ${String(keuze.format.length)} changed files against ${basis.slice(0, 8)}; CI runs the whole gate:fast`,
  );
  const run = (/** @type {string} */ script) => draai(script, commando(script, keuze, basis));
  // Like gate:fast (lesson #1000): with little memory, lint and the tests run one after the other.
  const beperkt = weinigGeheugen();
  if (beperkt) console.info('gate:push: little memory or high CPU load; lint and tests run one after the other');
  return gateFast({ scripts: snelleGates(), naam: 'gate:push' }, beperkt ? begrensZwareBanen(run) : run);
}

if (import.meta.main) {
  process.exitCode =
    process.env['GATE_PUSH_REFS'] === '1' ? await bewaakPush(process.cwd(), draaiPoort) : await draaiPoort();
}
