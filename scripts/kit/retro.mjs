// `node scripts/kit/retro.mjs [--branch <name>] [--transcripts <dir>] [--help]` (spec retro): the `## Retro` block of a PR
// from script output: tokens per role and model of the whole branch sessions, CI rounds, the Signals answers of the
// reviewer stops (spec signal-answers/AC-8) and the friction of the branch.
// Reads the metrics files (rails/hooks/lib/meting.mjs `opslagmap`) and the Claude Code transcripts; writes nothing. The one
// external call is the `gh api` read of the CI runs in scripts/kit/meting.mjs (`ghRuns`). Tested in test/scripts/retro.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { branch as currentBranch, opslagmap, repoRoot } from '../../rails/hooks/lib/meting.mjs';
import { frictie, frictieTekst } from './frictie.mjs';
import { ciRondes, ghRuns, omgevingFouten, sessieVensters } from './meting.mjs';
import { collect, defaultDirectory, mega, modelTable, report } from './meting-tokens.mjs';
import { sessionFiles } from './metrics-files.mjs';
import { costHeading, costTable, costText } from './token-cost.mjs';

/** @typedef {import('./meting.mjs').Venster} Venster */
/** @typedef {import('./meting.mjs').CiRun} CiRun */
/** @typedef {(branch: string) => CiRun[] | null} Runs */

/**
 * The CI rounds over all windows, one per head SHA (`ciRondes`, the count of `pnpm meting`). Null (unknown) without a
 * branch session, with a session without any time, or when the runs are unknown.
 * @param {Map<string, Venster>} sessions @param {readonly CiRun[] | null} runs @returns {number | null}
 */
function ciRounds(sessions, runs) {
  const windows = [...sessions.values()];
  if (runs === null || windows.length === 0) return null;
  const known = windows.flatMap((w) => (w === null ? [] : [w]));
  return known.length < windows.length ? null : ciRondes(runs, known);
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
 * @param {string | null} metingDir @param {string} branch
 * @returns {SignalCounts}
 */
export function signalCounts(metingDir, branch) {
  const sums = { stops: 0, n: 0, a: 0, o: 0, withoutPackage: 0 };
  if (metingDir === null) return sums;
  for (const name of sessionFiles(metingDir)) {
    const lines = readFileSync(path.join(metingDir, name), 'utf8').split('\n');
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
 * The data of the retro block of one branch.
 * @param {{ metingDir: string | null, transcriptDir: string, branch: string, runs: Runs }} input
 */
export function retro({ metingDir, transcriptDir, branch, runs }) {
  const sessions = sessieVensters(metingDir, branch);
  const tokens = report(collect(transcriptDir, new Set(sessions.keys())));
  return {
    sessions,
    report: tokens,
    friction: frictie(metingDir, branch),
    ciRounds: ciRounds(sessions, sessions.size === 0 ? null : runs(branch)),
    signals: signalCounts(metingDir, branch),
  };
}

/** The block for the PR description. @param {ReturnType<typeof retro>} result @param {string} branch */
export function retroTekst(result, branch) {
  const rounds = result.ciRounds === null ? 'unknown' : String(result.ciRounds);
  const { signals } = result;
  const lines = [
    '## Retro',
    '',
    `From \`node scripts/kit/retro.mjs --branch ${branch}\`: local measurement data, ${String(result.sessions.size)} sessions on the branch (whole sessions with their subagents).`,
    '',
    'Tokens per role and model:',
    '',
    ...modelTable(result.report),
    '',
    costHeading(),
    '',
    ...costTable(result.report),
    '',
    `Total tokens ${mega(result.report.total.tokens)}; cost ${costText(result.report)}`,
    '',
    `CI rounds: ${rounds} (gh runs of the branch in the session windows, one round per head SHA)`,
    '',
    `Signals: ${String(signals.a)} of ${String(signals.n)} non-zero lines answered, ${String(signals.o)} as a circumvention, summed over ${String(signals.stops)} reviewer stops; ${String(signals.withoutPackage)} stops without a package`,
    '',
    '```text',
    frictieTekst(result.friction, branch).replace(/\n$/, ''),
    '```',
  ];
  return `${lines.join('\n')}\n`;
}

const HELP = `Usage: node scripts/kit/retro.mjs [--branch <name>] [--transcripts <dir>] [--help]

The block for the \`## Retro\` heading of a PR description, from local measurement data (default branch: the current one).
- sessions: the sessions of the metrics directory (METING_DIR or <git common dir>/agent-meting) with at least one event
  on the branch, as \`pnpm meting --branch\` shows them.
- tokens per role and model: whole branch sessions with their subagents, counted as \`pnpm meting:tokens\` counts them. That
  also counts work a session did before the branch existed (a cloud session explores first) and, locally, work on
  other branches. A session started in another checkout has its transcripts under another project directory and then adds no
  tokens. --transcripts picks the transcript directory (default ~/.claude/projects/<repo root>).
- cost per model: what those tokens cost at Anthropic's list price of the printed date, as \`pnpm meting:tokens\` computes it;
  an estimate, and not the bill of a subscription.
- CI rounds: gh runs of the branch created within a session window (first event to last event + 60 minutes), one round
  per head SHA, as \`pnpm meting --branch\` counts them; unknown when gh fails or there is no branch session.
- signals: the answers of the reviewer's stops to the non-zero lines of \`## Signals\` in the review package, summed over the
  \`Signals\` metrics lines of the branch (a blocked stop and its retry both count); stops without a package are counted apart.
- friction: the role-gate refusals of the branch (see \`node scripts/kit/frictie.mjs --help\`); candidates are only candidates.
Events without a session id (tests, calls by hand) count nowhere.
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
  const fouten = omgevingFouten(process.env);
  if (fouten.length > 0) {
    process.stderr.write(fouten.map((fout) => `${fout}\n`).join(''));
    process.exitCode = 1;
    return;
  }
  const root = repoRoot(process.cwd());
  const name = args.branch ?? currentBranch(root);
  const transcriptDir = args.transcripts ?? defaultDirectory(root ?? process.cwd());
  const result = retro({
    metingDir: opslagmap(process.cwd(), process.env),
    transcriptDir,
    branch: name,
    runs: ghRuns(process.env),
  });
  process.stdout.write(retroTekst(result, name));
}

if (import.meta.main) main(process.argv.slice(2));
