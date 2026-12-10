// The workflow hooks of framework §8 (ADR 0045/0057), except the role gate: after every edit, targeted stop feedback for
// the builder, the stop check of tester and reviewer, and the facts at the start of a session. Pure: every command goes via
// `deps.run`, so that test/hooks/werkstraat.test.ts proves every decision without real pnpm or git.
// Never a database. Network only for the fetch of session-start (hard timeout, never ask for credentials); the rest is
// lint, typecheck, related unit tests and git. The full gate:fast stays in pre-push and CI.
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
 * `testpaden`: the test paths from the anchor (spec rolhek-weigerroute); `undefined` if the anchor is unreadable: then the
 * tester stop blocks on every red tsc or eslint (closed). `root`: the worktree root, to make absolute tsc paths relative.
 * `netwerkvormen`: `sandbox.excludedCommands` from the anchor and from the settings in `CLAUDE_PROJECT_DIR` (`lokaal`,
 * `undefined` without that directory); session-start reports the patterns missing locally (spec rolhek-leerpunten/AC-7).
 * `onthoud`: true if the key is new (and records it), false if it was already there; without `onthoud` everything counts
 * as new.
 * `env`: the environment of the hook process (the caller passes `process.env`); without `env` no Cloud line (spec
 * cloud-netwerkvorm).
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
// The same line as driftWaarschuwing in scripts/kit/check-docs-drift.mjs; the hooks run from main and load only rails/hooks.
const DRIFT_GEGENEREERD = new Set(['src/web/routeTree.gen.ts', 'src/api/db/schema.ts']);
const DRIFT_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * The last lines of an output (framework §8: ≤ 40 lines back to the model).
 * @param {string} text
 * @param {number} [count]
 */
export function lastLines(text, count = MAX_LINES) {
  return text.trimEnd().split('\n').slice(-count).join('\n');
}

/**
 * Changed and new files from `git status --porcelain` (not deleted ones).
 * @param {string} porcelain
 */
export function changedFromStatus(porcelain) {
  return porcelain
    .split('\n')
    .filter((line) => line.length > 3 && !line.startsWith(' D') && !line.startsWith('D '))
    .map((line) => line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''));
}

/**
 * The files the Stop feedback is about: the worktree plus what the branch committed since origin/main, so that committed
 * code with a clean worktree is still checked. Without origin/main (merge-base fails) only the worktree.
 * Deleted files (`exists` false) drop out.
 * @param {Deps['run']} run
 * @param {(rel: string) => boolean} exists
 * @returns {string[]}
 */
export function changedFiles(run, exists) {
  // No quoted paths: quotePath off for status (non-ASCII literally), -z for diff (also spaces and quotation marks).
  const status = run('git', ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all']);
  const local = changedFromStatus(status.output);
  // Full name: a local branch `origin/main` may not shrink the set of checked files (lesson #932).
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

/** Plain context for Claude (exit 0): `additionalContext` of a hook. @param {string} event @param {string} tekst */
function context(event, tekst) {
  return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: tekst } }) };
}

/** @param {string} reason */
function block(reason) {
  return { stdout: JSON.stringify({ decision: 'block', reason }) };
}

/**
 * PostToolUse (Edit/Write): Prettier writes the file neatly, ESLint reports what is left (exit 2: Claude sees it).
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
  // lesson #817: a Prettier error (e.g. a syntax error) is reported, also in a file ESLint does not see.
  if (prettier.code !== 0) return { exit: 2, stderr: `Prettier in ${rel}:\n${lastLines(prettier.output)}` };
  if (!LINTABLE.test(rel)) return {};
  const lint = deps.run('pnpm', ['exec', 'eslint', '--max-warnings', '0', '--no-warn-ignored', rel]);
  return lint.code === 0 ? {} : { exit: 2, stderr: `ESLint in ${rel}:\n${lastLines(lint.output)}` };
}

/**
 * Stop: typecheck, lint and the related unit tests on the touched files, plus one reminder on docs drift. Stops at once on
 * stop_hook_active (no loop), in plan mode or without changed code.
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
export function stop(payload, deps) {
  return feedback(payload, deps, true);
}

/**
 * The targeted feedback of Stop and developer SubagentStop; only the main session gets the docs-drift reminder (it ships
 * the PR), a developer handover does not.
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
  // Only on Stop (AC-13 compacte-kennisbasis-rails); a payload without an event is the Stop call of the hook.
  const event = get(payload, 'hook_event_name');
  const drift = herinneren && (event === undefined || event === 'Stop') ? docsDrift(changed) : null;
  const herinnering = drift === null || !eersteKeer(payload, deps, 'docs-drift') ? [] : [`${drift}. Raakt de wijziging geen gedrag, API of conventies, dan mag je opnieuw stoppen.`];
  if (failures.length === 0) return herinnering.length === 0 ? {} : block(`Herinnering (framework §8): ${herinnering.join('')}`);
  // Every red check gets its own share of the 40 lines: a long lint or test output does not push the type error out.
  const budget = Math.max(1, Math.floor(MAX_LINES / failures.length) - 1);
  const report = failures.map(([name, result]) => `✗ ${String(name)}\n${typeof result === 'object' ? lastLines(result.output, budget) : ''}`);
  return block(`Nog niet groen (framework §8, Stop-hook):\n${[...report, ...herinnering].join('\n')}`);
}

/**
 * A reminder once per session: without a session id or `onthoud` always. Only asked once there is something to remind of.
 * @param {unknown} payload
 * @param {Deps} deps
 * @param {string} soort
 */
