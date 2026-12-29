// Overview of the metrics hook (ADR 0046 point 36): `pnpm metrics [--json] [--session <id>] [--branch <naam>] [--trend] [--help]`.
// `--trend` (ADR 0065 point 4): the quality trend over twenty merged PRs, see scripts/kit/metrics-trend.mjs.
// Reads `<opslagmap>/*.jsonl` (rails/hooks/lib/metrics.mjs: METING_DIR/METRICS_DIR or `<git common dir>/agent-meting`) and
// counts per session and per branch: prompts (permission requests; that is also their name in the text output) per path
// or command prefix and per mode (`m`, missing → unknown), refusals, turns, owner messages after the
// task (an upper bound), pushes (successful `git push`) and CI rounds via `gh api` REST (METING_GH/METRICS_GH, METING_GH_TIMEOUT_MS/METRICS_GH_TIMEOUT_MS):
// at most 200 runs, with `createdAt` from the first `t` of the session on that branch to the last `t` + 60 minutes, one round per
// head SHA (a run without one counts as its own round); an error, timeout or invalid output gives "onbekend". It skips
// broken lines and the file of events without a session id (metrics-files.mjs). Keys are free text: everything in Maps and
// objects without a prototype.
// Tested in test/rails/metrics-overview.test.ts.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { canonical, conceptOf, dutchFlags, envValue } from '../../rails/hooks/lib/bilingual.mjs';
import { storageDir } from '../../rails/hooks/lib/metrics.mjs';
import { runsArgs } from './ci-runs.mjs';
import { sessionFiles } from './metrics-files.mjs';
import { prsFromGh, trend, trendText } from './metrics-trend.mjs';

/**
 * @typedef {{ e: string, s: string, b: string, a: string, k: string, tool: string, m: string, id: string | undefined,
 *   t: number | undefined, tc: number | undefined, command?: boolean }} Line
 */
/** @typedef {{ runs: number, toolcalls: number, withoutCount: number }} Runs */
/**
 * @typedef {{ prompts: number, promptsPerKey: Map<string, number>, promptsPerMode: Map<string, number>, refusals: number,
 *   refusalsPerKey: Map<string, number>, refusalsPerRole: Map<string, number>, subagentsPerRole: Map<string, Runs>,
 *   turns: number, ownerMessages: number, pushes: number }} Telling
 */
/** @typedef {number | 'onbekend'} Ci */
/** @typedef {{ from: number, until: number } | null} Window */
/** @typedef {(branch: string, window: Window) => Ci} CiFor */
/** @typedef {{ t: number | undefined, sha: string | undefined, conclusion?: unknown, runAttempt?: unknown }} CiRun */

const HOUR = 60 * 60 * 1000;
/** A subagent call: only the tool Agent or Task, not a command or path called `agent`. @param {Line} r */
const subagent = (r) => r.tool === 'Agent' || r.tool === 'Task';

