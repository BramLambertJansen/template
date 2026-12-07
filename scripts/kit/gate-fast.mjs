// gate:fast (framework §4, ADR 0045): draait de snelle gates uit het register (scripts/kit/gates.mjs) in drie banen:
// test:unit en lint (de twee langste) elk apart, de rest na elkaar in de derde. Bij weinig beschikbaar geheugen delen de
// zware gates een wachtrij; geen check wordt overgeslagen of anders aangeroepen. Gemeten op 16 cores (2026-10-22): 92 s na
// elkaar, 71 s alles tegelijk (CPU-druk), 61 s in drie banen. Elke gate is een eigen `pnpm <script>` met dezelfde
// exitcode als los; de uitvoer wordt gebufferd: bij rood eerst een kop, dan die van de rode gates en de lijst in registervolgorde. Anders dan de oude &&-keten
// stopt een rode gate de andere niet, zodat één ronde alle fouten laat zien.
// Is test:unit rood, dan staat een blok `Falende tests:` in de kop en aan het eind, zodat kop of staart volstaat (leerpunt #957, #1000).
// In CI draait de suite in drie delen naast elkaar (`--deel`, ADR 0076, spec ci-in-delen): `checks` (alles behalve
// test:unit) en `test-1`/`test-2` (elk de helft van test:unit via `vitest --shard`). Zonder `--deel` draait alles.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { stripVTControlCharacters } from 'node:util';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { gates } from './gates.mjs';
import { weinigGeheugen } from './geheugen.mjs';

/** @typedef {{ script: string, code: number, output: string, seconds: number }} Uitslag */
/** @typedef {{ scripts: readonly string[], args: Readonly<Record<string, readonly string[]>> }} Deel */

/** Gates met een eigen baan; de rest deelt de laatste baan. */
const EIGEN_BAAN = new Set(['test:unit', 'lint']);

/** De snelle gates, in de volgorde van het register. */
export function snelleGates() {
  return gates.filter((gate) => gate.snel).map((gate) => gate.script);
}

/** De delen van de snelle suite in CI (ADR 0076 punt 3); `check:new-resource` gebruikt dezelfde. */
export const DELEN = Object.freeze(['checks', 'test-1', 'test-2']);

/**
 * Wat een deel draait: de scripts en de extra argumenten per script. Null voor een onbekend deel.
 * @param {string} naam
 * @param {readonly string[]} [alle] de snelle gates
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
 * Draait de banen tegelijk, elke baan na elkaar, en drukt de uitslagen af in de volgorde van `scripts`. Met een object
 * draait het een deel en noemt de slotregel dat deel.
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
 * Drukt de uitslagen af en geeft de exitcode: bij rood eerst een kop (samenvatting en falende tests), dan de uitvoer van de
 * rode gates, de ⚠-regels van de groene, de lijst en de samenvatting. Een afgekapte uitvoer toont zo in de kop, en een
 * korte staart in het slot, welke gates rood zijn.
 * The shadow hits (`schaduw: `) of a green gate are printed with its ⚠ lines (`waarschuwingen`).
 * @param {readonly Uitslag[]} uitslagen
 * @param {string} naam
 * @param {(text: string) => void} write
 */
function rapporteer(uitslagen, naam, write) {
  const rood = uitslagen.filter((uitslag) => uitslag.code !== 0);
  const groen = uitslagen.filter((uitslag) => uitslag.code === 0);
  const samenvatting = `✗ ${naam} rood: ${rood.map(({ script }) => script).join(', ')}\n`;
  const tests = falendeTests(rood.find(({ script }) => script === 'test:unit')?.output ?? '');
  const testblok = tests.length > 0 ? `Falende tests:\n${tests.join('\n')}\n` : '';
  // Kop bij rood (leerpunt #1000): een uitvoer die halverwege wordt afgekapt (pre-push in de cloud), toont zo toch welke
  // gates en tests rood zijn. Het slot hieronder blijft voor wie alleen de staart leest.
  if (rood.length > 0) write(`${samenvatting}${testblok}`);
  for (const { script, output } of rood) write(`── ${script} ──\n${output}${output.endsWith('\n') ? '' : '\n'}`);
  // De ⚠-regels van een rode gate staan al in zijn uitvoer hierboven.
  // The same holds for the shadow hits of a red gate.
  for (const regel of groen.flatMap(({ output }) => waarschuwingen(output))) write(`${regel}\n`);
  for (const { script, code, seconds } of uitslagen)
    write(`${code === 0 ? '✓' : '✗'} ${script} (${seconds.toFixed(1)} s)\n`);
  write(rood.length === 0 ? `✓ ${naam} groen\n` : samenvatting);
  write(testblok);
  return rood.length === 0 ? 0 : 1;
}

/** Hoeveel falende tests het slotblok hooguit noemt. */
const MAX_FALENDE_TESTS = 20;

/**
 * De falende tests uit de vitest-uitvoer van test:unit (leerpunt #957): elke `FAIL`-regel zonder `FAIL`, projectmarkering en
 * voorloopwitruimte, ontdubbeld, in volgorde, hooguit MAX_FALENDE_TESTS en dan `… en <n> meer`.
 * @param {string} output
 * @returns {string[]}
 */
function falendeTests(output) {
  /** @type {Set<string>} */
  const namen = new Set();
  // Zonder ANSI-kleurcodes: vitest kleurt zijn uitvoer als de omgeving dat toestaat (bijv. FORCE_COLOR in CI).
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
 * `--deel <naam>` (of `--shard <naam>`, AC-19) uit de argumenten; null zonder deelkeuze. Beide namen samen gooit een
 * Error (AC-35); `script` is de bestandsnaam in die melding.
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
 * `deelUitArgs` voor de CLI: beide namen van `--deel` stopt met exitcode 1 en de melding (AC-35).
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
  // Eerst de deelkeuze: een onbekend deel stopt zonder andere uitvoer (ci-in-delen AC-4), ook bij weinig geheugen.
  const keuze = deelKeuze(process.argv.slice(2));
  if (keuze !== null && keuze.deel === null) {
    console.error(`✗ gate:fast: onbekend deel ${keuze.naam}; kies ${DELEN.join(', ').replace(/, (?=[^,]*$)/, ' of ')}`);
    process.exit(1);
  }
  // Tijdens deze hardening: een ESLint-proces van 1,8 GiB naast de tests op een gedeelde 8-GiB-host vulde ook de swap.
  // Laat ruimte voor de derde baan en andere processen; ook bij hoge CPU-last (leerpunt #1000). Deze grens
  // (scripts/kit/geheugen.mjs) verandert uitsluitend de planning.
  const beperkt = weinigGeheugen();
  if (beperkt)
    console.info(
      'gate:fast: weinig geheugen of hoge CPU-last (scripts/kit/geheugen.mjs); lint en tests draaien na elkaar',
    );
  const args = keuze?.deel?.args ?? {};
  const run = (/** @type {string} */ script) => draai(script, args[script] ?? []);
  const scripts = keuze?.deel?.scripts ?? snelleGates();
  process.exitCode = await gateFast(
    keuze === null ? scripts : { scripts, naam: `gate:fast (${keuze.naam})` },
    beperkt ? begrensZwareBanen(run) : run,
  );
}