function eersteKeer(payload, deps, soort) {
  const sessie = get(payload, 'session_id');
  return typeof sessie !== 'string' || deps.onthoud === undefined || deps.onthoud(`${soort}-${sessie}`);
}

/**
 * Docs drift like check:docs-drift (CI, only a warning): code in src/ changed without docs/ or CHANGELOG.md.
 * @param {readonly string[]} files
 * @returns {string | null}
 */
export function docsDrift(files) {
  const code = files.filter((file) => file.startsWith('src/') && !DRIFT_TEST.test(file) && !DRIFT_GEGENEREERD.has(file));
  if (code.length === 0 || files.some((file) => file.startsWith('docs/') || file === 'CHANGELOG.md')) return null;
  return `docs-drift: src/ wijzigt (${String(code.length)} bestand${code.length === 1 ? '' : 'en'}) zonder wijziging in docs/ of CHANGELOG.md; raakt dit gedrag, API of conventies, werk dan de doc in deze PR bij`;
}

/**
 * SubagentStop per role: developer → targeted Stop feedback, without a full final gate; tester → lint and typecheck green
 * in files under `testpaden` (errors elsewhere a non-blocking notice, spec rolhek-weigerroute), new tests fail only on
 * assertions; reviewer → report with the heading "## Bevindingen", and for a diff in `db/`, `test/security/` or `e2e/`
 * runner evidence on the sha of HEAD or a reservation (spec ci-bewijs).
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
  // lesson #817: without a readable report only the process output says why (timeout, crash, full disk).
  // The two parts share the 40 lines, as feedback() does.
  const half = Math.floor(MAX_LINES / 2);
  const proces = wrong.every((regel) => GEEN_RAPPORT.has(regel)) ? `\n${lastLines(run.output, half)}` : '';
  return antwoord(`Tester: een nieuwe test faalt niet op een assertie (compileert hij, bestaat de import?):\n${lastLines(wrong.join('\n'), half)}${proces}`, melding);
}

// Spec rolhek-weigerroute ("Ontwerp" point 4): the tester blocks only on errors in files it may write.
const EIGEN_ROOD = 'Tester: lint en typecheck moeten groen zijn in je eigen testbestanden.';
const BUITEN_ROL = 'Tester: buiten je rol (niet blokkerend; meld dit aan de hoofdsessie)';
const TSC_PAD = /^(.+?)(?:\(\d+,\d+\): |:\d+:\d+ - )error TS/;

/**
 * A block with a reason, a notice (systemMessage, not blocking), both or neither.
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
 * Does a path fall under `testpaden`? Without readable test paths (anchor unreadable) everything counts as own: closed, the
 * old behaviour.
 * @param {string} rel
 * @param {readonly string[] | undefined} testpaden
 */
function eigenPad(rel, testpaden) {
  return testpaden === undefined || testpaden.some((glob) => globMatch(glob, rel));
}

/**
 * tsc once and eslint separately on the own and the other changed lintable files: `eigen` are the blocking lines, `buiten`
 * the files with errors outside the role.
 * @param {readonly string[]} changed
 * @param {Deps} deps
 * @returns {{ eigen: string[], buiten: string[] }}
 */
