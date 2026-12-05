// De werkstraat-hooks uit framework §8 (ADR 0045/0057), behalve het rolhek: na elke bewerking, gerichte stopfeedback
// voor de bouwer, de stopcontrole van tester en reviewer, en de feiten bij de start van een sessie. Puur: elk commando
// gaat via `deps.run`, zodat test/hooks/werkstraat.test.ts elke beslissing zonder echte pnpm of git bewijst.
// Nooit database. Netwerk alleen voor de fetch van session-start (harde timeout, nooit om credentials vragen); de rest is
// lint, typecheck, gerelateerde unit-tests en git. De volledige gate:fast blijft in pre-push en CI.
import { conceptOf, escape } from './bilingual.mjs';
import { claudeVersieMelding } from './claude-versie.mjs';
import { globMatch } from './padtabel.mjs';

/**
 * @typedef {{ code: number, output: string }} RunResult
 * @typedef {{ timeout?: number, env?: Record<string, string> }} RunOptions
 * @typedef {{ run: (command: string, args: readonly string[], options?: RunOptions) => RunResult, changed: () => string[],
 *   read: (rel: string) => string | null, onthoud?: (sleutel: string) => boolean,
 *   env?: Readonly<Record<string, string | undefined>>,
 *   netwerkvormen?: { anker: readonly string[], lokaal: readonly string[] | undefined } | undefined,
 *   testpaden?: readonly string[] | undefined, root?: string | undefined }} Deps
 * `testpaden`: de testpaden uit het anker (spec rolhek-weigerroute); `undefined` als het anker onleesbaar is: dan blokkeert de
 * tester-stop op elke rode tsc of eslint (dicht). `root`: de werkmaproot, om absolute tsc-paden relatief te maken.
 * `netwerkvormen`: `sandbox.excludedCommands` uit het anker en uit de settings in `CLAUDE_PROJECT_DIR` (`lokaal`, `undefined`
 * zonder die map); session-start meldt de patronen die lokaal ontbreken (spec rolhek-leerpunten/AC-7).
 * `onthoud`: true als de sleutel nieuw is (en legt hem vast), false als hij er al was; zonder `onthoud` telt alles als nieuw.
 * `env`: de omgeving van het hookproces (de aanroeper geeft `process.env`); zonder `env` geen Cloud-regel (spec cloud-netwerkvorm).
 * @typedef {{ exit?: number, stdout?: string, stderr?: string }} HookResult
 */

const MAX_LINES = 40;
const LINTABLE = /\.(?:ts|tsx|mjs|js)$/;
const FORMATTABLE = /\.(?:ts|tsx|mjs|js|json|md|css|ya?ml)$/;
const MIGRATIE = /^db\/migrations\/[^/]+\.sql$/;
const MIGRATIE_HINT =
  'migratie gewijzigd: draai `pnpm db:generate`, zodat db/schema.snapshot.sql en src/api/db/schema.ts meegaan ' +
  '(check:snapshot in gate:slow controleert dat). Zonder docker (cloud): push, wacht op de rode check:snapshot en draai ' +
  '`pnpm db:generate --van-pr <nr>` (docs/operations/agent-doorloop.md, "Migratie in de cloud"). Nieuwe tabel: RLS aan en geforceerd, grants en een pgTAP-test per policy (AGENTS.md).';
// Dezelfde regel als driftWaarschuwing in scripts/kit/check-docs-drift.mjs; de hooks draaien van main en laden alleen rails/hooks.
const DRIFT_GEGENEREERD = new Set(['src/web/routeTree.gen.ts', 'src/api/db/schema.ts']);
const DRIFT_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * De laatste regels van een uitvoer (framework §8: ≤ 40 regels terug naar het model).
 * @param {string} text
 * @param {number} [count]
 */
export function lastLines(text, count = MAX_LINES) {
  return text.trimEnd().split('\n').slice(-count).join('\n');
}

/**
 * Gewijzigde en nieuwe bestanden uit `git status --porcelain` (verwijderde niet).
 * @param {string} porcelain
 */
export function changedFromStatus(porcelain) {
  return porcelain
    .split('\n')
    .filter((line) => line.length > 3 && !line.startsWith(' D') && !line.startsWith('D '))
    .map((line) => line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''));
}

