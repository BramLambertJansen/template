// gate:push (pre-push, R-CI-04): the fast gates of gate:fast, with the three slow ones scoped to what the branch
// changed against its base (scripts/kit/basis.mjs): Prettier and ESLint only on the changed files, Vitest only on the
// tests that import a changed file (`vitest related`) and on the by-path tests (scripts/kit/push-by-path.mjs). The other
// fast gates (typecheck, ratchet, the checks) run as in gate:fast. CI runs the whole gate:fast and stays the boundary;
// this only makes the push fast.
// Without a base, when the branch changes a file that steers every check (configuration, the lint rules, the test setup,
// `.claude/`, the workflows), or when a fixture of the by-path tests is unreadable, it runs the whole gate:fast instead.
// Known limit (owner decision 16 December 2026, ADR 0118): other tests that read a file by path, and a type-aware lint
// error in an unchanged importer, show up only in CI.
// As the pre-push hook (lefthook.yml sets GATE_PUSH_REFS) it also refuses a push whose checkout or outgoing ref is not,
// or no longer, the commit it checks (scripts/kit/push-drift.mjs, lesson #1517), and a push with skill, agent or hook
// files that differ from that commit (scripts/kit/push-old-files.mjs).
import { Buffer } from 'node:buffer';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { begrensZwareBanen, gateFast, snelleGates } from './gate-fast.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { weinigGeheugen } from './geheugen.mjs';
import { byPathTests } from './push-by-path.mjs';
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
  /^scripts\/kit\/push-old-files\.mjs$/,
  /^scripts\/kit\/push-by-path\.mjs$/,
];

const LINTBAAR = /\.(ts|tsx|js|mjs|cjs)$/;

/** Above this many changed files the scoped command lines get long and the gain small: run the whole gate:fast. */
const MAX_BESTANDEN = 500;

/**
 * What gate:push runs for the changed files.
 * @param {Diff} diff
 * @param {ReturnType<typeof byPathTests>} byPath
 * @returns {Plan}
 */
export function plan(diff, byPath) {
  const gewijzigd = diff.changed;
  const raakt = gewijzigd.find((pad) => ALLES_RAAKT.some((patroon) => patroon.test(pad)));
  if (raakt !== undefined) return { volledig: true, reden: `${raakt} steers every check` };
  if (gewijzigd.length > MAX_BESTANDEN)
    return { volledig: true, reden: `${String(gewijzigd.length)} changed files, more than ${String(MAX_BESTANDEN)}` };
  if (byPath.tests === null) return { volledig: true, reden: byPath.fout };
  return {
    volledig: false,
    format: [...diff.existing],
    lint: diff.existing.filter((pad) => LINTBAAR.test(pad)),
    related: [...new Set([...gewijzigd, ...byPath.tests])],
  };
}

/**
 * The command per fast gate in a scoped run; null for a gate without files, which then counts as green.
 * @param {string} script
 * @param {{ format: readonly string[], lint: readonly string[], related: readonly string[] }} files
 * @returns {{ command: string, args: string[] } | null}
 */
export function commando(script, { format, lint, related }) {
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
 * NUL-delimited status and path pairs. Without -z git quotes and escapes a path with a non-ASCII character, a tab or a
 * quote, and Prettier and ESLint would get a path that does not exist.
 * @param {string} uitvoer the output of `git diff -z --name-status --no-renames`
 * @returns {Diff}
 */
export function diffUitGit(uitvoer) {
  const velden = uitvoer.split('\0').filter(Boolean);
  /** @type {Diff} */
  const diff = { changed: [], existing: [], added: [] };
  for (let i = 0; i + 1 < velden.length; i += 2) {
    const status = velden[i] ?? '';
    const pad = velden[i + 1] ?? '';
    diff.changed.push(pad);
    if (status !== 'D') diff.existing.push(pad);
    if (status === 'A') diff.added.push(pad);
  }
  return diff;
}

/**
 * The plan for the diff between the base and HEAD in `root`; null when git fails.
 * @param {string} root
 * @param {string} basis
 * @returns {Plan | null}
 */
export function planVoor(root, basis) {
  const args = ['diff', '-z', '--name-status', '--no-renames', basis, 'HEAD'];
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return null;
  const diff = diffUitGit(r.stdout);
  return plan(diff, byPathTests(root, diff));
}

/** Runs the whole gate:fast as its own process, with its exit code. */
function heleGateFast() {
  return spawnSync('node', ['scripts/kit/gate-fast.mjs'], { stdio: 'inherit' }).status ?? 1;
}

/** The gates for this branch: scoped, or the whole gate:fast. @returns {Promise<number>} the exit code */
async function draaiPoort() {
  const { basis, fout } = vergelijkingsbasis(process.cwd());
  const keuze = basis === null ? null : planVoor(process.cwd(), basis);
  if (basis === null || keuze === null || keuze.volledig) {
    const reden = keuze?.volledig === true ? keuze.reden : (fout ?? 'the changed files could not be read');
    console.info(`gate:push: whole gate:fast (${reden})`);
    return heleGateFast();
  }
  console.info(
    `gate:push: ${String(keuze.format.length)} changed files against ${basis.slice(0, 8)}; CI runs the whole gate:fast`,
  );
  const run = (/** @type {string} */ script) => draai(script, commando(script, keuze));
  // Like gate:fast (lesson #1000): with little memory, lint and the tests run one after the other.
  const beperkt = weinigGeheugen();
  if (beperkt) console.info('gate:push: little memory or high CPU load; lint and tests run one after the other');
  return gateFast({ scripts: snelleGates(), naam: 'gate:push' }, beperkt ? begrensZwareBanen(run) : run);
}

if (import.meta.main) {
  process.exitCode =
    process.env['GATE_PUSH_REFS'] === '1' ? await bewaakPush(process.cwd(), draaiPoort) : await draaiPoort();
}
