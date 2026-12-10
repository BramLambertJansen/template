// gate:fast (framework §4, ADR 0045): runs the fast gates from the registry (scripts/kit/gates.mjs) in three lanes:
// test:unit and lint (the two longest) each on their own, the rest one after another in the third. With little available
// memory the heavy gates share a queue; no check is skipped or called differently. Measured on 16 cores (2026-10-22):
// 92 s one after another, 71 s all at once (CPU pressure), 61 s in three lanes. Every gate is its own `pnpm <script>`
// with the same exit code as on its own; the output is buffered: on red first a header, then the output of the red gates
// and the list in registry order. Unlike the old &&-chain a red gate does not stop the others, so one round shows all
// errors.
// When test:unit is red, a block `Falende tests:` is in the header and at the end, so header or tail is enough (lesson
// #957, #1000).
// In CI the suite runs in three parts side by side (`--deel`, ADR 0076, spec ci-in-delen): `checks` (everything except
// test:unit) and `test-1`/`test-2` (each half of test:unit via `vitest --shard`). Without `--deel` everything runs.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { stripVTControlCharacters } from 'node:util';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { gates } from './gates.mjs';
import { weinigGeheugen } from './geheugen.mjs';

/** @typedef {{ script: string, code: number, output: string, seconds: number }} Uitslag */
/** @typedef {{ scripts: readonly string[], args: Readonly<Record<string, readonly string[]>> }} Deel */

/** Gates with a lane of their own; the rest share the last lane. */
const EIGEN_BAAN = new Set(['test:unit', 'lint']);

/** The fast gates, in the order of the registry. */
export function snelleGates() {
  return gates.filter((gate) => gate.snel).map((gate) => gate.script);
}

/** The parts of the fast suite in CI (ADR 0076 point 3); `check:new-resource` uses the same. */
export const DELEN = Object.freeze(['checks', 'test-1', 'test-2']);

/**
 * What a part runs: the scripts and the extra arguments per script. Null for an unknown part.
 * @param {string} naam
 * @param {readonly string[]} [alle] the fast gates
 * @returns {Deel | null}
 */
export function deel(naam, alle = snelleGates()) {
  if (naam === 'checks') return { scripts: alle.filter((script) => script !== 'test:unit'), args: {} };
  const helft = /^test-([12])$/.exec(naam)?.[1];
  if (helft === undefined || !alle.includes('test:unit')) return null;
  return { scripts: ['test:unit'], args: { 'test:unit': [`--shard=${helft}/2`] } };
}

/**
 * @param {readonly string[]} scripts
 * @returns {string[][]}
 */
export function banen(scripts) {
  const eigen = scripts.filter((script) => EIGEN_BAAN.has(script)).map((script) => [script]);
  const rest = scripts.filter((script) => !EIGEN_BAAN.has(script));
  return [...eigen, ...(rest.length === 0 ? [] : [rest])];
}

/**
 * @param {string} script
 * @param {readonly string[]} [args]
 * @returns {Promise<Uitslag>}
 */