/**
 * De bestanden waar de Stop-feedback over gaat: de werkmap plus wat de branch sinds origin/main heeft gecommit, zodat
 * gecommitte code met een schone werkmap toch gecontroleerd wordt. Zonder origin/main (merge-base faalt) alleen de werkmap.
 * Verwijderde bestanden (`exists` onwaar) vallen weg.
 * @param {Deps['run']} run
 * @param {(rel: string) => boolean} exists
 * @returns {string[]}
 */
export function changedFiles(run, exists) {
  // Geen geciteerde paden: quotePath uit voor status (niet-ASCII letterlijk), -z voor diff (ook spaties en aanhalingstekens).
  const status = run('git', ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all']);
  const local = changedFromStatus(status.output);
  // Volle naam: een lokale branch `origin/main` mag de set gecontroleerde bestanden niet verkleinen (leerpunt #932).
  const base = run('git', ['merge-base', 'refs/remotes/origin/main', 'HEAD']);
  if (base.code !== 0) return local;
  const diff = run('git', ['diff', '-z', '--name-only', '--diff-filter=d', `${base.output.trim()}...HEAD`]);
  const committed = diff.code === 0 ? diff.output.split('\0').filter((line) => line !== '') : [];
  return [...new Set([...local, ...committed])].filter((file) => exists(file));
}

/**
 * @param {unknown} payload
 * @param {string} key
 * @returns {unknown}
 */
function get(payload, key) {
  if (typeof payload !== 'object' || payload === null) return undefined;
  return Object.entries(payload).find(([name]) => name === key)?.[1];
}

/** Gewone context voor Claude (exit 0): `additionalContext` van een hook. @param {string} event @param {string} tekst */
function context(event, tekst) {
  return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: tekst } }) };
}

/** @param {string} reason */
function block(reason) {
  return { stdout: JSON.stringify({ decision: 'block', reason }) };
}

/**
 * PostToolUse (Edit/Write): Prettier schrijft het bestand netjes, ESLint meldt wat overblijft (exit 2: Claude ziet het).
 * @param {unknown} payload
 * @param {{ root: string, deps: Deps }} env
 * @returns {HookResult}
 */
export function postEdit(payload, { root, deps }) {
  const file = get(get(payload, 'tool_input'), 'file_path');
  if (typeof file !== 'string' || !file.startsWith(`${root}/`)) return {};
  const rel = file.slice(root.length + 1);
  if (MIGRATIE.test(rel)) return context('PostToolUse', `${rel}: ${MIGRATIE_HINT}`);
  if (!FORMATTABLE.test(file)) return {};
  if (rel.startsWith('node_modules/') || rel.startsWith('.runner-output/')) return {};
  const prettier = deps.run('pnpm', ['exec', 'prettier', '--write', '--ignore-unknown', '--log-level', 'warn', rel]);
  // leerpunt #817: een Prettier-fout (bijv. een syntaxfout) meldt zich, ook in een bestand dat ESLint niet ziet.
  if (prettier.code !== 0) return { exit: 2, stderr: `Prettier in ${rel}:\n${lastLines(prettier.output)}` };
  if (!LINTABLE.test(rel)) return {};
  const lint = deps.run('pnpm', ['exec', 'eslint', '--max-warnings', '0', '--no-warn-ignored', rel]);
  return lint.code === 0 ? {} : { exit: 2, stderr: `ESLint in ${rel}:\n${lastLines(lint.output)}` };
}

/**
 * Stop: typecheck, lint en de bijbehorende unit-tests op de geraakte bestanden, plus één herinnering bij docs-drift. Stopt
 * direct bij stop_hook_active (geen lus), in plan mode of zonder gewijzigde code.
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
export function stop(payload, deps) {
  return feedback(payload, deps, true);
}

/**
 * De gerichte feedback van Stop en developer-SubagentStop; alleen de hoofdsessie krijgt de docs-drift-herinnering (zij levert
 * de PR op), een developer-overdracht niet.
 * @param {unknown} payload
 * @param {Deps} deps
 * @param {boolean} herinneren
 * @returns {HookResult}
 */