const HELP = `Usage: pnpm metrics [--json] [--session <id>] [--branch <naam>] [--pr-table] [--trend] [--help]

  --json           The same counts as JSON.
  --session <id>    Only this session.
  --branch <naam>  Only this branch within each session.
  --pr-table       Key figures of one branch (--branch) as a markdown table for the PR description: reading path (see pnpm reading-path),
                   lead time, review rounds, CI red, refusals (upper bound), refusals per role and subagents per role.
  --trend          Quality trend over the last twenty merged PRs (one gh api …/pulls?state=closed, REST): "let op:
                   <maat> rose" when CI red or review rounds (local measurement data; without data unknown) are higher
                   on average over the last ten than over the ten before. Fewer than twenty: too little data.
  --help           This explanation, without reading measurement files or calling gh.

Count definitions (only received and stored Claude Code events):
  prompts (in text: permissievragen, permission requests): PermissionRequest events, no UserPromptSubmit or owner messages.
  permissievragen per modus: only permission requests, by their permission_mode; missing = unknown.
  An empty mode distribution is no evidence of a permission mode, not even at prompts 0.
  In auto mode a classifier decision is no evidence of a click by the owner.
  eigenaarberichten (owner messages): UserPromptSubmit after the first message of the session (the task).
  weigeringen (refusals): PermissionDenied or PreToolUse with an ID without PostToolUse/PostToolUseFailure.
  PreToolUse and PermissionDenied with the same ID count once together.
  A PreToolUse of a subagent (key 'agent <type>') does not count as a refusal: it runs until it is done.
  reviewrondes (--pr-table, review rounds): PreToolUse calls of 'agent reviewer', deduplicated on ID. CI red: gh runs with conclusion failure.
  This is an upper bound: running, aborted or incompletely registered calls count too.
  During pnpm metrics the measuring call itself can count; after completion the counter can drop.
  Compare the same session/branch at the same completed measuring moment; keep the time and the snapshot.
  A Read or Edit refusal by a deny rule gives no hook event and so does not count (Claude Code 2.1.312).
  A Bash refusal by a deny rule does count: PreToolUse without PostToolUse.
  Refusal lines (one per refusal of the role gate, with a rule id from rails/hooks/lib/refusal-rules.mjs) are skipped:
  they count nowhere in this overview.
  Signals lines (one per reviewer stop, spec signal-answers) are skipped too.
  The hook is fail-open: missing registrations prove no zero; other runtimes do not deliver events by themselves.
  weigeringen per rol: the same refusals, by the role (a) of the refused event; without a role: onbekend.
  subagents per rol: PostToolUse and PostToolUseFailure of Agent (or Task), by subagent type; tool calls from totalToolUseCount of the tool_response; if that is missing (a run in the background, an error), then without a count, no zero.
  beurten (turns): Stop events (an upper bound).
  pushes: PostToolUse for git push; a trial push does not count.
  ci-rondes: the CI runs per branch (gh api REST, at most 200), one round per head SHA, from the first event time to the last event time + 60 minutes.
  A gh error, timeout or missing time window gives unknown, no zero.

Storage: METING_DIR (METRICS_DIR) or <git common dir>/agent-meting/ (shared by worktrees, outside git tracking).
More explanation: docs/operations/agent-walkthrough.md, "Reading measurements".
`;

/** @param {unknown} value @param {string} fallback */
function text(value, fallback) {
  return typeof value === 'string' ? value : fallback;
}

/** Time in ms, or undefined. @param {unknown} value */
function time(value) {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(ms) ? undefined : ms;
}

/** The actor of a record, `main-session` read as `hoofdsessie` (D2, AC-25). @param {string} a */
const actor = (a) => canonical('actorValue', a) ?? a;

/** @param {string} line @param {string} session */
function parse(line, session) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(line);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const r = new Map(Object.entries(value));
    const e = r.get('e');
    if (typeof e !== 'string') return null;
    // A `Refusal` line (rule id per refusal of the role gate, spec refusal-rule-id) is no hook event either: it counts nowhere.
    if (e === 'Refusal') return null;
    // A `Signals` line (one per reviewer stop, spec signal-answers AC-14) is no hook event either; `pnpm retro` reads it.
    if (e === 'Signals') return null;
    const id = r.get('id');
    const m = r.get('m');
    const tc = r.get('tc');
    /** @type {Line} */
    return {
      e,
      s: text(r.get('s'), session),
      b: text(r.get('b'), 'onbekend'),
      a: actor(text(r.get('a'), 'onbekend')),
      k: text(r.get('k'), ''),
      tool: text(r.get('tool'), ''),
      m: typeof m === 'string' && /^[a-zA-Z]+$/.test(m) ? m : 'onbekend',
      id: typeof id === 'string' ? id : undefined,
      t: time(r.get('t')),
      tc: typeof tc === 'number' && Number.isInteger(tc) && tc >= 0 ? tc : undefined,
    };
  } catch {
    return null;
  }
}

/** All records per session, in file order; none without a directory and not those without a session id. @param {string | null} dir */
function read(dir) {
  /** @type {Map<string, Line[]>} */
  const perSession = new Map();
  if (dir === null) return perSession;
  for (const name of sessionFiles(dir)) {
    const lines = readFileSync(path.join(dir, name), 'utf8')
      .split('\n')
      .map((line) => parse(line, name.slice(0, -'.jsonl'.length)))
      .filter((r) => r !== null);
    for (const r of lines) add(perSession, r.s, r);
  }
  return perSession;
}

/** Appends `r` to the list of `k`, without copying the list (linear with many events). @template T @param {Map<string, T[]>} map @param {string} k @param {T} r */
function add(map, k, r) {
  const list = map.get(k);
  if (list === undefined) map.set(k, [r]);
  else list.push(r);
}

