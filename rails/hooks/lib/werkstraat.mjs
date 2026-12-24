// The workflow hooks of framework §8 (ADR 0045/0057), except the role gate: after every edit, targeted stop feedback for
// the builder, the stop check of tester and reviewer, and the facts at the start of a session. Pure: every command goes via
// `deps.run`, so that test/hooks/werkstraat.test.ts proves every decision without real pnpm or git.
// Never a database. Network only for the fetch of session-start (hard timeout, never ask for credentials); the rest is
// lint, typecheck, related unit tests and git. The fast gates stay in pre-push (gate:push, scoped) and CI (the whole gate:fast).
import { conceptOf, escape } from './bilingual.mjs';
import { claudeVersieMelding } from './claude-versie.mjs';
import { signalsLine } from './meting.mjs';
import { globMatch } from './padtabel.mjs';
import { packageHash, verdictOf } from './review-verdict.mjs';
import { answerCheck, unfenced } from './signal-answers.mjs';

/**
 * @typedef {{ code: number, output: string }} RunResult
 * @typedef {{ timeout?: number, env?: Record<string, string> }} RunOptions
 * @typedef {{ run: (command: string, args: readonly string[], options?: RunOptions) => RunResult, changed: () => string[],
 *   read: (rel: string) => string | null, onthoud?: (sleutel: string) => boolean,
 *   env?: Readonly<Record<string, string | undefined>>,
 *   netwerkvormen?: { anker: readonly string[], lokaal: readonly string[] | undefined } | undefined,
 *   testpaden?: readonly string[] | undefined, root?: string | undefined,
 *   reviewPackage?: () => { name: string, text: string } | null, record?: (line: Record<string, unknown>) => void,
 *   recordVerdict?: (record: import('./review-verdict.mjs').VerdictRecord) => string | null,
 *   worktreeChanges?: () => string[] | null }} Deps
 * `recordVerdict`: records a reviewer verdict, null or the cause (spec reviewer-verdict); without it none is asked or
 * recorded. `worktreeChanges`: the blocking changes of the worktree, null when unreadable.
 * `reviewPackage`: the review package of the head in `.reviewpakket/` (name and text), `null` without one; without the
 * function the reviewer stop skips the Signals check (spec signal-answers/AC-6). `record`: appends one metrics line (AC-7).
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
  'migration changed: run `pnpm db:generate`, so that db/schema.snapshot.sql, src/api/db/schema.ts and ' +
  'src/core/api/db/schema.ts follow ' +
  '(check:snapshot in gate:slow checks that). Without docker (cloud): push, wait for the red check:snapshot and run ' +
  '`pnpm pr:snapshot <nr>` (or `pnpm db:generate --van-pr <nr>`, which asks) (docs/operations/agent-doorloop.md, "Migratie in de cloud"). New table: RLS enabled and forced, grants and a pgTAP test per policy (AGENTS.md).';
// The same line as driftWaarschuwing in scripts/kit/check-docs-drift.mjs; the hooks run from main and load only rails/hooks.
const DRIFT_GEGENEREERD = new Set([
  'src/web/routeTree.gen.ts',
  'src/api/db/schema.ts',
  'src/core/api/db/schema.ts',
]);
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
 * The value git printed: `run` gives stdout and stderr as one output, so a warning follows on the next lines.
 * @param {string} output
 */
function firstLine(output) {
  return output.split('\n', 1)[0]?.trim() ?? '';
}