function feedback(payload, deps, herinneren) {
  if (get(payload, 'stop_hook_active') === true || get(payload, 'permission_mode') === 'plan') return {};
  const changed = deps.changed();
  const code = changed.filter((file) => LINTABLE.test(file) && !file.startsWith('.runner-output/'));
  if (code.length === 0) return {};
  const failures = [
    ['typecheck', deps.run('pnpm', ['exec', 'tsc', '-b'])],
    ['lint', deps.run('pnpm', ['exec', 'eslint', '--max-warnings', '0', '--no-warn-ignored', ...code])],
    ['unit', deps.run('pnpm', ['exec', 'vitest', 'related', '--run', '--project', 'unit', '--project', 'web', ...code])],
  ].filter(([, result]) => typeof result === 'object' && result.code !== 0);
  // Alleen bij Stop (AC-13 compacte-kennisbasis-rails); een payload zonder event is de Stop-aanroep van de hook.
  const event = get(payload, 'hook_event_name');
  const drift = herinneren && (event === undefined || event === 'Stop') ? docsDrift(changed) : null;
  const herinnering = drift === null || !eersteKeer(payload, deps, 'docs-drift') ? [] : [`${drift}. Raakt de wijziging geen gedrag, API of conventies, dan mag je opnieuw stoppen.`];
  if (failures.length === 0) return herinnering.length === 0 ? {} : block(`Herinnering (framework §8): ${herinnering.join('')}`);
  // Elke rode controle krijgt een eigen deel van de 40 regels: een lange lint- of testuitvoer drukt de typefout er niet uit.
  const budget = Math.max(1, Math.floor(MAX_LINES / failures.length) - 1);
  const report = failures.map(([name, result]) => `✗ ${String(name)}\n${typeof result === 'object' ? lastLines(result.output, budget) : ''}`);
  return block(`Nog niet groen (framework §8, Stop-hook):\n${[...report, ...herinnering].join('\n')}`);
}

/**
 * Een herinnering één keer per sessie: zonder sessie-id of `onthoud` altijd. Pas gevraagd als er iets te herinneren is.
 * @param {unknown} payload
 * @param {Deps} deps
 * @param {string} soort
 */
function eersteKeer(payload, deps, soort) {
  const sessie = get(payload, 'session_id');
  return typeof sessie !== 'string' || deps.onthoud === undefined || deps.onthoud(`${soort}-${sessie}`);
}

/**
 * Docs-drift zoals check:docs-drift (CI, alleen een waarschuwing): code in src/ gewijzigd zonder docs/ of CHANGELOG.md.
 * @param {readonly string[]} files
 * @returns {string | null}
 */
export function docsDrift(files) {
  const code = files.filter((file) => file.startsWith('src/') && !DRIFT_TEST.test(file) && !DRIFT_GEGENEREERD.has(file));
  if (code.length === 0 || files.some((file) => file.startsWith('docs/') || file === 'CHANGELOG.md')) return null;
  return `docs-drift: src/ wijzigt (${String(code.length)} bestand${code.length === 1 ? '' : 'en'}) zonder wijziging in docs/ of CHANGELOG.md; raakt dit gedrag, API of conventies, werk dan de doc in deze PR bij`;
}

/**
 * SubagentStop per rol: developer → gerichte Stop-feedback, zonder volledige eindgate; tester → lint en
 * typecheck groen in bestanden onder `testpaden` (fouten elders een niet-blokkerende melding, spec rolhek-weigerroute),
 * nieuwe tests falen alleen op asserties; reviewer → rapport met de kop "## Bevindingen", en bij een diff
 * in `db/`, `test/security/` of `e2e/` runnerbewijs op de sha van HEAD of een voorbehoud (spec ci-bewijs).
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
export function subagentStop(payload, deps) {
  const role = get(payload, 'agent_type');
  if (role === 'developer') return feedback(payload, deps, false);
  if (role === 'tester') return testerStop(deps);
  if (role === 'reviewer') return reviewerStop(payload, deps);
  return {};
}

/** @param {Deps} deps */
function testerStop(deps) {
  const changed = deps.changed();
  const tests = changed.filter((file) => /\.test\.tsx?$/.test(file) && !file.endsWith('.int.test.ts'));
  const { eigen, buiten } = testerControles(changed, deps);
  const melding = buiten.length === 0 ? null : `${BUITEN_ROL}: ${buiten.join(', ')}`;
  if (eigen.length > 0) return antwoord(`${EIGEN_ROOD}\n${lastLines(eigen.join('\n'))}`, melding);
  if (tests.length === 0) return antwoord(null, melding);
  const run = deps.run('pnpm', ['exec', 'vitest', 'run', '--reporter=json', `--outputFile.json=${TESTER_REPORT}`, ...tests]);
  const wrong = nonAssertionFailures(vitestReport(run.output, deps));
  if (wrong.length === 0) return antwoord(null, melding);
  // leerpunt #817: zonder leesbaar rapport zegt alleen de procesuitvoer waarom (time-out, crash, volle schijf).
  // De twee delen delen de 40 regels, zoals feedback() dat doet.
  const half = Math.floor(MAX_LINES / 2);
  const proces = wrong.every((regel) => GEEN_RAPPORT.has(regel)) ? `\n${lastLines(run.output, half)}` : '';
  return antwoord(`Tester: een nieuwe test faalt niet op een assertie (compileert hij, bestaat de import?):\n${lastLines(wrong.join('\n'), half)}${proces}`, melding);
}

