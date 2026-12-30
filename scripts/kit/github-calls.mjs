// GitHub calls and git forms per run for `pnpm metrics:tokens` (spec github-route/AC-19, OV-18), from transcript lines; no
// network. A run is one session: the main transcript and its subagents together. A GitHub call is a Bash command starting
// with `gh`, `pnpm pr:` or `pnpm issue:`, or a tool of a GitHub MCP server; a git form is a Bash command starting with
// `git`. A call that the role gate refused counts as one refusal; a call that was not refused and repeats the same command
// after a failure, in the same transcript, counts as one retry. Tested in test/rails/metrics-tokens-github.test.ts.
import { Buffer } from 'node:buffer';
import { githubToolName } from '../../rails/hooks/lib/replaced-forms.mjs';
import { fieldOf } from './field.mjs';

const THRESHOLD = 3;
const SHOWN_COMMAND = 120;
// The stderr of the role gate (rails/hooks/lib/role-gate-output.mjs), bare or behind the hook error prefix of Claude Code.
// Session logs hold either prefix (spec english-conversion-names, rule 5 point 8).
const REFUSAL = /^(?:[^\n]*hook error: (?:\[[^\n]*\]: )?)?(?:rolhek|role gate): /;

/**
 * @typedef {{ refused: number, repeated: number }} Form
 * @typedef {{ run: string, date: string, calls: number, resultBytes: number, refusals: number, retries: number,
 *   git: { refusals: number, retries: number, forms: ({ command: string } & Form)[] } }} GithubRun
 * @typedef {{ run: GithubRun, forms: Map<string, Form>, first: string | undefined }} State
 * @typedef {{ kind: 'github' | 'git', command: string, repeat: boolean, counted: boolean, refused: boolean }} Use
 * @typedef {{ uses: Map<string, Use>, failed: Set<string>, counted: Set<string> }} Transcript
 */

/** UTF-8 bytes of a tool_result's text. @param {unknown} content */
export function resultBytes(content) {
  if (typeof content === 'string') return Buffer.byteLength(content);
  if (!Array.isArray(content)) return 0;
  return content.reduce((sum, part) => {
    const text = fieldOf(part, 'text');
    return sum + (typeof text === 'string' ? Buffer.byteLength(text) : 0);
  }, 0);
}

/** The first text of a tool_result. @param {unknown} content */
function resultText(content) {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? String(fieldOf(content[0], 'text') ?? '') : '';
}

/** The kind and the command of a tool_use block that counts, else null. @param {unknown} block */
function classify(block) {
  const name = String(fieldOf(block, 'name') ?? '');
  const input = fieldOf(block, 'input');
  if (githubToolName(name) !== null)
    return { kind: /** @type {const} */ ('github'), command: `${name} ${JSON.stringify(input ?? {})}` };
  if (name !== 'Bash') return null;
  const command = String(fieldOf(input, 'command') ?? '').trim();
  const words = command.split(/\s+/);
  while (/^[A-Za-z_]\w*=/.test(words[0] ?? '')) words.shift();
  const [first, second = ''] = words;
  if (first === 'git') return { kind: /** @type {const} */ ('git'), command };
  const github = first === 'gh' || (first === 'pnpm' && /^(?:pr|issue):/.test(second));
  return github ? { kind: /** @type {const} */ ('github'), command } : null;
}

/** @returns {State} */
function newState(/** @type {string} */ run) {
  const git = { refusals: 0, retries: 0, forms: [] };
  return {
    run: { run, date: 'unknown', calls: 0, resultBytes: 0, refusals: 0, retries: 0, git },
    forms: new Map(),
    first: undefined,
  };
}

/** Books one counted call as refusal or retry, never both. @param {State} state @param {Use} use */
function book(state, use) {
  if (!use.counted || (!use.refused && !use.repeat)) return;
  const target = use.kind === 'git' ? state.run.git : state.run;
  if (use.refused) target.refusals += 1;
  else target.retries += 1;
  if (use.kind !== 'git') return;
  const command = use.command.replace(/\s+/g, ' ').slice(0, SHOWN_COMMAND);
  const form = state.forms.get(command) ?? { refused: 0, repeated: 0 };
  form[use.refused ? 'refused' : 'repeated'] += 1;
  state.forms.set(command, form);
}