/** The full sha a git command printed, or null. @param {RunResult} result */
function shaOf(result) {
  const sha = firstLine(result.output);
  return result.code === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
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
  const diff = run('git', ['diff', '-z', '--name-only', '--diff-filter=d', `${firstLine(base.output)}...HEAD`]);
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
 * stop_hook_active (no loop), in plan mode or without changed code. Checks nothing while a builder runs in the background
 * (spec stop-waits-for-builder); that sits here and not in `feedback`, which the developer's SubagentStop shares.
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
export function stop(payload, deps) {
  return builderRuns(payload) ? {} : feedback(payload, deps, true);
}

/**
 * Does a role that writes code (developer, tester) still run in the background? Anything unreadable counts as no, so doubt
 * leads to checking.
 * @param {unknown} payload
 */
function builderRuns(payload) {
  const tasks = get(payload, 'background_tasks');
  if (!Array.isArray(tasks)) return false;
  return tasks.some((task) => {
    const role = get(task, 'agent_type');
    return get(task, 'type') === 'subagent' && (role === 'developer' || role === 'tester');
  });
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
  const herinnering = drift === null || !eersteKeer(payload, deps, 'docs-drift') ? [] : [`${drift}. If the change touches no behaviour, API or conventions, you may stop again.`];
  if (failures.length === 0) return herinnering.length === 0 ? {} : block(`Reminder (framework §8): ${herinnering.join('')}`);
  // Every red check gets its own share of the 40 lines: a long lint or test output does not push the type error out.
  const budget = Math.max(1, Math.floor(MAX_LINES / failures.length) - 1);
  const report = failures.map(([name, result]) => `✗ ${String(name)}\n${typeof result === 'object' ? lastLines(result.output, budget) : ''}`);
  return block(`Not green yet (framework §8, Stop hook):\n${[...report, ...herinnering].join('\n')}`);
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
  return `docs-drift: src/ changes (${String(code.length)} file${code.length === 1 ? '' : 's'}) without a change in docs/ or CHANGELOG.md; if this touches behaviour, API or conventions, update the doc in this PR`;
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
  return antwoord(`Tester: a new test does not fail on an assertion (does it compile, does the import exist?):\n${lastLines(wrong.join('\n'), half)}${proces}`, melding);
}

// Spec rolhek-weigerroute ("Ontwerp" point 4): the tester blocks only on errors in files it may write.
const EIGEN_ROOD = 'Tester: lint and typecheck must be green in your own test files.';
const BUITEN_ROL = 'Tester: outside your role (not blocking; report this to the main session)';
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
const GEEN_RAPPORT = new Set(['no output from vitest', 'unreadable output from vitest']);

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
  if (start === -1) return ['no output from vitest'];
  /** @type {unknown} */
  let report;
  try {
    report = JSON.parse(output.slice(start));
  } catch {
    return ['unreadable output from vitest'];
  }
  const files = get(report, 'testResults');
  if (!Array.isArray(files)) return ['unreadable output from vitest'];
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
// one evidence line and one reservation from the concept `reviewReport` in bilingual.mjs; the messages name the English form.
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
// The heading named in the block message: the English word of the concept (RAPPORT[1]); the reader reads both.
const REVIEW_HEADING = '## Findings';
const VOORBEHOUD = RAPPORT[1]?.voorbehoud ?? '';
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

// Spec signal-answers/AC-5 and AC-6: the answer word named in the block message is the English word of the fifth
// `reviewReport` pair (the reader accepts both); the notice is a systemMessage, never a block.
const ANSWER_NONE = conceptOf('reviewReport').pairs[4]?.[1] ?? '';
const NO_PACKAGE_NOTICE =
  'Reviewer: no review package for this head, so the Signals answers were not checked (run node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" before the review).';

/**
 * The Signals check of a reviewer stop (signal-answers/AC-5 to AC-7): without `deps.reviewPackage` nothing happens; with
 * it one metrics line is recorded and a non-zero line without an answer gives the block reason, no package the notice.
 * @param {unknown} payload @param {string} message the report @param {Deps} deps
 * @returns {{ reason: string | null, notice: string | null }}
 */
function signalsCheck(payload, message, deps) {
  if (deps.reviewPackage === undefined) return { reason: null, notice: null };
  const found = deps.reviewPackage();
  const check = found === null ? null : answerCheck(found.text, message);
  const n = check?.nonZero.length ?? 0;
  const unanswered = check?.unanswered ?? [];
  /** @type {0 | 1} */
  const p = found === null ? 0 : 1;
  const counts = { n, ans: n - unanswered.length, o: check?.circumventions.length ?? 0, p };
  deps.record?.(signalsLine(payload, counts, new Date()));
  if (found === null) return { reason: null, notice: NO_PACKAGE_NOTICE };
  if (unanswered.length === 0) return { reason: null, notice: null };
  return {
    reason: `Reviewer: answer every non-zero line of ## Signals in .reviewpakket/${found.name} on its own line: \`<label>: ${ANSWER_NONE}\` or \`<label>: signal <file>:<line>\`. Unanswered: ${unanswered.join(', ')}.`,
    notice: null,
  };
}

/**
 * The block reason of the runner evidence (spec ci-bewijs/AC-1 to AC-3), or null when the diff asks for none or the
 * report has it.
 * @param {string} message @param {Deps} deps
 * @returns {string | null}
 */
function runnerReason(message, deps) {
  const checks = runnerChecks(deps.changed());
  if (checks.length === 0) return null;
  const blok = codeblokken(message);
  if (RAPPORT.some((vorm) => message.includes(vorm.voorbehoud)) && checks.every((check) => blok.includes(check))) return null;
  const bewijs = bewezen(message, deps);
  if (checks.every((check) => bewijs.has(check))) return null;
  return `Reviewer: the diff touches db/, test/security/ or e2e/ and the report has no runner evidence (lesson #683). Put per check a line "Runner evidence: <check> green on <sha of HEAD>" (output or CI evidence from the main session), or write "${VOORBEHOUD}" with the checks in a code block: the terminal block for the owner. Asked: ${checks.join(', ')}.`;
}

// Spec reviewer-verdict, point 4: the verdict messages, verbatim.
const NO_VERDICT_LINE =
  'Reviewer: end with exactly one verdict line, alone on its line and outside a code block: "Verdict: approved <sha>", "Verdict: approved subject to runner checks <sha>" or "Verdict: blocked <sha>", with the sha of the head you reviewed (7 to 40 characters); for a spec or brief review before the build "Verdict: spec only".';
const BLOCKING_NEXT_TO_APPROVAL =
  'Reviewer: an approving verdict cannot stand next to a list item that starts with "blocking": start a handled finding with "resolved", or write "Verdict: blocked <sha>".';
const notRecorded = (/** @type {string} */ verdict, /** @type {string} */ cause) =>
  `Reviewer: verdict "${verdict}" not recorded: ${cause}. An unrecorded verdict is never an approval.`;
const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/;
const BLOCKING_WORD = /^[*_`]*blocking(?![a-z0-9])(.*)$/i;
const ONLY_NONE = /^[*_`:\s]*none[*_`]*\.?[*_`\s]*$/i;
const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** A list item outside a code block that starts with "blocking" and says more than "none" (AC-3). @param {string} message */
function namesBlocking(message) {
  return unfenced(message).some((line) => {
    const rest = BLOCKING_WORD.exec(LIST_ITEM.exec(line)?.[1] ?? '')?.[1];
    return rest !== undefined && !ONLY_NONE.test(rest);
  });
}

/** @param {unknown} payload */
function agentId(payload) {
  const id = get(payload, 'agent_id');
  return typeof id === 'string' && AGENT_ID.test(id) ? id : null;
}

/** The HEAD of the session's worktree, or null. @param {Deps} deps */
function headOf(deps) {
  return shaOf(deps.run('git', ['rev-parse', 'HEAD']));
}

/**
 * Records a `blocked` verdict under the commit its sha names, whatever HEAD is (AC-7); returns the notice when it is not
 * recorded.
 * @param {unknown} payload @param {string} sha @param {Deps} deps
 * @returns {string | null}
 */
function recordBlock(payload, sha, deps) {
  if (deps.recordVerdict === undefined) return null;
  const named = deps.run('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${sha}^{commit}`]);
  const head = shaOf(named);
  if (head === null) return notRecorded('blocked', `${sha} is no commit in this clone`);
  const found = headOf(deps) === head ? (deps.reviewPackage?.() ?? null) : null;
  const hash = found === null ? null : packageHash(found.text);
  const cause = deps.recordVerdict({ head, agent: agentId(payload) ?? 'unknown', verdict: 'blocked', package: hash });
  return cause === null ? null : notRecorded('blocked', cause);
}

/**
 * Records an approving verdict only when everything holds (AC-5, AC-6), the causes in the order of the spec; returns the
 * notice when it is not recorded.
 * @param {unknown} payload
 * @param {{ verdict: 'approved' | 'approved subject to runner checks', sha: string }} given
 * @param {Deps} deps
 * @returns {string | null}
 */
function recordApproval(payload, { verdict, sha }, deps) {
  if (deps.recordVerdict === undefined) return null;
  const refused = (/** @type {string} */ cause) => notRecorded(verdict, cause);
  const head = headOf(deps);
  if (head === null) return refused('HEAD cannot be read');
  if (!head.startsWith(sha))
    return refused(
      `it names ${sha.slice(0, 7)} and HEAD of the session's worktree is ${head.slice(0, 7)}; start the session in the worktree of the branch and have HEAD reviewed`,
    );
  const agent = agentId(payload);
  if (agent === null) return refused('the hook got no agent id');
  const found = deps.reviewPackage?.() ?? null;
  if (found === null) return refused('no review package for this head');
  if (deps.worktreeChanges?.()?.length !== 0)
    return refused('uncommitted changes in the worktree, or git status or the trusted base cannot be read');
  const cause = deps.recordVerdict({ head, agent, verdict, package: packageHash(found.text) });
  return cause === null ? null : refused(cause);
}

/** "Verdict: approved" needs an evidence line per asked check, a reservation is not enough (AC-4). @param {string} message @param {Deps} deps */
function evidenceReason(message, deps) {
  const checks = runnerChecks(deps.changed());
  const proven = checks.length === 0 ? new Set() : bewezen(message, deps);
  if (checks.every((check) => proven.has(check))) return null;
  return `Reviewer: "Verdict: approved" needs runner evidence for every asked check (${checks.join(', ')}); without it write "Verdict: approved subject to runner checks <sha>".`;
}

/**
 * The block reason of the verdict line, after the other checks (AC-2 to AC-4); null when it holds.
 * @param {ReturnType<typeof verdictOf>} given @param {string} message @param {Deps} deps
 */
function verdictReason(given, message, deps) {
  if (deps.recordVerdict === undefined) return null;
  if (given === null) return NO_VERDICT_LINE;
  if (given.verdict === 'blocked' || given.verdict === 'spec only') return null;
  if (namesBlocking(message)) return BLOCKING_NEXT_TO_APPROVAL;
  return given.verdict === 'approved' ? evidenceReason(message, deps) : null;
}

/**
 * The checks of a reviewer report in order: heading, Signals, runner evidence (not for a verdict that approves nothing),
 * verdict line.
 * @param {unknown} payload @param {ReturnType<typeof verdictOf>} given @param {Deps} deps
 * @returns {{ reason: string | null, notice: string | null }}
 */
function reportCheck(payload, given, deps) {
  const message = get(payload, 'last_assistant_message');
  if (typeof message !== 'string' || !RAPPORT.some((vorm) => message.includes(vorm.kop)))
    return { reason: `Reviewer: end with the report under the heading "${REVIEW_HEADING}" (per finding file:line and the path from input to fault, or "No blocking findings").`, notice: null };
  const signals = signalsCheck(payload, message, deps);
  if (signals.reason !== null) return { reason: signals.reason, notice: null };
  const approvesNothing = given?.verdict === 'blocked' || given?.verdict === 'spec only';
  const runner = approvesNothing ? null : runnerReason(message, deps);
  return { reason: runner ?? verdictReason(given, message, deps), notice: signals.notice };
}

/**
 * The verdict when it approves, else null. @param {ReturnType<typeof verdictOf>} given
 * @returns {{ verdict: 'approved' | 'approved subject to runner checks', sha: string } | null}
 */
function approvalOf(given) {
  if (given === null || given.sha === null) return null;
  const { verdict, sha } = given;
  return verdict === 'approved' || verdict === 'approved subject to runner checks' ? { verdict, sha } : null;
}

/**
 * Reviewer: report with the heading "## Bevindingen"; then the answers to the non-zero lines of the Signals block of the
 * review package (spec signal-answers/AC-5 to AC-7); if the diff touches a runner path, also runner evidence per asked
 * check or the reservation with the checks in a code block (spec ci-bewijs/AC-1 to AC-3); last the verdict line. A
 * `blocked` verdict is recorded before every check, an approval only after all of them (spec reviewer-verdict, point 4).
 * @param {unknown} payload
 * @param {Deps} deps
 * @returns {HookResult}
 */
function reviewerStop(payload, deps) {
  const message = get(payload, 'last_assistant_message');
  const given = typeof message === 'string' ? verdictOf(message) : null;
  const blocked = given?.verdict === 'blocked' ? recordBlock(payload, given.sha, deps) : null;
  const { reason, notice } = reportCheck(payload, given, deps);
  const approving = approvalOf(given);
  const approval = reason === null && approving !== null ? recordApproval(payload, approving, deps) : null;
  const notices = [notice, blocked, approval].filter((text) => text !== null);
  return antwoord(reason, notices.length === 0 ? null : notices.join(' '));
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
  const stale = fetched.code === 0 ? '' : 'fetching origin/main failed (state of the last fetch). ';
  if (!Number.isFinite(behind) || behind === 0) return stale.trim();
  return `${stale}Note: ${behind} commits behind origin/main; bring them in before you build (git merge origin/main, never rebase; in the cloud with --no-commit and then git commit -F, see docs/operations/recepten.md).`;
}

const CHECK_GROEN = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const CHECK_ROOD = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR']);
const PR_STAAT = new Map([['MERGED', 'merged'], ['CLOSED', 'closed']]);
const PR_REVIEW = new Map([['APPROVED', 'approved'], ['CHANGES_REQUESTED', 'changes requested'], ['REVIEW_REQUIRED', 'review required']]);

/** CheckRun (`name`, `status`, `conclusion`) or StatusContext (`context`, `state`) → green, red or running. @param {unknown} check */
function checkUitslag(check) {
  const uitslag = get(check, 'conclusion') ?? get(check, 'state');
  if (typeof uitslag === 'string' && CHECK_ROOD.has(uitslag)) return 'red';
  return typeof uitslag === 'string' && CHECK_GROEN.has(uitslag) ? 'green' : 'running';
}

/** @param {unknown} lijst */
function checksTekst(lijst) {
  if (!Array.isArray(lijst) || lijst.length === 0) return 'no checks';
  const rood = lijst.filter((check) => checkUitslag(check) === 'red').map((check) => String(get(check, 'name') ?? get(check, 'context') ?? '?'));
  const groen = lijst.filter((check) => checkUitslag(check) === 'green').length;
  const bezig = lijst.length - groen - rood.length;
  return `checks ${String(groen)} green, ${String(rood.length)} red${rood.length === 0 ? '' : ` (${rood.join(', ')})`}, ${String(bezig)} running`;
}

// The line when the PR read works but a checks read fails: no claim about the checks.
const CHECKS_UNKNOWN = 'checks unknown';

/**
 * The open PR of the branch in one line, from `{ number, state, isDraft, reviewDecision?, statusCheckRollup }` as JSON;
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
  const kop = `PR #${String(nummer)} (${PR_STAAT.get(staat) ?? staat.toLowerCase()}${get(pr, 'isDraft') === true ? ', draft' : ''})`;
  const rollup = get(pr, 'statusCheckRollup');
  const checks = rollup === CHECKS_UNKNOWN ? CHECKS_UNKNOWN : checksTekst(rollup);
  const regel = `${kop}: ${checks}${review === undefined ? '' : `; review: ${review}`}`;
  return staat === 'MERGED' ? `${regel} — merged: start new work from a fresh origin/main` : regel;
}

/**
 * A `gh api` read with what is left of the time budget; null on a failure, a used-up budget or no list.
 * @param {Deps} deps @param {{ endpoint: string, jq: string }} read @param {number} deadline
 * @returns {unknown[] | null}
 */
function ghLijst(deps, { endpoint, jq }, deadline) {
  const timeout = deadline - Date.now();
  if (timeout <= 0) return null;
  const gh = deps.run('gh', ['api', endpoint, '--jq', jq], {
    timeout,
    env: { GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  if (gh.code !== 0) return null;
  try {
    /** @type {unknown} */
    const lijst = JSON.parse(gh.output);
    return Array.isArray(lijst) ? lijst : null;
  } catch {
    return null;
  }
}

/**
 * The check runs and commit statuses of a commit in the form `checksTekst` reads; null when one call fails.
 * @param {Deps} deps @param {string} sha @param {number} deadline
 */
function prChecks(deps, sha, deadline) {
  const commit = `repos/{owner}/{repo}/commits/${sha}`;
  const jq = '[.check_runs[] | {name, conclusion}]';
  const runs = ghLijst(deps, { endpoint: `${commit}/check-runs?per_page=100`, jq }, deadline);
  if (runs === null) return null;
  const statusJq = '[.statuses[] | {context, state}]';
  const statuses = ghLijst(deps, { endpoint: `${commit}/status?per_page=100`, jq: statusJq }, deadline);
  if (statuses === null) return null;
  const hoofd = (/** @type {unknown} */ waarde) => (typeof waarde === 'string' ? waarde.toUpperCase() : null);
  return [
    ...runs.map((run) => ({ name: get(run, 'name'), conclusion: hoofd(get(run, 'conclusion')) })),
    ...statuses.map((status) => ({ context: get(status, 'context'), state: hoofd(get(status, 'state')) })),
  ];
}

/**
 * The PR line for a feature branch via `gh api` REST (also in cloud sessions, spec github-route/AC-20): the open PR of the
 * branch, else the newest one, with the checks of its head. REST has no review decision. Five seconds for all calls
 * together, without a prompt, fail-open.
 * @param {Deps} deps @param {string} branch
 */
function prRegel(deps, branch) {
  if (branch === 'main' || branch === 'HEAD' || branch === '') return '';
  const deadline = Date.now() + 5000;
  const endpoint = `repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(branch)}&state=all&per_page=100`;
  const jq = '[.[] | {number, state, draft, merged_at, sha: .head.sha}]';
  const prs = ghLijst(deps, { endpoint, jq }, deadline) ?? [];
  const pr = prs.find((item) => get(item, 'state') !== 'closed') ?? prs[0];
  if (pr === undefined) return '';
  const statusCheckRollup = prChecks(deps, String(get(pr, 'sha')), deadline) ?? CHECKS_UNKNOWN;
  const state = typeof get(pr, 'merged_at') === 'string' ? 'MERGED' : String(get(pr, 'state')).toUpperCase();
  return prStatus(JSON.stringify({ number: get(pr, 'number'), state, isDraft: get(pr, 'draft'), statusCheckRollup }));
}

/**
 * The doctor in one line if every ✗ is "not reachable" (stack down; the Dutch form "niet bereikbaar" of an older
 * doctor is read too, until phase 9): the ✗ lines and their `→` follow-up become `stack down: <namen> — …`; warnings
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
  const uit = fouten.length === 0 ? [] : [`stack down: ${namen.join(', ')} — the owner starts it with pnpm dev`];
  return [...rest, ...uit].filter((regel) => regel !== '').join('\n');
}

// Spec cloud-netwerkvorm (Design point 6): the forms that run outside the sandbox in a cloud session.
const CLOUD_REGEL =
  'Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `pnpm pr:create <title-file> <body-file>`, each as a separate command. All GitHub forms: docs/operations/recepten.md.';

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
  return `The local .claude/settings.json differs from main in sandbox.excludedCommands (missing: ${ontbreekt.join(', ')}); commit and push in the form the role gate requires then run in the sandbox. Owner: update the main checkout to main (spec rolhek-leerpunten/AC-7).`;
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
  const e2e = lastRun === null ? undefined : (/"status":\s*"(\w+)"/.exec(lastRun)?.[1] ?? 'unknown');
  const status = e2e === undefined || e2e === 'passed' ? '' : `last e2e run: ${e2e}`;
  const doctor = doctorKort(deps.run('scripts/doctor.sh', ['--quick']).output.trim());
  const versie = deps.run('claude', ['--version'], { timeout: 5000 });
  const claude = claudeVersieMelding(versie.code === 0 ? versie.output : null).join('\n');
  return {
    stdout: [
      `Branch: ${branch}${branch === 'main' ? ' (start new work with `git fetch origin main && git switch --no-track -c <naam> origin/main`)' : ''}`,
      mainLag(deps),
      prRegel(deps, branch),
      `Changed files: ${changed.length === 0 ? 'none' : changed.slice(0, 20).join(', ')}`,
      status,
      doctor,
      claude,
      deps.env?.['CLAUDE_CODE_REMOTE'] === 'true' ? CLOUD_REGEL : '',
      netwerkDrift(deps.netwerkvormen),
      'Ask only for task-relevant facts: node scripts/kit/feiten.mjs gates specs fase; componenten only for UI (framework §8).',
    ]
      .filter((line) => line !== '')
      .join('\n'),
  };
}