// Spec rolhek-weigerroute (Ontwerp punt 4): de tester blokkeert alleen op fouten in bestanden die hij mag schrijven.
const EIGEN_ROOD = 'Tester: lint en typecheck moeten groen zijn in je eigen testbestanden.';
const BUITEN_ROL = 'Tester: buiten je rol (niet blokkerend; meld dit aan de hoofdsessie)';
const TSC_PAD = /^(.+?)(?:\(\d+,\d+\): |:\d+:\d+ - )error TS/;

/**
 * Een blok met reden, een melding (systemMessage, niet blokkerend), beide of geen van twee.
 * @param {string | null} reason
 * @param {string | null} melding
 * @returns {HookResult}
 */
function antwoord(reason, melding) {
  if (reason === null && melding === null) return {};
  const blok = reason === null ? {} : { decision: 'block', reason };
  return { stdout: JSON.stringify(melding === null ? blok : { ...blok, systemMessage: melding }) };
}

/**
 * Valt een pad onder `testpaden`? Zonder leesbare testpaden (anker onleesbaar) telt alles als eigen: dicht, het oude gedrag.
 * @param {string} rel
 * @param {readonly string[] | undefined} testpaden
 */
function eigenPad(rel, testpaden) {
  return testpaden === undefined || testpaden.some((glob) => globMatch(glob, rel));
}

/**
 * tsc één keer en eslint apart op de eigen en de overige gewijzigde lintbare bestanden: `eigen` zijn de blokkerende regels,
 * `buiten` de bestanden met fouten buiten de rol.
 * @param {readonly string[]} changed
 * @param {Deps} deps
 * @returns {{ eigen: string[], buiten: string[] }}
 */
function testerControles(changed, deps) {
  const code = changed.filter((file) => LINTABLE.test(file));
  // Eén keer lezen: in de hook is `testpaden` een getter die het anker leest.
  const testpaden = deps.testpaden;
  const tsc = tscDiagnostiek(deps.run('pnpm', ['exec', 'tsc', '-b']), testpaden, deps.root);
  const eigenCode = code.filter((file) => eigenPad(file, testpaden));
  const overig = code.filter((file) => !eigenPad(file, testpaden));
  const eigenLint = eslint(eigenCode, deps);
  const overigLint = eslint(overig, deps);
  const lintBuiten = overigLint === null ? [] : overig.filter((file) => overigLint.includes(file));
  const buiten = [...tsc.buiten, ...(overigLint === null ? [] : lintBuiten.length > 0 ? lintBuiten : overig)];
  return { eigen: [...tsc.eigen, ...(eigenLint === null ? [] : [eigenLint])], buiten: [...new Set(buiten)] };
}

/**
 * ESLint op een lijst bestanden: de uitvoer als hij rood is, anders (of zonder bestanden) null.
 * @param {readonly string[]} files
 * @param {Deps} deps
 */
function eslint(files, deps) {
  if (files.length === 0) return null;
  const result = deps.run('pnpm', ['exec', 'eslint', '--max-warnings', '0', '--no-warn-ignored', ...files]);
  return result.code === 0 ? null : result.output;
}