/** Smallest and largest time, without spread (the argument limit of the runtime caps no event count); null without times. @param {readonly (number | undefined)[]} times */
function range(times) {
  /** @type {{ min: number, max: number } | null} */
  let out = null;
  for (const t of times) {
    if (t === undefined) continue;
    out = out === null ? { min: t, max: t } : { min: Math.min(out.min, t), max: Math.max(out.max, t) };
  }
  return out;
}

/** @returns {Telling} */
function empty() {
  return {
    prompts: 0,
    promptsPerKey: new Map(),
    promptsPerMode: new Map(),
    refusals: 0,
    refusalsPerKey: new Map(),
    refusalsPerRole: new Map(),
    subagentsPerRole: new Map(),
    turns: 0,
    ownerMessages: 0,
    pushes: 0,
  };
}

/** @param {Map<string, number>} counter @param {string} k */
function plus(counter, k) {
  counter.set(k, (counter.get(k) ?? 0) + 1);
}

/**
 * A refusal: a PermissionDenied, or a PreToolUse without Post(Failure) with the same id (role gate, the owner said no).
 * An id with both counts once.
 * @param {readonly Line[]} lines
 */
function refusals(lines) {
  const completed = new Set(lines.filter((r) => r.e.startsWith('PostToolUse')).map((r) => r.id));
  const refused = lines.filter((r) => r.e === 'PermissionDenied');
  const ids = new Set(refused.map((r) => r.id).filter((id) => id !== undefined));
  const withoutPost = lines.filter(
    (r) => r.e === 'PreToolUse' && r.id !== undefined && !completed.has(r.id) && !ids.has(r.id) && !subagent(r),
  );
  return new Set([...refused, ...withoutPost]);
}

/**
 * A finished subagent run (Post or PostFailure of Agent/Task) counts for its role: runs, the sum of the present `tc`,
 * and a run without `tc` as withoutCount (not zero). @param {Map<string, Runs>} counter @param {Line} r
 */
function telRun(counter, r) {
  if ((r.e !== 'PostToolUse' && r.e !== 'PostToolUseFailure') || !subagent(r) || !/^agent( |$)/.test(r.k)) return;
  const role = r.k === 'agent' ? 'onbekend' : r.k.slice('agent '.length);
  const old = counter.get(role) ?? { runs: 0, toolcalls: 0, withoutCount: 0 };
  counter.set(role, {
    runs: old.runs + 1,
    toolcalls: old.toolcalls + (r.tc ?? 0),
    withoutCount: old.withoutCount + (r.tc === undefined ? 1 : 0),
  });
}

/** @param {Telling} t @param {Line} r @param {boolean} refused */
function tel(t, r, refused) {
  if (r.e === 'PermissionRequest') {
    t.prompts += 1;
    plus(t.promptsPerKey, r.k);
    plus(t.promptsPerMode, r.m);
  }
  if (refused) {
    t.refusals += 1;
    plus(t.refusalsPerKey, r.k);
    plus(t.refusalsPerRole, r.a);
  }
  telRun(t.subagentsPerRole, r);
  if (r.e === 'Stop') t.turns += 1;
  if (r.e === 'UserPromptSubmit' && r.command !== true) t.ownerMessages += 1;
  if (r.e === 'PostToolUse' && r.k === 'git push') t.pushes += 1;
}

/** The first message of the session is the task, not a correction. @param {readonly Line[]} lines */
function markCommand(lines) {
  const first = lines.findIndex((r) => r.e === 'UserPromptSubmit');
  return lines.map((r, i) => (i === first ? { ...r, command: true } : r));
}

/** First `t` to last `t` + 60 minutes; null without times. @param {readonly Line[]} lines @returns {Window} */
function window(lines) {
  const b = range(lines.map((r) => r.t));
  return b === null ? null : { from: b.min, until: b.max + HOUR };
}

