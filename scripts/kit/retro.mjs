// `node scripts/kit/retro.mjs [--branch <name>] [--transcripts <dir>] [--help]` (spec retro): the `## Retro` block of a PR
// from script output: tokens per role and model of the whole branch sessions, CI rounds, the Signals answers of the
// reviewer stops (spec signal-answers/AC-8) and the friction of the branch, then the form of the short retro.
// Reads the metrics files (rails/hooks/lib/metrics.mjs `storageDir`) and the Claude Code transcripts; writes nothing. The one
// external call is the `gh api` read of the CI runs in scripts/kit/metrics.mjs (`ghRuns`). Tested in test/scripts/retro.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { branch as currentBranch, storageDir, repoRoot } from '../../rails/hooks/lib/metrics.mjs';
import { frictionOf, frictionText } from './friction.mjs';
import { countCiRounds, ghRuns, envErrors, sessionWindows } from './metrics.mjs';
import { collect, defaultDirectory, mega, modelTable, report } from './metrics-tokens.mjs';
import { sessionFiles } from './metrics-files.mjs';
import { knownSkills, skillTally } from './retro-skills.mjs';
import { costHeading, costTable, costText } from './token-cost.mjs';

/** @typedef {import('./metrics.mjs').Window} Window */
/** @typedef {import('./metrics.mjs').CiRun} CiRun */
/** @typedef {(branch: string) => CiRun[] | null} Runs */

/**
 * The CI rounds over all windows, one per head SHA (`ciRounds`, the count of `pnpm metrics`). Null (unknown) without a
 * branch session, with a session without any time, or when the runs are unknown.
 * @param {Map<string, Window>} sessions @param {readonly CiRun[] | null} runs @returns {number | null}
 */
function ciRounds(sessions, runs) {
  const windows = [...sessions.values()];
  if (runs === null || windows.length === 0) return null;
  const known = windows.flatMap((w) => (w === null ? [] : [w]));
  return known.length < windows.length ? null : countCiRounds(runs, known);
}

const PASSED = new Set(['success', 'skipped', 'neutral']);
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
const FILL_IN = '[fill in]';

/**
 * Whether the first CI run of the branch was green (retro/AC-9): all runs in the session windows of the head SHA of the
 * earliest run read. `[fill in]` when the runs cannot say: unknown, that run outside every window, no SHA, still going,
 * cancelled, or a rerun.
 * @param {Map<string, Window>} sessions @param {readonly CiRun[] | null} runs @returns {'yes' | 'no' | '[fill in]'}
 */
function firstRunGreen(sessions, runs) {
  if (runs === null || ciRounds(sessions, runs) === null) return FILL_IN;
  const windows = [...sessions.values()];
  const isInside = (/** @type {number} */ t) => windows.some((w) => w !== null && t >= w.from && t <= w.until);
  const timed = runs.flatMap((run) => (run.t === undefined ? [] : [{ ...run, t: run.t }]));
  const first = timed.toSorted((a, b) => a.t - b.t)[0];
  // An earlier run outside the windows (another container, an earlier PR) is the first run, and it was not measured here.
  const sha = first !== undefined && isInside(first.t) ? first.sha : undefined;
  const head = timed.filter((run) => sha !== undefined && run.sha === sha && isInside(run.t));
  if (head.length === 0 || head.some((run) => run.runAttempt !== 1)) return FILL_IN;
  if (head.some((run) => FAILED.has(String(run.conclusion)))) return 'no';
  return head.every((run) => PASSED.has(String(run.conclusion))) ? 'yes' : FILL_IN;
}

/** @typedef {{ stops: number, n: number, a: number, o: number, withoutPackage: number }} SignalCounts */

/** @param {unknown} value @returns {value is number} */
const isCount = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/**
 * The counts of one valid `Signals` metrics line of the branch (spec signal-answers/AC-7, AC-8), or null for any other
 * line: `n`, `ans`, `o`, `p` non-negative integers, `p` 0 or 1, `ans` and `o` at most `n`.
 * @param {string} text @param {string} branch
 * @returns {{ n: number, ans: number, o: number, p: number } | null}
 */
function signalsEntry(text, branch) {
  /** @type {unknown} */
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = Object.fromEntries(Object.entries(value));
  const { n, ans, o, p } = r;
  if (r['e'] !== 'Signals' || r['b'] !== branch) return null;
  if (!isCount(n) || !isCount(ans) || !isCount(o) || !isCount(p)) return null;
  return p > 1 || ans > n || o > n ? null : { n, ans, o, p };
}