/**
 * De diagnostiek van een rode tsc: een regel met een pad onder `testpaden` (absoluut eerst relatief tegen de root) is eigen,
 * een regel zonder herkenbaar pad ook, net als een rode tsc zonder één `error TS`-regel (dicht).
 * @param {RunResult} result
 * @param {readonly string[] | undefined} testpaden
 * @param {string | undefined} root
 * @returns {{ eigen: string[], buiten: string[] }}
 */
function tscDiagnostiek(result, testpaden, root) {
  if (result.code === 0) return { eigen: [], buiten: [] };
  const regels = result.output.split('\n').filter((regel) => regel.includes('error TS'));
  if (regels.length === 0) return { eigen: [lastLines(result.output)], buiten: [] };
  /** @type {string[]} */
  const eigen = [];
  /** @type {string[]} */
  const buiten = [];
  for (const regel of regels) {
    const pad = TSC_PAD.exec(regel.trim())?.[1];
    const rel = pad === undefined ? undefined : relatief(pad, root);
    // Een pad dat absoluut blijft (buiten de root, symlink, geen root) is niet herkenbaar: dicht, dus eigen.
    if (rel === undefined || rel.startsWith('/') || eigenPad(rel, testpaden)) eigen.push(regel);
    else buiten.push(rel);
  }
  return { eigen, buiten };
}

/** @param {string} pad @param {string | undefined} root */
function relatief(pad, root) {
  return root !== undefined && pad.startsWith(`${root}/`) ? pad.slice(root.length + 1) : pad;
}

/** De meldingen van nonAssertionFailures als er geen leesbaar vitest-rapport is. */
const GEEN_RAPPORT = new Set(['geen uitvoer van vitest', 'onleesbare uitvoer van vitest']);

/** Vast uitvoerbestand voor het JSON-rapport: vitest 5 schrijft het daarheen en meldt op stdout alleen waar. */
const TESTER_REPORT = '.vitest/json/tester-run.json';

/**
 * Het JSON-rapport van de tester-run: uit het uitvoerbestand als vitest meldt dat hij dat schreef (een bestand van een eerdere
 * run telt dus niet), anders de uitvoer zelf (oudere vitest zet het rapport op stdout).
 * @param {string} output
 * @param {Deps} deps
 */
function vitestReport(output, deps) {
  return output.includes(TESTER_REPORT) ? (deps.read(TESTER_REPORT) ?? output) : output;
}

/**
 * Mislukte tests uit de JSON-reporter van Vitest die niet op een assertie falen (bijv. een import die niet bestaat).
 * @param {string} output
 * @returns {string[]}
 */
export function nonAssertionFailures(output) {
  const start = output.indexOf('{');
  if (start === -1) return ['geen uitvoer van vitest'];
  /** @type {unknown} */
  let report;
  try {
    report = JSON.parse(output.slice(start));
  } catch {
    return ['onleesbare uitvoer van vitest'];
  }
  const files = get(report, 'testResults');
  if (!Array.isArray(files)) return ['onleesbare uitvoer van vitest'];
  return files.flatMap((file) => fileFailures(file));
}

/** @param {unknown} file */
function fileFailures(file) {
  const name = String(get(file, 'name') ?? '?');
  const tests = get(file, 'assertionResults');
  // Een bestand zonder testresultaten maar met een foutmelding is niet geladen (syntax, import).
  if (!Array.isArray(tests) || tests.length === 0) {
    const message = get(file, 'message');
    return typeof message === 'string' && message !== '' ? [`${name}: ${message.split('\n')[0] ?? ''}`] : [];
  }
  return tests
    .filter((test) => get(test, 'status') === 'failed')
    .flatMap((test) => {
      const messages = get(test, 'failureMessages');
      const first = Array.isArray(messages) ? String(messages[0] ?? '') : '';
      return /AssertionError|expected/i.test(first) ? [] : [`${name} › ${String(get(test, 'title') ?? '?')}: ${first.split('\n')[0] ?? ''}`];
    });
}