/** @param {readonly Line[]} all @param {string | undefined} filterBranch @param {CiFor} ciFor */
function sessionCount(all, filterBranch, ciFor) {
  const marked = markCommand(all);
  const refused = refusals(marked);
  const lines = marked.filter((r) => filterBranch === undefined || r.b === filterBranch);
  const total = empty();
  /** @type {Map<string, Line[]>} */
  const perBranch = new Map();
  for (const r of lines) {
    tel(total, r, refused.has(r));
    add(perBranch, r.b, r);
  }
  /** @type {Map<string, Telling & { ciRounds: Ci }>} */
  const branches = new Map();
  for (const [name, list] of perBranch) {
    const t = empty();
    for (const r of list) tel(t, r, refused.has(r));
    branches.set(name, { ...t, ciRounds: ciFor(name, window(list)) });
  }
  return { ...total, ciRounds: sum([...branches.values()].map((t) => t.ciRounds)), branches };
}

/** The sum, or "onbekend" as soon as one branch is unknown. @param {readonly Ci[]} values @returns {Ci} */
function sum(values) {
  let total = 0;
  for (const value of values) {
    if (value === 'onbekend') return 'onbekend';
    total += value;
  }
  return total;
}

/** At most 200 runs: a second page only after a full first one. @param {{ gh: string, timeout: number }} options @param {string} branch */
function runPages({ gh, timeout }, branch) {
  /** @type {unknown[]} */
  const all = [];
  for (const page of [1, 2]) {
    const args = runsArgs(branch, page);
    const out = execFileSync(gh, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
    /** @type {unknown} */
    const list = JSON.parse(out);
    if (!Array.isArray(list)) return null;
    all.push(...list);
    if (list.length < 100) break;
  }
  return all;
}

/**
 * The CI runs of a branch via `<gh> api` REST (without a shell, with a timeout per call) as `{ t, conclusie, sha,
 * runAttempt }`; null on an error.
 * @param {{ gh: string, timeout: number }} options
 * @param {string} branch
 * @returns {CiRun[] | null}
 */
function runs(options, branch) {
  if (branch === 'onbekend' || branch === 'detached' || branch.startsWith('-')) return null;
  try {
    const list = runPages(options, branch);
    if (list === null) return null;
    return list.map((run) => {
      const fields = typeof run === 'object' && run !== null ? new Map(Object.entries(run)) : new Map();
      const sha = fields.get('headSha');
      return {
        t: time(fields.get('createdAt')),
        conclusion: fields.get('conclusion'),
        sha: typeof sha === 'string' && sha !== '' ? sha : undefined,
        runAttempt: fields.get('runAttempt'),
      };
    });
  } catch {
    return null;
  }
}

/**
 * The value under the Dutch or English name (AC-44); `main` has refused a clash already, so an error reads as unset.
 * @param {string} dutch @param {Record<string, string | undefined>} env
 */
function metricsEnv(dutch, env) {
  const read = envValue('metricsEnv', dutch, env);
  return 'error' in read ? undefined : read.value;
}

/**
 * The D23 errors of the metrics environment names (AC-44), one per pair set under both names.
 * @param {Record<string, string | undefined>} env @returns {string[]}
 */
export function envErrors(env) {
  return conceptOf('metricsEnv').pairs.flatMap(([dutch]) => {
    const read = envValue('metricsEnv', dutch, env);
    return 'error' in read ? [read.error] : [];
  });
}

/** @param {Record<string, string | undefined>} env */
function ghOptions(env) {
  const ms = Number(metricsEnv('METING_GH_TIMEOUT_MS', env));
  const gh = metricsEnv('METING_GH', env);
  return {
    gh: gh === undefined ? 'gh' : gh,
    timeout: Number.isFinite(ms) && ms > 0 ? ms : 10_000,
  };
}

/**
 * The CI rounds of the runs inside at least one window: one round per head SHA (one push starts several workflow runs); a
 * run without a head SHA counts as its own round, a run without a time not at all.
 * @param {readonly CiRun[]} list @param {readonly { from: number, until: number }[]} windows
 */
export function countCiRounds(list, windows) {
  const rounds = new Set();
  let withoutSha = 0;
  for (const { t, sha } of list) {
    if (t === undefined || !windows.some((v) => t >= v.from && t <= v.until)) continue;
    if (sha === undefined) withoutSha += 1;
    else rounds.add(sha);
  }
  return rounds.size + withoutSha;
}

/**
 * CI rounds of a branch within the session window (`ciRounds`); one gh call per branch.
 * @param {Record<string, string | undefined>} env
 * @returns {CiFor}
 */
export function ghCi(env) {
  const runsOf = ghRuns(env);
  return (branch, period) => {
    const list = runsOf(branch);
    return list === null || period === null ? 'onbekend' : countCiRounds(list, [period]);
  };
}

/** @param {string | null} dir @param {{ session?: string, branch?: string }} filter @param {CiFor} ciFor */
export function overview(dir, filter, ciFor) {
  const perSession = read(dir);
  /** @type {Map<string, ReturnType<typeof sessionCount>>} */
  const sessions = new Map();
  for (const session of [...perSession.keys()].sort()) {
    if (filter.session !== undefined && session !== filter.session) continue;
    const lines = perSession.get(session) ?? [];
    if (filter.branch !== undefined && !lines.some((r) => r.b === filter.branch)) continue;
    sessions.set(session, sessionCount(lines, filter.branch, ciFor));
  }
  return sessions;
}

/**
 * A Map as a JSON object without a prototype: a key such as `__proto__` stays an ordinary key.
 * @template T, U
 * @param {Map<string, T>} map
 * @param {(value: T) => U} [convert]
 * @returns {Record<string, T | U>}
 */
function object(map, convert) {
  /** @type {Record<string, T | U>} */
  const out = Object.create(null);
  for (const [k, v] of map) out[k] = convert === undefined ? v : convert(v);
  return out;
}

/** @param {Telling & { ciRounds: Ci }} t */
function tellingJson(t) {
  return {
    ...t,
    promptsPerKey: object(t.promptsPerKey),
    promptsPerMode: object(t.promptsPerMode),
    refusalsPerKey: object(t.refusalsPerKey),
    refusalsPerRole: object(t.refusalsPerRole),
    subagentsPerRole: object(t.subagentsPerRole),
  };
}

/** @param {ReturnType<typeof overview>} sessions */
export function asJson(sessions) {
  const out = object(sessions, (s) => ({ ...tellingJson(s), branches: object(s.branches, tellingJson) }));
  return `${JSON.stringify({ sessions: out }, null, 2)}\n`;
}

/** @param {Map<string, number>} counter */
function perKey(counter) {
  const parts = [...counter].sort(([, a], [, b]) => b - a).map(([k, n]) => `${k === '' ? '(none)' : k} ${String(n)}`);
  return parts.length === 0 ? '' : ` (${parts.join(', ')})`;
}

/** Descending by count, then by name. @template T @param {Map<string, T>} counter @param {(value: T) => number} count */
function sorted(counter, count) {
  return [...counter].sort(([ka, a], [kb, b]) => count(b) - count(a) || (ka < kb ? -1 : ka > kb ? 1 : 0));
}

/** `<rol> <n>` per role. @param {Map<string, number>} counter */
function roleParts(counter) {
  return sorted(counter, (n) => n).map(([role, n]) => `${role} ${String(n)}`);
}

/** `<rol> <runs> runs, <toolcalls> toolcalls`, with `(<n> without a count)` when `withWithout`. @param {Map<string, Runs>} counter @param {boolean} withWithout */
function runParts(counter, withWithout) {
  return sorted(counter, (w) => w.runs).map(([role, w]) => {
    const without = withWithout && w.withoutCount > 0 ? ` (${String(w.withoutCount)} without a count)` : '';
    return `${role} ${String(w.runs)} runs, ${String(w.toolcalls)} toolcalls${without}`;
  });
}

/** The lines per role under the refusals, only when there is something to count. @param {Telling} t @param {string} indent */
function roleLines(t, indent) {
  const out = [];
  if (t.refusalsPerRole.size > 0) out.push(`${indent}weigeringen per rol: ${roleParts(t.refusalsPerRole).join(', ')}`);
  if (t.subagentsPerRole.size > 0) out.push(`${indent}subagents: ${runParts(t.subagentsPerRole, true).join('; ')}`);
  return out;
}

/** @param {Telling & { ciRounds: Ci }} t */
function lineText(t) {
  const ci = `pushes ${String(t.pushes)} · ci-rondes ${String(t.ciRounds)}`;
  return `beurten ${String(t.turns)} · eigenaarberichten ${String(t.ownerMessages)} · ${ci}`;
}

/** @param {string} name @param {Telling & { ciRounds: Ci }} b */
function branchText(name, b) {
  return [
    `  branch ${name}: permissievragen ${String(b.prompts)}${perKey(b.promptsPerKey)}`,
    `    permissievragen per modus${perKey(b.promptsPerMode)}`,
    `    weigeringen ${String(b.refusals)}${perKey(b.refusalsPerKey)} · ${lineText(b)}`,
    ...roleLines(b, '    '),
  ];
}

/** @param {ReturnType<typeof overview>} sessions @param {string | null} dir */
export function asText(sessions, dir) {
  if (sessions.size === 0) return `No measurements in ${dir ?? '(no git repo and no METING_DIR or METRICS_DIR)'}.\n`;
  const lines = [];
  for (const [session, t] of sessions) {
    lines.push(`sessie ${session}`, `  permissievragen ${String(t.prompts)}${perKey(t.promptsPerKey)}`);
    lines.push(`  permissievragen per modus${perKey(t.promptsPerMode)}`);
    lines.push(`  weigeringen ${String(t.refusals)}${perKey(t.refusalsPerKey)}`, ...roleLines(t, '  '));
    lines.push(`  ${lineText(t)}`);
    for (const [name, b] of t.branches) lines.push(...branchText(name, b));
  }
  return `${lines.join('\n')}\n`;
}

/** @param {number} seconds */
function duration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return hours === 0 ? `${String(m)}:${s}` : `${String(hours)}:${String(m).padStart(2, '0')}:${s}`;
}

