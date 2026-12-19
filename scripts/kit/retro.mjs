// `node scripts/kit/retro.mjs [--branch <name>] [--transcripts <dir>] [--help]` (spec retro): the `## Retro` block of a PR
// from script output: tokens per role and model of the whole branch sessions, CI rounds and the friction of the branch.
// Reads the metrics files (rails/hooks/lib/meting.mjs `opslagmap`) and the Claude Code transcripts; writes nothing. The one
// external call is the `gh run list` of scripts/kit/meting.mjs (`ghRunTijden`). Tested in test/scripts/retro.test.ts.
import { branch as currentBranch, opslagmap, repoRoot } from '../../rails/hooks/lib/meting.mjs';
import { frictie, frictieTekst } from './frictie.mjs';
import { ghRunTijden, omgevingFouten, sessieVensters } from './meting.mjs';
import { collect, defaultDirectory, mega, modelTable, report } from './meting-tokens.mjs';

/** @typedef {{ van: number, tot: number } | null} Venster */
/** @typedef {(branch: string) => (number | undefined)[] | null} RunTijden */

/**
 * The CI rounds: runs whose time is in at least one window, each run once. Null (unknown) without a branch session, with
 * a session without any time, or when the run times are unknown.
 * @param {Map<string, Venster>} sessions @param {(number | undefined)[] | null} times @returns {number | null}
 */
function ciRounds(sessions, times) {
  const windows = [...sessions.values()];
  if (times === null || windows.length === 0) return null;
  const known = windows.flatMap((w) => (w === null ? [] : [w]));
  if (known.length < windows.length) return null;
  return times.filter((t) => t !== undefined && known.some((w) => t >= w.van && t <= w.tot)).length;
}

/**
 * The data of the retro block of one branch.
 * @param {{ metingDir: string | null, transcriptDir: string, branch: string, runTijden: RunTijden }} input
 */
export function retro({ metingDir, transcriptDir, branch, runTijden }) {
  const sessions = sessieVensters(metingDir, branch);
  const tokens = report(collect(transcriptDir, new Set(sessions.keys())));
  const times = sessions.size === 0 ? null : runTijden(branch);
  return { sessions, report: tokens, friction: frictie(metingDir, branch), ciRounds: ciRounds(sessions, times) };
}

/** The block for the PR description. @param {ReturnType<typeof retro>} result @param {string} branch */
export function retroTekst(result, branch) {
  const rounds = result.ciRounds === null ? 'unknown' : String(result.ciRounds);
  const lines = [
    '## Retro',
    '',
    `From \`node scripts/kit/retro.mjs --branch ${branch}\`: local measurement data, ${String(result.sessions.size)} sessions on the branch (whole sessions with their subagents).`,
    '',
    'Tokens per role and model:',
    '',
    ...modelTable(result.report),
    '',
    `Total tokens ${mega(result.report.total.tokens)}`,
    '',
    `CI rounds: ${rounds} (gh runs of the branch in the session windows, each run once)`,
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
- CI rounds: gh runs of the branch created within a session window (first event to last event + 60 minutes), each run
  once; unknown when gh fails or there is no branch session.
- friction: the role-gate refusals of the branch (see \`node scripts/kit/frictie.mjs --help\`); candidates are only candidates.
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
    runTijden: ghRunTijden(process.env),
  });
  process.stdout.write(retroTekst(result, name));
}

if (import.meta.main) main(process.argv.slice(2));