/**
 * The sums of the valid `Signals` lines of a branch over all session files of the metrics directory: `stops` (lines with a
 * package, `p` 1), over those `n` (non-zero lines), `a` (answered) and `o` (circumvention answers), and `withoutPackage`
 * (lines with `p` 0). A null or missing directory gives zeros; lines without a session id do not count.
 * @param {string | null} measurementDir @param {string} branch
 * @returns {SignalCounts}
 */
export function signalCounts(measurementDir, branch) {
  const sums = { stops: 0, n: 0, a: 0, o: 0, withoutPackage: 0 };
  if (measurementDir === null) return sums;
  for (const name of sessionFiles(measurementDir)) {
    const lines = readFileSync(path.join(measurementDir, name), 'utf8').split('\n');
    for (const entry of lines.map((text) => signalsEntry(text, branch))) {
      if (entry === null) continue;
      if (entry.p === 0) sums.withoutPackage += 1;
      else
        Object.assign(sums, { stops: sums.stops + 1, n: sums.n + entry.n, a: sums.a + entry.ans, o: sums.o + entry.o });
    }
  }
  return sums;
}

/**
 * The data of the retro block of one branch. `skills` are the skills of this repository, the only ones named.
 * @param {{ measurementDir: string | null, transcriptDir: string, branch: string, runs: Runs, skills?: readonly string[] }} input
 */
export function retro({ measurementDir, transcriptDir, branch, runs, skills = [] }) {
  const sessions = sessionWindows(measurementDir, branch);
  const tally = skillTally(skills);
  const tokens = report(collect(transcriptDir, new Set(sessions.keys()), tally.add));
  const ciRuns = sessions.size === 0 ? null : runs(branch);
  return {
    sessions,
    report: tokens,
    friction: frictionOf(measurementDir, branch),
    ciRounds: ciRounds(sessions, ciRuns),
    firstRunGreen: firstRunGreen(sessions, ciRuns),
    signals: signalCounts(measurementDir, branch),
    skillsLoaded: tally.line(sessions.size),
  };
}

/** @typedef {ReturnType<typeof retro>} Result */

/** @param {Result} result */
function tokenLines({ report: data }) {
  return [
    'Tokens per role and model:',
    '',
    ...modelTable(data),
    '',
    costHeading(),
    '',
    ...costTable(data),
    '',
    `Total tokens ${mega(data.total.tokens)}; cost ${costText(data)}`,
  ];
}

/** Tokens, cost and CI rounds, or the line that says they were not measured (retro/AC-10). @param {Result} result */
function numberLines(result) {
  if (result.sessions.size === 0)
    return ['Not measured: tokens, cost and CI rounds (no session of this branch in the local metrics).'];
  const rounds = result.ciRounds === null ? 'unknown' : String(result.ciRounds);
  const tokens =
    result.report.total.tokens === 0
      ? ['Not measured: tokens and cost (no transcript of these sessions here).']
      : tokenLines(result);
  return [...tokens, '', `CI rounds: ${rounds} (gh runs of the branch in the session windows, one round per head SHA)`];
}

/** The Signals line and the friction block, or the line that says neither was measured. @param {Result} result @param {string} branch */
function answerLines(result, branch) {
  const { signals, friction, sessions } = result;
  if (sessions.size === 0 && friction.refusals === 0 && Object.values(signals).every((count) => count === 0))
    return ['Not measured: reviewer answers and role-gate refusals.'];
  return [
    `Signals: ${String(signals.a)} of ${String(signals.n)} non-zero lines answered, ${String(signals.o)} as a circumvention, summed over ${String(signals.stops)} reviewer stops; ${String(signals.withoutPackage)} stops without a package`,
    '',
    '```text',
    frictionText(friction, branch).replace(/\n$/, ''),
    '```',
  ];
}

/** The short retro under the numbers (retro/AC-9). @param {string} green @param {string} skills */
function formLines(green, skills) {
  return [
    'Need, with evidence (a number, `file:line` or a PR), or "nothing":',
    '',
    '- Was this ticket needed: [fill in]',
    '',
    'What to do better, one line each. No evidence, no finding: write "nothing".',
    '',
    '- Agents: [fill in]',
    '- Way of working: [fill in]',
    '- Use of subagents: [fill in]',
    '- Interaction with the owner: [fill in]',
    '',
    'What the numbers miss; "not measured" when nobody counted it:',
    '',
    `- Green on the first CI run of the branch: ${green}`,
    `- Skills loaded: ${skills}`,
    '- Blocking review findings: [fill in]',
    '- Questions to the owner after the yes: [fill in]',
    '',
    'Signals, one line each, or "nothing". The name is a rule id, a check name, a command prefix, or a path with two or three words.',
    'Write `+` for `:`; of a pnpm or gh command only the part after it, joined with `+` (`pr+merge`); no backticks around the name.',
    'A weakness that opens a running app, also in template code that apps run, goes to the owner directly, not in this text.',
    '',
    '- signal: [name]; [place]; [evidence]',
  ];
}