/** Calls of `agent reviewer`, deduplicated by ID. @param {readonly Line[]} lines */
function reviewIds(lines) {
  return new Set(
    lines.filter((r) => r.e === 'PreToolUse' && subagent(r) && r.k === 'agent reviewer').map((r) => r.id ?? ''),
  );
}

/**
 * Review rounds per branch from the local metrics data; a branch without events is "onbekend", never 0.
 * @param {string | null} dir
 * @returns {(branch: string) => number | 'onbekend'}
 */
function reviewRoundsPerBranch(dir) {
  /** @type {Map<string, Line[]>} */
  const perBranch = new Map();
  for (const r of [...read(dir).values()].flat()) add(perBranch, r.b, r);
  return (branch) => {
    const lines = perBranch.get(branch);
    return lines === undefined ? 'onbekend' : reviewIds(lines).size;
  };
}

/** The counts per role of all sessions together. @param {readonly Telling[]} sessions */
function perRoleTogether(sessions) {
  /** @type {Map<string, number>} */
  const refusalsPerRole = new Map();
  /** @type {Map<string, Runs>} */
  const subagentsPerRole = new Map();
  for (const t of sessions) {
    for (const [role, n] of t.refusalsPerRole) refusalsPerRole.set(role, (refusalsPerRole.get(role) ?? 0) + n);
    for (const [role, w] of t.subagentsPerRole) {
      const old = subagentsPerRole.get(role) ?? { runs: 0, toolcalls: 0, withoutCount: 0 };
      subagentsPerRole.set(role, {
        runs: old.runs + w.runs,
        toolcalls: old.toolcalls + w.toolcalls,
        withoutCount: old.withoutCount + w.withoutCount,
      });
    }
  }
  return { refusalsPerRole: object(refusalsPerRole), subagentsPerRole: object(subagentsPerRole) };
}