// Spec ci-bewijs, Hergebruik en UX punt 1 (leerpunt #683): runner paths, evidence line and reservation. The report may be
// Dutch or English, each line as a whole in one language (spec english-conversion-expand/AC-24): per language one heading,
// one evidence line and one reservation from the concept `reviewReport` in bilingual.mjs; the messages name the Dutch form.
const [KOP, BEWIJS, GROEN, VOORBEHOUDEN] = conceptOf('reviewReport').pairs;
/** @param {0 | 1} taal */
const taalvorm = (taal) => ({
  kop: `## ${KOP?.[taal] ?? ''}`,
  bewijs: new RegExp(
    `^\\s*(?:[-*]\\s+)?${escape(BEWIJS?.[taal] ?? '')} (pnpm (?:test:db|ui:check)) ${escape(GROEN?.[taal] ?? '')} ([0-9a-f]{7,40})\\b`,
    'gm',
  ),
  voorbehoud: VOORBEHOUDEN?.[taal] ?? '',
});
const RAPPORT = [taalvorm(0), taalvorm(1)];
// The Dutch heading named in the block message; the concept's Dutch word gives the same heading (RAPPORT[0]).
const REVIEW_HEADING = '## Bevindingen';
const VOORBEHOUD = RAPPORT[0]?.voorbehoud ?? '';
const FENCE = '```';

/**
 * De runnerchecks die de diff vraagt, in vaste volgorde: `db/` of `test/security/` → `pnpm test:db`, `e2e/` → `pnpm ui:check`.
 * @param {readonly string[]} changed
 * @returns {string[]}
 */
function runnerChecks(changed) {
  const db = changed.some((file) => file.startsWith('db/') || file.startsWith('test/security/'));
  const e2e = changed.some((file) => file.startsWith('e2e/'));
  return [...(db ? ['pnpm test:db'] : []), ...(e2e ? ['pnpm ui:check'] : [])];
}

/** De tekst binnen codeblokken (tussen twee regels die met drie backticks beginnen). @param {string} message */
function codeblokken(message) {
  /** @type {string[]} */
  const binnen = [];
  let open = false;
  for (const regel of message.split('\n')) {
    if (regel.startsWith(FENCE)) open = !open;
    else if (open) binnen.push(regel);
  }
  return binnen.join('\n');
}

/**
 * De checks met een bewijsregel op de sha van HEAD; faalt `git rev-parse HEAD`, dan geen enkele.
 * @param {string} message
 * @param {Deps} deps
 * @returns {Set<string>}
 */
function bewezen(message, deps) {
  const head = deps.run('git', ['rev-parse', 'HEAD']);
  if (head.code !== 0) return new Set();
  const sha = head.output.trim();
  return new Set(RAPPORT.flatMap((vorm) => [...message.matchAll(vorm.bewijs)]).filter((match) => sha.startsWith(match[2] ?? '-')).map((match) => match[1] ?? ''));
}

/**
 * Reviewer: rapport met de kop "## Bevindingen"; raakt de diff een runnerpad, dan ook runnerbewijs per gevraagde check
 * of het voorbehoud met de checks in een codeblok (spec ci-bewijs/AC-1 t/m AC-3).
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
function reviewerStop(payload, deps) {
  const message = get(payload, 'last_assistant_message');
  if (typeof message !== 'string' || !RAPPORT.some((vorm) => message.includes(vorm.kop)))
    return block(`Reviewer: sluit af met het rapport onder de kop "${REVIEW_HEADING}" (per bevinding bestand:regel en het pad van invoer naar fout, of "Geen blokkerende bevindingen").`);
  const checks = runnerChecks(deps.changed());
  if (checks.length === 0) return {};
  const blok = codeblokken(message);
  if (RAPPORT.some((vorm) => message.includes(vorm.voorbehoud)) && checks.every((check) => blok.includes(check))) return {};
  const bewijs = bewezen(message, deps);
  if (checks.every((check) => bewijs.has(check))) return {};
  return block(
    `Reviewer: de diff raakt db/, test/security/ of e2e/ en het rapport heeft geen runnerbewijs (leerpunt #683). Zet per check een regel "Runnerbewijs: <check> groen op <sha van HEAD>" (uitvoer of CI-bewijs van de hoofdsessie), of schrijf "${VOORBEHOUD}" met de checks in een codeblok: het terminalblok voor de eigenaar. Gevraagd: ${checks.join(', ')}.`,
  );
}

/**
 * Haalt origin/main op en meldt een achterstand van de branch. Fail-open: een harde procestimeout, nooit om credentials
 * vragen (HTTPS-prompt; de timeout begrenst een SSH-passphrase, zonder het SSH-commando van de gebruiker te overschrijven), en zonder bekende origin/main (een app zonder remote) geen melding.
 * @param {Deps} deps
 * @returns {string}
 */