/** The block for the PR description. @param {Result} result @param {string} branch */
export function retroText(result, branch) {
  const lines = [
    '## Retro',
    '',
    `From \`node scripts/kit/retro.mjs --branch ${branch}\`: local measurement data, ${String(result.sessions.size)} sessions on the branch (whole sessions with their subagents).`,
    '',
    ...numberLines(result),
    '',
    ...answerLines(result, branch),
    '',
    ...formLines(result.firstRunGreen, result.skillsLoaded),
  ];
  return `${lines.join('\n')}\n`;
}

const HELP = `Usage: node scripts/kit/retro.mjs [--branch <name>] [--transcripts <dir>] [--help]

The block for the \`## Retro\` heading of a PR description, from local measurement data (default branch: the current one).
- sessions: the sessions of the metrics directory (METING_DIR or <git common dir>/agent-meting) with at least one event
  on the branch, as \`pnpm metrics --branch\` shows them.
- tokens per role and model: whole branch sessions with their subagents, counted as \`pnpm metrics:tokens\` counts them. That
  also counts work a session did before the branch existed (a cloud session explores first) and, locally, work on
  other branches. A session started in another checkout has its transcripts under another project directory and then adds no
  tokens. --transcripts picks the transcript directory (default ~/.claude/projects/<repo root>).
- cost per model: what those tokens cost at Anthropic's list price of the printed date, as \`pnpm metrics:tokens\` computes it;
  an estimate, and not the bill of a subscription.
- CI rounds: gh runs of the branch created within a session window (first event to last event + 60 minutes), one round
  per head SHA, as \`pnpm metrics --branch\` counts them; unknown when gh fails or there is no branch session.
- signals: the answers of the reviewer's stops to the non-zero lines of \`## Signals\` in the review package, summed over the
  \`Signals\` metrics lines of the branch (a blocked stop and its retry both count); stops without a package are counted apart.
- friction: the role-gate refusals of the branch (see \`node scripts/kit/friction.mjs --help\`); candidates are only candidates.
Events without a session id (tests, calls by hand) count nowhere.
- not measured: without a branch session, or without a transcript of those sessions, a \`Not measured:\` line says so
  instead of zeros.
- form: under the numbers a short retro. The script fills in only \`Green on the first CI run of the branch\` and
  \`Skills loaded\`. Replace every other \`[fill in]\` by hand.
- green on the first CI run: from the runs of the first head; it leaves \`[fill in]\` after a rerun, a cancelled or a
  running run, and when the earliest run of the branch lies outside every session window.
- skills loaded: the skills of this repository (.claude/skills/) that the branch sessions and their subagents loaded, by
  the Skill tool or as a typed command; \`read as a file\` when only its SKILL.md was read; a \`Skill\` call of any other
  skill is only counted; sessions without a transcript are counted as not read. A session in another container, or one
  without hooks, is not in the local metrics and so not in the line. A skill folder you did not commit is named too: check
  the line. Without a session or a transcript \`Skills loaded: [fill in]\` stays; then write the names you know of skills of
  this repository, always followed by \`; not measured\`, or only \`not measured\`.
Put the output under \`## Retro\` in the PR description.
`;

/** @param {readonly string[]} argv @returns {{ help: boolean, branch: string | undefined, transcripts: string | undefined } | string} a usage error as text */
function parse(argv) {
  let help = false;
  /** @type {{ branch?: string, transcripts?: string }} */
  const chosen = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help') help = true;
    else if (arg === '--branch' || arg === '--transcripts') {
      const value = argv[i + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return `retro: ${arg} needs a value`;
      chosen[arg === '--branch' ? 'branch' : 'transcripts'] = value;
      i += 1;
    } else return `retro: unknown option ${String(arg)} (see --help)`;
  }
  return { help, branch: chosen.branch, transcripts: chosen.transcripts };
}

/** @param {readonly string[]} argv */
function main(argv) {
  const args = parse(argv);
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n`);
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  const errors = envErrors(process.env);
  if (errors.length > 0) {
    process.stderr.write(errors.map((error) => `${error}\n`).join(''));
    process.exitCode = 1;
    return;
  }
  const root = repoRoot(process.cwd());
  const name = args.branch ?? currentBranch(root);
  const transcriptDir = args.transcripts ?? defaultDirectory(root ?? process.cwd());
  const result = retro({
    measurementDir: storageDir(process.cwd(), process.env),
    transcriptDir,
    branch: name,
    runs: ghRuns(process.env),
    skills: knownSkills(root),
  });
  process.stdout.write(retroText(result, name));
}

if (import.meta.main) main(process.argv.slice(2));