function draai(script, args = []) {
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn('pnpm', [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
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
 * The output lines that start with `⚠ ` (tests-naar-vermogen AC-8) and the hits of a shadow check, which the ratchet
 * reports as `schaduw: <naam>: <treffer>` (ADR 0106 point 4): a green gate shows nothing else, but these it shows, so
 * the CI log holds the evidence for the shadow decision.
 * @param {string} output
 * @returns {string[]}
 */
function waarschuwingen(output) {
  return output.split(/\r?\n/).filter((regel) => regel.startsWith('⚠ ') || regel.startsWith('schaduw: '));
}

/**
 * Runs the lanes at the same time, each lane one after another, and prints the results in the order of `scripts`. With
 * an object it runs a part and the closing line names that part.
 * @param {readonly string[] | { scripts: readonly string[], naam: string }} keuze
 * @param {(script: string) => Promise<Uitslag>} run
 * @param {(text: string) => void} write
 */
export async function gateFast(keuze, run = draai, write = (text) => process.stdout.write(text)) {
  const { scripts, naam } = 'naam' in keuze ? keuze : { scripts: keuze, naam: 'gate:fast' };
  /** @type {Map<string, Promise<Uitslag>>} */
  const lopend = new Map();
  for (const baan of banen(scripts)) {
    let vorige = Promise.resolve();
    for (const script of baan) {
      const uitslag = vorige.then(() => run(script));
      lopend.set(script, uitslag);
      vorige = uitslag.then(() => undefined);
    }
  }
  /** @type {Uitslag[]} */
  const uitslagen = [];
  for (const script of scripts) {
    const uitslag = await lopend.get(script);
    if (uitslag !== undefined) uitslagen.push(uitslag);
  }
  return rapporteer(uitslagen, naam, write);
}

/**
 * Prints the results and returns the exit code: on red first a header (summary and failing tests), then the output of the
 * red gates, the ⚠ lines of the green ones, the list and the summary. So a truncated output shows in the header, and a
 * short tail in the closing part, which gates are red.
 * The shadow hits (`schaduw: `) of a green gate are printed with its ⚠ lines (`waarschuwingen`).
 * @param {readonly Uitslag[]} uitslagen
 * @param {string} naam
 * @param {(text: string) => void} write
 */
function rapporteer(uitslagen, naam, write) {
  const rood = uitslagen.filter((uitslag) => uitslag.code !== 0);
  const groen = uitslagen.filter((uitslag) => uitslag.code === 0);
  const samenvatting = `✗ ${naam} red: ${rood.map(({ script }) => script).join(', ')}\n`;
  const tests = falendeTests(rood.find(({ script }) => script === 'test:unit')?.output ?? '');
  const testblok = tests.length > 0 ? `Failing tests:\n${tests.join('\n')}\n` : '';
  // Header on red (lesson #1000): an output that is cut off halfway (pre-push in the cloud) still shows which gates and
  // tests are red. The closing part below stays for whoever reads only the tail.
  if (rood.length > 0) write(`${samenvatting}${testblok}`);
  for (const { script, output } of rood) write(`── ${script} ──\n${output}${output.endsWith('\n') ? '' : '\n'}`);
  // The ⚠ lines of a red gate are already in its output above.
  // The same holds for the shadow hits of a red gate.
  for (const regel of groen.flatMap(({ output }) => waarschuwingen(output))) write(`${regel}\n`);
  for (const { script, code, seconds } of uitslagen)
    write(`${code === 0 ? '✓' : '✗'} ${script} (${seconds.toFixed(1)} s)\n`);
  write(rood.length === 0 ? `✓ ${naam} green\n` : samenvatting);
  write(testblok);
  return rood.length === 0 ? 0 : 1;
}

/** How many failing tests the closing block names at most. */
const MAX_FALENDE_TESTS = 20;

/**
 * The failing tests from the vitest output of test:unit (lesson #957): every `FAIL` line without `FAIL`, project marker
 * and leading whitespace, deduplicated, in order, at most MAX_FALENDE_TESTS and then `… en <n> meer`.
 * @param {string} output
 * @returns {string[]}
 */
function falendeTests(output) {
  /** @type {Set<string>} */
  const namen = new Set();
  // Without ANSI colour codes: vitest colours its output when the environment allows it (e.g. FORCE_COLOR in CI).
  for (const regel of stripVTControlCharacters(output).split(/\r?\n/)) {
    const naam = /^\s*FAIL\s+(?:\|[^|]*\|\s*)?(.+?)\s*$/.exec(regel)?.[1];
    if (naam !== undefined) namen.add(naam);
  }
  const lijst = [...namen];
  if (lijst.length <= MAX_FALENDE_TESTS) return lijst;
  return [...lijst.slice(0, MAX_FALENDE_TESTS), `… en ${String(lijst.length - MAX_FALENDE_TESTS)} meer`];
}

/** @param {(script: string) => Promise<Uitslag>} run */
function begrensZwareBanen(run) {
  let vorige = Promise.resolve();
  return (/** @type {string} */ script) => {
    if (!EIGEN_BAAN.has(script)) return run(script);
    const result = vorige.then(() => run(script));
    vorige = result.then(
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
 * @returns {{ naam: string, deel: Deel | null } | null}
 */
export function deelUitArgs(argv, script = 'gate-fast.mjs') {
  const args = dutchFlags(script, argv, ['gateFastFlags']);
  const plek = args.indexOf('--deel');
  if (plek === -1) return null;
  const naam = args[plek + 1] ?? '';
  return { naam, deel: deel(naam) };
}

/**
 * `deelUitArgs` for the CLI: both names of `--deel` stop with exit code 1 and the message (AC-35).
 * @param {readonly string[]} argv
 */
function deelKeuze(argv) {
  try {
    return deelUitArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (import.meta.main) {
  // The part choice first: an unknown part stops without other output (ci-in-delen AC-4), also with little memory.
  const keuze = deelKeuze(process.argv.slice(2));
  if (keuze !== null && keuze.deel === null) {
    console.error(
      `✗ gate:fast: unknown part ${keuze.naam}; choose ${DELEN.join(', ').replace(/, (?=[^,]*$)/, ' or ')}`,
    );
    process.exit(1);
  }
  // During this hardening: an ESLint process of 1,8 GiB next to the tests on a shared 8-GiB host filled the swap too.
  // Leave room for the third lane and other processes; also under high CPU load (lesson #1000). This limit
  // (scripts/kit/geheugen.mjs) changes only the planning.
  const beperkt = weinigGeheugen();
  if (beperkt)
    console.info(
      'gate:fast: little memory or high CPU load (scripts/kit/geheugen.mjs); lint and tests run one after the other',
    );
  const args = keuze?.deel?.args ?? {};
  const run = (/** @type {string} */ script) => draai(script, args[script] ?? []);
  const scripts = keuze?.deel?.scripts ?? snelleGates();
  process.exitCode = await gateFast(
    keuze === null ? scripts : { scripts, naam: `gate:fast (${keuze.naam})` },
    beperkt ? begrensZwareBanen(run) : run,
  );
}