function mainLag(deps) {
  const fetched = deps.run('git', ['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {
    timeout: 5000,
    env: { GIT_TERMINAL_PROMPT: '0' },
  });
  const counts = deps.run('git', ['rev-list', '--left-right', '--count', 'refs/remotes/origin/main...HEAD']);
  if (counts.code !== 0) return '';
  const behind = Number(counts.output.trim().split(/\s+/)[0]);
  const stale = fetched.code === 0 ? '' : 'origin/main ophalen mislukt (stand van de laatste fetch). ';
  if (!Number.isFinite(behind) || behind === 0) return stale.trim();
  return `${stale}Let op: ${behind} commits achter op origin/main; haal ze binnen voor je bouwt (git merge origin/main, nooit rebase; in de cloud met --no-commit en dan git commit -F, zie docs/operations/recepten.md).`;
}

const CHECK_GROEN = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const CHECK_ROOD = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR']);
const PR_STAAT = new Map([['OPEN', 'open'], ['MERGED', 'gemerged'], ['CLOSED', 'gesloten']]);
const PR_REVIEW = new Map([['APPROVED', 'goedgekeurd'], ['CHANGES_REQUESTED', 'wijzigingen gevraagd'], ['REVIEW_REQUIRED', 'review nodig']]);

/** CheckRun (`name`, `status`, `conclusion`) of StatusContext (`context`, `state`) → groen, rood of bezig. @param {unknown} check */
function checkUitslag(check) {
  const uitslag = get(check, 'conclusion') ?? get(check, 'state');
  if (typeof uitslag === 'string' && CHECK_ROOD.has(uitslag)) return 'rood';
  return typeof uitslag === 'string' && CHECK_GROEN.has(uitslag) ? 'groen' : 'bezig';
}

/** @param {unknown} lijst */
function checksTekst(lijst) {
  if (!Array.isArray(lijst) || lijst.length === 0) return 'geen checks';
  const rood = lijst.filter((check) => checkUitslag(check) === 'rood').map((check) => String(get(check, 'name') ?? get(check, 'context') ?? '?'));
  const groen = lijst.filter((check) => checkUitslag(check) === 'groen').length;
  const bezig = lijst.length - groen - rood.length;
  return `checks ${String(groen)} groen, ${String(rood.length)} rood${rood.length === 0 ? '' : ` (${rood.join(', ')})`}, ${String(bezig)} bezig`;
}

/**
 * De open PR van de branch in één regel, uit `gh pr view --json number,state,isDraft,reviewDecision,statusCheckRollup`;
 * onleesbaar → ''.
 * @param {string} output
 * @returns {string}
 */
export function prStatus(output) {
  /** @type {unknown} */
  let pr;
  try {
    pr = JSON.parse(output);
  } catch {
    return '';
  }
  const nummer = get(pr, 'number');
  if (typeof nummer !== 'number') return '';
  const staat = String(get(pr, 'state') ?? '');
  const review = PR_REVIEW.get(String(get(pr, 'reviewDecision') ?? ''));
  const kop = `PR #${String(nummer)} (${PR_STAAT.get(staat) ?? staat.toLowerCase()}${get(pr, 'isDraft') === true ? ', concept' : ''})`;
  const regel = `${kop}: ${checksTekst(get(pr, 'statusCheckRollup'))}${review === undefined ? '' : `; review: ${review}`}`;
  return staat === 'MERGED' ? `${regel} — gemerged: begin nieuw werk vanaf een verse origin/main` : regel;
}