function testerControles(changed, deps) {
  const code = changed.filter((file) => LINTABLE.test(file));
  // Read once: in the hook `testpaden` is a getter that reads the anchor.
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
 * ESLint on a list of files: the output if it is red, otherwise (or without files) null.
 * @param {readonly string[]} files
 * @param {Deps} deps
 */
function eslint(files, deps) {
  if (files.length === 0) return null;
  const result = deps.run('pnpm', ['exec', 'eslint', '--max-warnings', '0', '--no-warn-ignored', ...files]);
  return result.code === 0 ? null : result.output;
}

/**
 * The diagnostics of a red tsc: a line with a path under `testpaden` (an absolute one first made relative to the root) is
 * own, a line without a recognisable path too, as is a red tsc without a single `error TS` line (closed).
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
    // A path that stays absolute (outside the root, symlink, no root) is not recognisable: closed, so own.
    if (rel === undefined || rel.startsWith('/') || eigenPad(rel, testpaden)) eigen.push(regel);
    else buiten.push(rel);
  }
  return { eigen, buiten };
}

/** @param {string} pad @param {string | undefined} root */
function relatief(pad, root) {
  return root !== undefined && pad.startsWith(`${root}/`) ? pad.slice(root.length + 1) : pad;
}

/** The messages of nonAssertionFailures if there is no readable vitest report. */
const GEEN_RAPPORT = new Set(['geen uitvoer van vitest', 'onleesbare uitvoer van vitest']);

/** Fixed output file for the JSON report: vitest 5 writes it there and reports on stdout only where. */
const TESTER_REPORT = '.vitest/json/tester-run.json';

/**
 * The JSON report of the tester run: from the output file if vitest reports that it wrote it (so a file of an earlier run
 * does not count), otherwise the output itself (older vitest puts the report on stdout).
 * @param {string} output
 * @param {Deps} deps
 */
function vitestReport(output, deps) {
  return output.includes(TESTER_REPORT) ? (deps.read(TESTER_REPORT) ?? output) : output;
}

/**
 * Failed tests from the Vitest JSON reporter that do not fail on an assertion (e.g. an import that does not exist).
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
  // A file without test results but with an error message was not loaded (syntax, import).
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

// Spec ci-bewijs, Reuse and UX point 1 (lesson #683): runner paths, evidence line and reservation. The report may be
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
 * The runner checks the diff asks for, in fixed order: `db/` or `test/security/` → `pnpm test:db`, `e2e/` → `pnpm ui:check`.
 * @param {readonly string[]} changed
 * @returns {string[]}
 */
function runnerChecks(changed) {
  const db = changed.some((file) => file.startsWith('db/') || file.startsWith('test/security/'));
  const e2e = changed.some((file) => file.startsWith('e2e/'));
  return [...(db ? ['pnpm test:db'] : []), ...(e2e ? ['pnpm ui:check'] : [])];
}

/** The text inside code blocks (between two lines that start with three backticks). @param {string} message */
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
 * The checks with an evidence line on the sha of HEAD; if `git rev-parse HEAD` fails, none.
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
 * Reviewer: report with the heading "## Bevindingen"; if the diff touches a runner path, also runner evidence per asked
 * check or the reservation with the checks in a code block (spec ci-bewijs/AC-1 to AC-3).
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
 * Fetches origin/main and reports how far the branch is behind. Fail-open: a hard process timeout, never ask for
 * credentials (HTTPS prompt; the timeout bounds an SSH passphrase, without overriding the user's SSH command), and without
 * a known origin/main (an app without a remote) no notice.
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

/** CheckRun (`name`, `status`, `conclusion`) or StatusContext (`context`, `state`) → green, red or running. @param {unknown} check */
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
 * The open PR of the branch in one line, from `gh pr view --json number,state,isDraft,reviewDecision,statusCheckRollup`;
 * unreadable → ''.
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

/** The PR line for a feature branch; gh with a hard timeout and without a prompt, fail-open. @param {Deps} deps @param {string} branch */
function prRegel(deps, branch) {
  if (branch === 'main' || branch === 'HEAD' || branch === '') return '';
  const gh = deps.run('gh', ['pr', 'view', '--json', 'number,state,isDraft,reviewDecision,statusCheckRollup'], {
    timeout: 5000,
    env: { GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  return gh.code === 0 ? prStatus(gh.output) : '';
}

/**
 * The doctor in one line if every ✗ is "not reachable" (stack down; the Dutch form "niet bereikbaar" of an older
 * doctor is read too, until phase 9): the ✗ lines and their `→` follow-up become `stack uit: <namen> — …`; warnings
 * stay. A mix with another error stays unchanged.
 * @param {string} uitvoer
 */
export function doctorKort(uitvoer) {
  const regels = uitvoer.split('\n');
  const fouten = regels.filter((regel) => regel.startsWith('✗'));
  const namen = fouten.map((regel) => /^✗ (.+) (?:not reachable|niet bereikbaar)/.exec(regel)?.[1]);
  if (namen.some((naam) => naam === undefined)) return uitvoer;
  // ✓ (everything works) is no warning; a → drops out only if it directly follows an omitted ✗.
  const rest = regels.filter((regel, i) => !regel.startsWith('✓') && !regel.startsWith('✗') && !(/^\s*→/.test(regel) && regels[i - 1]?.startsWith('✗') === true));
  const uit = fouten.length === 0 ? [] : [`stack uit: ${namen.join(', ')} — de eigenaar start hem met pnpm dev`];
  return [...rest, ...uit].filter((regel) => regel !== '').join('\n');
}

// Spec cloud-netwerkvorm (Design point 6): the forms that run outside the sandbox in a cloud session.
const CLOUD_REGEL =
  'Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `mcp__github__create_pull_request`, elk als los commando.';

/**
 * Spec rolhek-leerpunten/AC-7 (#962): the anchor patterns missing in the local settings, in anchor order; without a local
 * list (no `CLAUDE_PROJECT_DIR`) or without a difference no notice.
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
 * SessionStart: the facts as context (framework §8): branch, how far behind main, open PR, open changes, a failed e2e
 * result and the doctor (stack down in one line); no spec list (an agent asks for it with `feiten.mjs specs`). In a cloud
 * session (`CLAUDE_CODE_REMOTE=true` in `deps.env`) also the Cloud line (spec cloud-netwerkvorm/AC-10).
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