/**
 * The key figures of a branch over all sessions: lead time (s), review rounds, CI red, refusals (upper bound) and the
 * counts per role (spec agents-leveren).
 * @param {string | null} dir
 * @param {string} branch
 * @param {Record<string, string | undefined>} env
 */
export function prTable(dir, branch, env) {
  const lines = [...read(dir).values()].flat().filter((r) => r.b === branch);
  const times = range(lines.map((r) => r.t));
  const list = runs(ghOptions(env), branch);
  const reviews = reviewIds(lines);
  const sessions = [...overview(dir, { branch }, () => 'onbekend').values()];
  /** @type {number | 'onbekend'} */
  const leadTime = times === null ? 'onbekend' : Math.round((times.max - times.min) / 1000);
  return {
    readPath: 'see pnpm reading-path',
    leadTime,
    reviewRounds: reviews.size,
    ciRed: list === null ? 'onbekend' : list.filter((r) => r.conclusion === 'failure').length,
    refusals: sessions.reduce((n, t) => n + t.refusals, 0),
    ...perRoleTogether(sessions),
  };
}

/** @param {ReturnType<typeof prTable>} t */
function prTableText(t) {
  const walkthrough = t.leadTime === 'onbekend' ? 'onbekend' : duration(t.leadTime);
  const rows = [
    ['Leespad (bytes)', t.readPath],
    ['Doorlooptijd', walkthrough],
    ['Reviewrondes', String(t.reviewRounds)],
    ['CI-rood', String(t.ciRed)],
    ['Weigeringen (bovengrens)', String(t.refusals)],
    ['Weigeringen per rol', roleParts(new Map(Object.entries(t.refusalsPerRole))).join(' · ') || '0'],
    ['Subagents per rol', runParts(new Map(Object.entries(t.subagentsPerRole)), false).join(' · ') || '0'],
  ];
  const lines = ['| Kerncijfer | Waarde |', '|---|---|', ...rows.map(([name, value]) => `| ${name} | ${value} |`)];
  return `${lines.join('\n')}\n`;
}