/**
 * Walks one transcript. `counted` holds the tool_use ids counted before (history that a resumed session copied): those
 * only update which command failed last.
 * @param {State} state @param {readonly unknown[]} lines @param {Set<string>} counted
 */
function walk(state, lines, counted) {
  /** @type {Transcript} */
  const transcript = { uses: new Map(), failed: new Set(), counted };
  const blocks = lines.flatMap((line) => {
    const content = fieldOf(fieldOf(line, 'message'), 'content');
    return Array.isArray(content) ? content : [];
  });
  for (const block of blocks) {
    const type = fieldOf(block, 'type');
    if (type === 'tool_use') start(state, block, transcript);
    else if (type === 'tool_result') finish(state, block, transcript);
  }
  // Booked at the end: a call without a result (interrupted) can still be a repeat.
  for (const use of transcript.uses.values()) book(state, use);
}

/** Records one call, once per tool_use id. @param {State} state @param {unknown} block @param {Transcript} transcript */
function start(state, block, { uses, failed, counted }) {
  const id = String(fieldOf(block, 'id') ?? '');
  const found = uses.has(id) ? null : classify(block);
  if (found === null) return;
  const fresh = !counted.has(id);
  counted.add(id);
  uses.set(id, { ...found, counted: fresh, repeat: failed.has(found.command), refused: false });
  if (fresh && found.kind === 'github') state.run.calls += 1;
}

/** The result of one call. @param {State} state @param {unknown} block @param {Transcript} transcript */
function finish(state, block, { uses, failed }) {
  const use = uses.get(String(fieldOf(block, 'tool_use_id') ?? ''));
  if (use === undefined) return;
  const content = fieldOf(block, 'content');
  const error = fieldOf(block, 'is_error') === true;
  if (error) failed.add(use.command);
  else failed.delete(use.command);
  use.refused = error && REFUSAL.test(resultText(content));
  if (use.counted && use.kind === 'github') state.run.resultBytes += resultBytes(content);
}

/** Collects the counts per run. `add` takes one transcript; `rows` gives the runs with a GitHub call or a git event. */
export function githubTracker() {
  /** @type {Map<string, State>} */
  const states = new Map();
  /** @type {Set<string>} */
  const counted = new Set();
  return {
    /** @param {string} run @param {readonly unknown[]} lines */
    add(run, lines) {
      const state = states.get(run) ?? newState(run);
      states.set(run, state);
      for (const line of lines) {
        const at = fieldOf(line, 'timestamp');
        if (typeof at === 'string' && (state.first === undefined || at < state.first)) state.first = at;
      }
      walk(state, lines, counted);
    },
    /** @returns {GithubRun[]} */
    rows() {
      return [...states.values()]
        .map(({ run, forms, first }) => ({
          ...run,
          date: first?.slice(0, 10) ?? 'unknown',
          git: { ...run.git, forms: [...forms].map(([command, form]) => ({ command, ...form })) },
        }))
        .filter((run) => run.calls + run.git.refusals + run.git.retries > 0);
    },
  };
}

/** The threshold line of a count, or nothing. @param {string} label @param {number} k */
function threshold(label, k) {
  return k > THRESHOLD ? [`${label}: ${String(k)} refusals or retries (threshold ${String(THRESHOLD)})`] : [];
}

/** The text block per run, apart from the token totals. @param {readonly GithubRun[]} runs @returns {string[]} */
export function githubText(runs) {
  if (runs.length === 0) return [];
  const blocks = runs.flatMap((r) => [
    `- ${r.run} (${r.date}): ${String(r.calls)} GitHub calls, ${String(r.resultBytes)} result bytes, ${String(r.refusals)} refusals, ${String(r.retries)} retries`,
    ...threshold('GitHub safety net', r.refusals + r.retries),
    ...(r.git.forms.length === 0
      ? []
      : [`  git forms: ${String(r.git.refusals)} refusals, ${String(r.git.retries)} retries`]),
    ...r.git.forms.map((f) => `  - ${f.command}: ${String(f.refused)} refused, ${String(f.repeated)} repeated`),
    ...threshold('Git forms', r.git.refusals + r.git.retries),
  ]);
  return ['GitHub and git per run (apart from the token totals):', ...blocks];
}