/** De PR-regel voor een featurebranch; gh met een harde timeout en zonder prompt, fail-open. @param {Deps} deps @param {string} branch */
function prRegel(deps, branch) {
  if (branch === 'main' || branch === 'HEAD' || branch === '') return '';
  const gh = deps.run('gh', ['pr', 'view', '--json', 'number,state,isDraft,reviewDecision,statusCheckRollup'], {
    timeout: 5000,
    env: { GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  return gh.code === 0 ? prStatus(gh.output) : '';
}

/**
 * De doctor in één regel als elke ✗ "niet bereikbaar" is (stack uit): de ✗-regels en hun `→`-vervolg worden
 * `stack uit: <namen> — …`; waarschuwingen blijven staan. Een mix met een andere fout blijft ongewijzigd.
 * @param {string} uitvoer
 */
export function doctorKort(uitvoer) {
  const regels = uitvoer.split('\n');
  const fouten = regels.filter((regel) => regel.startsWith('✗'));
  const namen = fouten.map((regel) => /^✗ (.+) niet bereikbaar/.exec(regel)?.[1]);
  if (namen.some((naam) => naam === undefined)) return uitvoer;
  // ✓ (alles werkt) is geen waarschuwing; een → valt alleen weg als hij direct op een weggelaten ✗ volgt.
  const rest = regels.filter((regel, i) => !regel.startsWith('✓') && !regel.startsWith('✗') && !(/^\s*→/.test(regel) && regels[i - 1]?.startsWith('✗') === true));
  const uit = fouten.length === 0 ? [] : [`stack uit: ${namen.join(', ')} — de eigenaar start hem met pnpm dev`];
  return [...rest, ...uit].filter((regel) => regel !== '').join('\n');
}

// Spec cloud-netwerkvorm (Ontwerp punt 6): de vormen die in een cloudsessie buiten de sandbox draaien.
const CLOUD_REGEL =
  'Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `mcp__github__create_pull_request`, elk als los commando.';

/**
 * Spec rolhek-leerpunten/AC-7 (#962): de ankerpatronen die in de lokale settings ontbreken, in ankervolgorde; zonder lokale
 * lijst (geen `CLAUDE_PROJECT_DIR`) of zonder verschil geen melding.
 * @param {Deps['netwerkvormen']} netwerkvormen
 */
function netwerkDrift(netwerkvormen) {
  const lokaal = netwerkvormen?.lokaal;
  if (netwerkvormen === undefined || lokaal === undefined) return '';
  const ontbreekt = netwerkvormen.anker.filter((patroon) => !lokaal.includes(patroon));
  if (ontbreekt.length === 0) return '';
  return `De lokale .claude/settings.json wijkt af van main in sandbox.excludedCommands (ontbreekt: ${ontbreekt.join(', ')}); commit en push in de vorm die het rolhek eist draaien dan in de sandbox. Eigenaar: werk de hoofdcheckout bij naar main (spec rolhek-leerpunten/AC-7).`;
}

/**
 * SessionStart: de feiten als context (framework §8): branch, achterstand op main, open PR, open wijzigingen, een mislukte
 * e2e-uitslag en de doctor (stack uit in één regel); geen specslijst (die vraagt een agent met `feiten.mjs specs`). In een
 * cloudsessie (`CLAUDE_CODE_REMOTE=true` in `deps.env`) ook de Cloud-regel (spec cloud-netwerkvorm/AC-10).
 * @param {Deps} deps
 * @returns {HookResult}
 */
export function sessionStart(deps) {
  const branch = deps.run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).output.trim();
  const changed = deps.changed();
  const lastRun = deps.read('.runner-output/test-results/.last-run.json');
  const e2e = lastRun === null ? undefined : (/"status":\s*"(\w+)"/.exec(lastRun)?.[1] ?? 'onbekend');
  const status = e2e === undefined || e2e === 'passed' ? '' : `laatste e2e: ${e2e}`;
  const doctor = doctorKort(deps.run('scripts/doctor.sh', ['--quick']).output.trim());
  const versie = deps.run('claude', ['--version'], { timeout: 5000 });
  const claude = claudeVersieMelding(versie.code === 0 ? versie.output : null).join('\n');
  return {
    stdout: [
      `Branch: ${branch}${branch === 'main' ? ' (begin nieuw werk met `git fetch origin main && git switch --no-track -c <naam> origin/main`)' : ''}`,
      mainLag(deps),
      prRegel(deps, branch),
      `Gewijzigde bestanden: ${changed.length === 0 ? 'geen' : changed.slice(0, 20).join(', ')}`,
      status,
      doctor,
      claude,
      deps.env?.['CLAUDE_CODE_REMOTE'] === 'true' ? CLOUD_REGEL : '',
      netwerkDrift(deps.netwerkvormen),
      'Vraag alleen taakrelevante feiten: node scripts/kit/feiten.mjs gates specs fase; componenten alleen bij UI (framework §8).',
    ]
      .filter((line) => line !== '')
      .join('\n'),
  };
}