/** @param {readonly string[]} args */
function options(args) {
  /** @type {(name: string) => string | undefined} */
  const value = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  return {
    json: args.includes('--json'),
    prTable: args.includes('--pr-tabel'),
    session: value('--sessie'),
    branch: value('--branch'),
  };
}

/** @param {readonly string[]} argv */
function main(argv) {
  if (argv.includes('--help')) {
    process.stdout.write(HELP);
    return;
  }
  const errors = envErrors(process.env);
  if (errors.length > 0) {
    process.stderr.write(errors.map((error) => `${error}\n`).join(''));
    process.exitCode = 1;
    return;
  }
  const args = options(argv);
  const dir = storageDir(process.cwd(), process.env);
  if (argv.includes('--trend')) {
    const prs = prsFromGh(ghOptions(process.env), reviewRoundsPerBranch(dir));
    const t = prs === null ? null : trend(prs);
    process.stdout.write(args.json ? `${JSON.stringify({ trend: t }, null, 2)}\n` : trendText(t));
    return;
  }
  if (args.prTable) {
    if (args.branch === undefined || args.branch === '' || args.branch.startsWith('-')) {
      process.stderr.write('metrics: --pr-table needs --branch <name>\n');
      process.exitCode = 1;
      return;
    }
    const table = prTable(dir, args.branch, process.env);
    process.stdout.write(args.json ? `${JSON.stringify({ prTable: table }, null, 2)}\n` : prTableText(table));
    return;
  }
  const filter = {
    ...(args.session === undefined ? {} : { session: args.session }),
    ...(args.branch === undefined ? {} : { branch: args.branch }),
  };
  const data = overview(dir, filter, ghCi(process.env));
  process.stdout.write(args.json ? asJson(data) : asText(data, dir));
}

/** The arguments with the English flags in their Dutch form (AC-19); both names of one flag is a usage error (AC-35). */
function dutchArgs() {
  try {
    return dutchFlags('metrics.mjs', process.argv.slice(2), ['metricsFlags']);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
    return null;
  }
}

if (import.meta.main) {
  const argv = dutchArgs();
  if (argv !== null) main(argv);
}

/**
 * The branch sessions of `branch` with their window (first `t` on the branch to the last `t` + 60 minutes; null without
 * a time), in code-unit order of the session id. A session counts when `parse` reads at least one line of it on the branch.
 * @param {string | null} dir @param {string} branch @returns {Map<string, Window>}
 */
export function sessionWindows(dir, branch) {
  /** @type {Map<string, Window>} */
  const windows = new Map();
  const perSession = read(dir);
  for (const session of [...perSession.keys()].sort()) {
    const list = (perSession.get(session) ?? []).filter((r) => r.b === branch);
    if (list.length > 0) windows.set(session, window(list));
  }
  return windows;
}

/**
 * The CI runs of a branch with their `createdAt` (ms, undefined when invalid) and head SHA, one call per branch; null on an
 * error, timeout or invalid output.
 * @param {Record<string, string | undefined>} env
 * @returns {(branch: string) => CiRun[] | null}
 */
export function ghRuns(env) {
  const options = ghOptions(env);
  /** @type {Map<string, CiRun[] | null>} */
  const cache = new Map();
  return (branch) => {
    if (!cache.has(branch)) cache.set(branch, runs(options, branch));
    return cache.get(branch) ?? null;
  };
}
