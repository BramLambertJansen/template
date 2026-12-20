// Overview of the metrics hook (ADR 0046 point 36): `pnpm meting [--json] [--sessie <id>] [--branch <naam>] [--trend] [--help]`.
// `--trend` (ADR 0065 point 4): the quality trend over twenty merged PRs, see scripts/kit/meting-trend.mjs.
// `--schaduw` (ADR 0106): hits per check in shadow mode, see scripts/kit/meting-schaduw.mjs; metrics records `Schaduw`
// count in no other count at all.
// Reads `<opslagmap>/*.jsonl` (rails/hooks/lib/meting.mjs: METING_DIR/METRICS_DIR or `<git common dir>/agent-meting`) and
// counts per session and per branch: prompts (permission requests; that is also their name in the text output) per path
// or command prefix and per mode (`m`, missing → unknown), refusals, turns, owner messages after the
// task (an upper bound), pushes (successful `git push`) and CI rounds via `gh run list` (METING_GH/METRICS_GH, METING_GH_TIMEOUT_MS/METRICS_GH_TIMEOUT_MS):
// runs with `createdAt` from the first `t` of the session on that branch to the last `t` + 60 minutes; an error, timeout
// or invalid output gives "onbekend". It skips broken lines. Keys are free text: everything in Maps and objects without
// a prototype.
// Tested in test/rails/meting-overzicht.test.ts.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { canonical, conceptOf, dutchFlags, envValue } from '../../rails/hooks/lib/bilingual.mjs';
import { opslagmap, repoRoot } from '../../rails/hooks/lib/meting.mjs';
import { schaduwOverzicht, schaduwTekst } from './meting-schaduw.mjs';
import { prsUitGh, trend, trendTekst } from './meting-trend.mjs';

/**
 * @typedef {{ e: string, s: string, b: string, a: string, k: string, tool: string, m: string, id: string | undefined,
 *   t: number | undefined, tc: number | undefined, opdracht?: boolean }} Regel
 */
/** @typedef {{ runs: number, toolcalls: number, zonderTelling: number }} Runs */
/**
 * @typedef {{ prompts: number, promptsPerSleutel: Map<string, number>, promptsPerModus: Map<string, number>, weigeringen: number,
 *   weigeringenPerSleutel: Map<string, number>, weigeringenPerRol: Map<string, number>, subagentsPerRol: Map<string, Runs>,
 *   beurten: number, eigenaarberichten: number, pushes: number }} Telling
 */
/** @typedef {number | 'onbekend'} Ci */
/** @typedef {{ van: number, tot: number } | null} Venster */
/** @typedef {(branch: string, venster: Venster) => Ci} CiVoor */

const UUR = 60 * 60 * 1000;
/** A subagent call: only the tool Agent or Task, not a command or path called `agent`. @param {Regel} r */
const subagent = (r) => r.tool === 'Agent' || r.tool === 'Task';

const HELP = `Usage: pnpm meting [--json] [--sessie <id>] [--branch <naam>] [--pr-tabel] [--schaduw] [--trend] [--help]

  --json           The same counts as JSON.
  --sessie <id>    Only this session.
  --branch <naam>  Only this branch within each session.
  --pr-tabel       Key figures of one branch (--branch) as a markdown table for the PR description: reading path (see pnpm leespad),
                   lead time, review rounds, CI red, refusals (upper bound), refusals per role and subagents per role.
  --schaduw        Per check in .kit/schaduw.json (ADR 0106): "schaduw <naam>: <n> treffers, <m> sleutels, <s> sessies,
                   eind <eind>", also at 0; a check in the store without a register line gets "(not in register)".
                   With --branch only that branch, with --json as JSON. Schaduw measurement lines count nowhere else.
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
  reviewrondes (--pr-tabel, review rounds): PreToolUse calls of 'agent reviewer', deduplicated on ID. CI red: gh runs with conclusion failure.
  This is an upper bound: running, aborted or incompletely registered calls count too.
  During pnpm meting the measuring call itself can count; after completion the counter can drop.
  Compare the same session/branch at the same completed measuring moment; keep the time and the snapshot.
  A Read or Edit refusal by a deny rule gives no hook event and so does not count (Claude Code 2.1.312).
  A Bash refusal by a deny rule does count: PreToolUse without PostToolUse.
  Refusal lines (one per refusal of the role gate, with a rule id from rails/hooks/lib/refusal-rules.mjs) are skipped like
  Schaduw lines: they count nowhere in this overview.
  Signals lines (one per reviewer stop, spec signal-answers) are skipped too.
  The hook is fail-open: missing registrations prove no zero; other runtimes do not deliver events by themselves.
  weigeringen per rol: the same refusals, by the role (a) of the refused event; without a role: onbekend.
  subagents per rol: PostToolUse and PostToolUseFailure of Agent (or Task), by subagent type; tool calls from totalToolUseCount of the tool_response; if that is missing (a run in the background, an error), then without a count, no zero.
  beurten (turns): Stop events (an upper bound).
  pushes: PostToolUse for git push; a trial push does not count.
  ci-rondes: gh run list per branch, from the first event time to the last event time + 60 minutes.
  A gh error, timeout or missing time window gives unknown, no zero.

Storage: METING_DIR (METRICS_DIR) or <git common dir>/agent-meting/ (shared by worktrees, outside git tracking).
More explanation: docs/operations/agent-doorloop.md, "Metingen lezen".
`;

/** @param {unknown} value @param {string} fallback */
function tekst(value, fallback) {
  return typeof value === 'string' ? value : fallback;
}

/** Time in ms, or undefined. @param {unknown} value */
function tijd(value) {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(ms) ? undefined : ms;
}

/** The actor of a record, `main-session` read as `hoofdsessie` (D2, AC-25). @param {string} a */
const actor = (a) => canonical('actorValue', a) ?? a;

/** @param {string} lijn @param {string} sessie */
function parse(lijn, sessie) {
  try {
    /** @type {unknown} */
    const waarde = JSON.parse(lijn);
    if (typeof waarde !== 'object' || waarde === null || Array.isArray(waarde)) return null;
    const r = new Map(Object.entries(waarde));
    const e = r.get('e');
    // A hit of a check in shadow mode (`Schaduw` or `Shadow`) is no hook event: only --schaduw counts it (spec schaduwmodus;
    // english-conversion-expand/AC-25).
    if (typeof e !== 'string' || canonical('shadowEvent', e) !== undefined) return null;
    // A `Refusal` line (rule id per refusal of the role gate, spec refusal-rule-id) is no hook event either: it counts nowhere.
    if (e === 'Refusal') return null;
    // A `Signals` line (one per reviewer stop, spec signal-answers AC-14) is no hook event either; `pnpm retro` reads it.
    if (e === 'Signals') return null;
    const id = r.get('id');
    const m = r.get('m');
    const tc = r.get('tc');
    /** @type {Regel} */
    return {
      e,
      s: tekst(r.get('s'), sessie),
      b: tekst(r.get('b'), 'onbekend'),
      a: actor(tekst(r.get('a'), 'onbekend')),
      k: tekst(r.get('k'), ''),
      tool: tekst(r.get('tool'), ''),
      m: typeof m === 'string' && /^[a-zA-Z]+$/.test(m) ? m : 'onbekend',
      id: typeof id === 'string' ? id : undefined,
      t: tijd(r.get('t')),
      tc: typeof tc === 'number' && Number.isInteger(tc) && tc >= 0 ? tc : undefined,
    };
  } catch {
    return null;
  }
}

/** The metrics files in `dir`, sorted; a missing directory is empty. @param {string} dir */
function bestanden(dir) {
  try {
    return readdirSync(dir)
      .filter((naam) => naam.endsWith('.jsonl'))
      .sort();
  } catch {
    return [];
  }
}

/** All records per session, in file order; none without a directory. @param {string | null} dir */
function lees(dir) {
  /** @type {Map<string, Regel[]>} */
  const perSessie = new Map();
  if (dir === null) return perSessie;
  for (const naam of bestanden(dir)) {
    const regels = readFileSync(path.join(dir, naam), 'utf8')
      .split('\n')
      .map((lijn) => parse(lijn, naam.slice(0, -'.jsonl'.length)))
      .filter((r) => r !== null);
    for (const r of regels) voegToe(perSessie, r.s, r);
  }
  return perSessie;
}

/** Appends `r` to the list of `k`, without copying the list (linear with many events). @template T @param {Map<string, T[]>} map @param {string} k @param {T} r */
function voegToe(map, k, r) {
  const lijst = map.get(k);
  if (lijst === undefined) map.set(k, [r]);
  else lijst.push(r);
}

/** Smallest and largest time, without spread (the argument limit of the runtime caps no event count); null without times. @param {readonly (number | undefined)[]} tijden */
function bereik(tijden) {
  /** @type {{ min: number, max: number } | null} */
  let uit = null;
  for (const t of tijden) {
    if (t === undefined) continue;
    uit = uit === null ? { min: t, max: t } : { min: Math.min(uit.min, t), max: Math.max(uit.max, t) };
  }
  return uit;
}

/** @returns {Telling} */
function leeg() {
  return {
    prompts: 0,
    promptsPerSleutel: new Map(),
    promptsPerModus: new Map(),
    weigeringen: 0,
    weigeringenPerSleutel: new Map(),
    weigeringenPerRol: new Map(),
    subagentsPerRol: new Map(),
    beurten: 0,
    eigenaarberichten: 0,
    pushes: 0,
  };
}

/** @param {Map<string, number>} teller @param {string} k */
function plus(teller, k) {
  teller.set(k, (teller.get(k) ?? 0) + 1);
}

/**
 * A refusal: a PermissionDenied, or a PreToolUse without Post(Failure) with the same id (role gate, the owner said no).
 * An id with both counts once.
 * @param {readonly Regel[]} regels
 */
function weigeringen(regels) {
  const afgerond = new Set(regels.filter((r) => r.e.startsWith('PostToolUse')).map((r) => r.id));
  const geweigerd = regels.filter((r) => r.e === 'PermissionDenied');
  const ids = new Set(geweigerd.map((r) => r.id).filter((id) => id !== undefined));
  const zonderPost = regels.filter(
    (r) => r.e === 'PreToolUse' && r.id !== undefined && !afgerond.has(r.id) && !ids.has(r.id) && !subagent(r),
  );
  return new Set([...geweigerd, ...zonderPost]);
}

/**
 * A finished subagent run (Post or PostFailure of Agent/Task) counts for its role: runs, the sum of the present `tc`,
 * and a run without `tc` as zonderTelling (not zero). @param {Map<string, Runs>} teller @param {Regel} r
 */
function telRun(teller, r) {
  if ((r.e !== 'PostToolUse' && r.e !== 'PostToolUseFailure') || !subagent(r) || !/^agent( |$)/.test(r.k)) return;
  const rol = r.k === 'agent' ? 'onbekend' : r.k.slice('agent '.length);
  const oud = teller.get(rol) ?? { runs: 0, toolcalls: 0, zonderTelling: 0 };
  teller.set(rol, {
    runs: oud.runs + 1,
    toolcalls: oud.toolcalls + (r.tc ?? 0),
    zonderTelling: oud.zonderTelling + (r.tc === undefined ? 1 : 0),
  });
}

/** @param {Telling} t @param {Regel} r @param {boolean} geweigerd */
function tel(t, r, geweigerd) {
  if (r.e === 'PermissionRequest') {
    t.prompts += 1;
    plus(t.promptsPerSleutel, r.k);
    plus(t.promptsPerModus, r.m);
  }
  if (geweigerd) {
    t.weigeringen += 1;
    plus(t.weigeringenPerSleutel, r.k);
    plus(t.weigeringenPerRol, r.a);
  }
  telRun(t.subagentsPerRol, r);
  if (r.e === 'Stop') t.beurten += 1;
  if (r.e === 'UserPromptSubmit' && r.opdracht !== true) t.eigenaarberichten += 1;
  if (r.e === 'PostToolUse' && r.k === 'git push') t.pushes += 1;
}

/** The first message of the session is the task, not a correction. @param {readonly Regel[]} regels */
function markeerOpdracht(regels) {
  const eerste = regels.findIndex((r) => r.e === 'UserPromptSubmit');
  return regels.map((r, i) => (i === eerste ? { ...r, opdracht: true } : r));
}

/** First `t` to last `t` + 60 minutes; null without times. @param {readonly Regel[]} regels @returns {Venster} */
function venster(regels) {
  const b = bereik(regels.map((r) => r.t));
  return b === null ? null : { van: b.min, tot: b.max + UUR };
}

/** @param {readonly Regel[]} alle @param {string | undefined} filterBranch @param {CiVoor} ciVoor */
function sessieTelling(alle, filterBranch, ciVoor) {
  const gemarkeerd = markeerOpdracht(alle);
  const geweigerd = weigeringen(gemarkeerd);
  const regels = gemarkeerd.filter((r) => filterBranch === undefined || r.b === filterBranch);
  const totaal = leeg();
  /** @type {Map<string, Regel[]>} */
  const perBranch = new Map();
  for (const r of regels) {
    tel(totaal, r, geweigerd.has(r));
    voegToe(perBranch, r.b, r);
  }
  /** @type {Map<string, Telling & { ciRondes: Ci }>} */
  const branches = new Map();
  for (const [naam, lijst] of perBranch) {
    const t = leeg();
    for (const r of lijst) tel(t, r, geweigerd.has(r));
    branches.set(naam, { ...t, ciRondes: ciVoor(naam, venster(lijst)) });
  }
  return { ...totaal, ciRondes: som([...branches.values()].map((t) => t.ciRondes)), branches };
}

/** The sum, or "onbekend" as soon as one branch is unknown. @param {readonly Ci[]} waarden @returns {Ci} */
function som(waarden) {
  let totaal = 0;
  for (const waarde of waarden) {
    if (waarde === 'onbekend') return 'onbekend';
    totaal += waarde;
  }
  return totaal;
}

/**
 * The CI runs of a branch via `<gh> run list` (without a shell, with a timeout) as `{ t, conclusie }`; null on an error.
 * @param {{ gh: string, timeout: number }} opties
 * @param {string} branch
 * @param {string} [json] the fields to request
 * @returns {{ t: number | undefined, conclusie: unknown }[] | null}
 */
function runs({ gh, timeout }, branch, json = 'databaseId,createdAt') {
  if (branch === 'onbekend' || branch === 'detached' || branch.startsWith('-')) return null;
  try {
    const args = ['run', 'list', `--branch=${branch}`, '--json', json, '--limit', '200'];
    const uit = execFileSync(gh, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
    /** @type {unknown} */
    const lijst = JSON.parse(uit);
    if (!Array.isArray(lijst)) return null;
    return lijst.map((run) => {
      const velden = typeof run === 'object' && run !== null ? new Map(Object.entries(run)) : new Map();
      return { t: tijd(velden.get('createdAt')), conclusie: velden.get('conclusion') };
    });
  } catch {
    return null;
  }
}

/**
 * The value under the Dutch or English name (AC-44); `main` has refused a clash already, so an error reads as unset.
 * @param {string} dutch @param {Record<string, string | undefined>} env
 */
function omgeving(dutch, env) {
  const read = envValue('metricsEnv', dutch, env);
  return 'error' in read ? undefined : read.value;
}

/**
 * The D23 errors of the metrics environment names (AC-44), one per pair set under both names.
 * @param {Record<string, string | undefined>} env @returns {string[]}
 */
export function omgevingFouten(env) {
  return conceptOf('metricsEnv').pairs.flatMap(([dutch]) => {
    const read = envValue('metricsEnv', dutch, env);
    return 'error' in read ? [read.error] : [];
  });
}

/** @param {Record<string, string | undefined>} env */
function ghOpties(env) {
  const ms = Number(omgeving('METING_GH_TIMEOUT_MS', env));
  const gh = omgeving('METING_GH', env);
  return {
    gh: gh === undefined ? 'gh' : gh,
    timeout: Number.isFinite(ms) && ms > 0 ? ms : 10_000,
  };
}

/**
 * CI rounds of a branch within the session window; one gh call per branch.
 * @param {Record<string, string | undefined>} env
 * @returns {CiVoor}
 */
export function ghCi(env) {
  const opties = ghOpties(env);
  /** @type {Map<string, (number | undefined)[] | null>} */
  const cache = new Map();
  return (branch, tijdvak) => {
    const tijden = cache.has(branch) ? (cache.get(branch) ?? null) : (runs(opties, branch)?.map((r) => r.t) ?? null);
    cache.set(branch, tijden);
    if (tijden === null || tijdvak === null) return 'onbekend';
    return tijden.filter((t) => t !== undefined && t >= tijdvak.van && t <= tijdvak.tot).length;
  };
}

/** @param {string | null} dir @param {{ sessie?: string, branch?: string }} filter @param {CiVoor} ciVoor */
export function overzicht(dir, filter, ciVoor) {
  const perSessie = lees(dir);
  /** @type {Map<string, ReturnType<typeof sessieTelling>>} */
  const sessies = new Map();
  for (const sessie of [...perSessie.keys()].sort()) {
    if (filter.sessie !== undefined && sessie !== filter.sessie) continue;
    const regels = perSessie.get(sessie) ?? [];
    if (filter.branch !== undefined && !regels.some((r) => r.b === filter.branch)) continue;
    sessies.set(sessie, sessieTelling(regels, filter.branch, ciVoor));
  }
  return sessies;
}

/**
 * A Map as a JSON object without a prototype: a key such as `__proto__` stays an ordinary key.
 * @template T, U
 * @param {Map<string, T>} map
 * @param {(waarde: T) => U} [omzetten]
 * @returns {Record<string, T | U>}
 */
function object(map, omzetten) {
  /** @type {Record<string, T | U>} */
  const uit = Object.create(null);
  for (const [k, v] of map) uit[k] = omzetten === undefined ? v : omzetten(v);
  return uit;
}

/** @param {Telling & { ciRondes: Ci }} t */
function tellingJson(t) {
  return {
    ...t,
    promptsPerSleutel: object(t.promptsPerSleutel),
    promptsPerModus: object(t.promptsPerModus),
    weigeringenPerSleutel: object(t.weigeringenPerSleutel),
    weigeringenPerRol: object(t.weigeringenPerRol),
    subagentsPerRol: object(t.subagentsPerRol),
  };
}

/** @param {ReturnType<typeof overzicht>} sessies */
export function alsJson(sessies) {
  const uit = object(sessies, (s) => ({ ...tellingJson(s), branches: object(s.branches, tellingJson) }));
  return `${JSON.stringify({ sessies: uit }, null, 2)}\n`;
}

/** @param {Map<string, number>} teller */
function perSleutel(teller) {
  const delen = [...teller].sort(([, a], [, b]) => b - a).map(([k, n]) => `${k === '' ? '(none)' : k} ${String(n)}`);
  return delen.length === 0 ? '' : ` (${delen.join(', ')})`;
}

/** Descending by count, then by name. @template T @param {Map<string, T>} teller @param {(waarde: T) => number} aantal */
function gesorteerd(teller, aantal) {
  return [...teller].sort(([ka, a], [kb, b]) => aantal(b) - aantal(a) || (ka < kb ? -1 : ka > kb ? 1 : 0));
}

/** `<rol> <n>` per role. @param {Map<string, number>} teller */
function rolDelen(teller) {
  return gesorteerd(teller, (n) => n).map(([rol, n]) => `${rol} ${String(n)}`);
}

/** `<rol> <runs> runs, <toolcalls> toolcalls`, with `(<n> without a count)` when `metZonder`. @param {Map<string, Runs>} teller @param {boolean} metZonder */
function runDelen(teller, metZonder) {
  return gesorteerd(teller, (w) => w.runs).map(([rol, w]) => {
    const zonder = metZonder && w.zonderTelling > 0 ? ` (${String(w.zonderTelling)} without a count)` : '';
    return `${rol} ${String(w.runs)} runs, ${String(w.toolcalls)} toolcalls${zonder}`;
  });
}

/** The lines per role under the refusals, only when there is something to count. @param {Telling} t @param {string} inspring */
function rolRegels(t, inspring) {
  const uit = [];
  if (t.weigeringenPerRol.size > 0)
    uit.push(`${inspring}weigeringen per rol: ${rolDelen(t.weigeringenPerRol).join(', ')}`);
  if (t.subagentsPerRol.size > 0) uit.push(`${inspring}subagents: ${runDelen(t.subagentsPerRol, true).join('; ')}`);
  return uit;
}

/** @param {Telling & { ciRondes: Ci }} t */
function regelTekst(t) {
  const ci = `pushes ${String(t.pushes)} · ci-rondes ${String(t.ciRondes)}`;
  return `beurten ${String(t.beurten)} · eigenaarberichten ${String(t.eigenaarberichten)} · ${ci}`;
}

/** @param {string} naam @param {Telling & { ciRondes: Ci }} b */
function branchTekst(naam, b) {
  return [
    `  branch ${naam}: permissievragen ${String(b.prompts)}${perSleutel(b.promptsPerSleutel)}`,
    `    permissievragen per modus${perSleutel(b.promptsPerModus)}`,
    `    weigeringen ${String(b.weigeringen)}${perSleutel(b.weigeringenPerSleutel)} · ${regelTekst(b)}`,
    ...rolRegels(b, '    '),
  ];
}

/** @param {ReturnType<typeof overzicht>} sessies @param {string | null} dir */
export function alsTekst(sessies, dir) {
  if (sessies.size === 0) return `No measurements in ${dir ?? '(no git repo and no METING_DIR or METRICS_DIR)'}.\n`;
  const regels = [];
  for (const [sessie, t] of sessies) {
    regels.push(`sessie ${sessie}`, `  permissievragen ${String(t.prompts)}${perSleutel(t.promptsPerSleutel)}`);
    regels.push(`  permissievragen per modus${perSleutel(t.promptsPerModus)}`);
    regels.push(`  weigeringen ${String(t.weigeringen)}${perSleutel(t.weigeringenPerSleutel)}`, ...rolRegels(t, '  '));
    regels.push(`  ${regelTekst(t)}`);
    for (const [naam, b] of t.branches) regels.push(...branchTekst(naam, b));
  }
  return `${regels.join('\n')}\n`;
}

/** @param {number} seconden */
function duur(seconden) {
  const uren = Math.floor(seconden / 3600);
  const m = Math.floor((seconden % 3600) / 60);
  const s = String(seconden % 60).padStart(2, '0');
  return uren === 0 ? `${String(m)}:${s}` : `${String(uren)}:${String(m).padStart(2, '0')}:${s}`;
}

/** Calls of `agent reviewer`, deduplicated by ID. @param {readonly Regel[]} regels */
function reviewIds(regels) {
  return new Set(
    regels.filter((r) => r.e === 'PreToolUse' && subagent(r) && r.k === 'agent reviewer').map((r) => r.id ?? ''),
  );
}

/**
 * Review rounds per branch from the local metrics data; a branch without events is "onbekend", never 0.
 * @param {string | null} dir
 * @returns {(branch: string) => number | 'onbekend'}
 */
function reviewrondesPerBranch(dir) {
  /** @type {Map<string, Regel[]>} */
  const perBranch = new Map();
  for (const r of [...lees(dir).values()].flat()) voegToe(perBranch, r.b, r);
  return (branch) => {
    const regels = perBranch.get(branch);
    return regels === undefined ? 'onbekend' : reviewIds(regels).size;
  };
}

/** The counts per role of all sessions together. @param {readonly Telling[]} sessies */
function perRolSamen(sessies) {
  /** @type {Map<string, number>} */
  const weigeringenPerRol = new Map();
  /** @type {Map<string, Runs>} */
  const subagentsPerRol = new Map();
  for (const t of sessies) {
    for (const [rol, n] of t.weigeringenPerRol) weigeringenPerRol.set(rol, (weigeringenPerRol.get(rol) ?? 0) + n);
    for (const [rol, w] of t.subagentsPerRol) {
      const oud = subagentsPerRol.get(rol) ?? { runs: 0, toolcalls: 0, zonderTelling: 0 };
      subagentsPerRol.set(rol, {
        runs: oud.runs + w.runs,
        toolcalls: oud.toolcalls + w.toolcalls,
        zonderTelling: oud.zonderTelling + w.zonderTelling,
      });
    }
  }
  return { weigeringenPerRol: object(weigeringenPerRol), subagentsPerRol: object(subagentsPerRol) };
}

/**
 * The key figures of a branch over all sessions: lead time (s), review rounds, CI red, refusals (upper bound) and the
 * counts per role (spec agents-leveren).
 * @param {string | null} dir
 * @param {string} branch
 * @param {Record<string, string | undefined>} env
 */
export function prTabel(dir, branch, env) {
  const regels = [...lees(dir).values()].flat().filter((r) => r.b === branch);
  const tijden = bereik(regels.map((r) => r.t));
  const lijst = runs(ghOpties(env), branch, 'databaseId,createdAt,conclusion');
  const reviews = reviewIds(regels);
  const sessies = [...overzicht(dir, { branch }, () => 'onbekend').values()];
  /** @type {number | 'onbekend'} */
  const doorlooptijd = tijden === null ? 'onbekend' : Math.round((tijden.max - tijden.min) / 1000);
  return {
    leespad: 'see pnpm leespad',
    doorlooptijd,
    reviewrondes: reviews.size,
    ciRood: lijst === null ? 'onbekend' : lijst.filter((r) => r.conclusie === 'failure').length,
    weigeringen: sessies.reduce((n, t) => n + t.weigeringen, 0),
    ...perRolSamen(sessies),
  };
}

/** @param {ReturnType<typeof prTabel>} t */
function prTabelTekst(t) {
  const doorloop = t.doorlooptijd === 'onbekend' ? 'onbekend' : duur(t.doorlooptijd);
  const rijen = [
    ['Leespad (bytes)', t.leespad],
    ['Doorlooptijd', doorloop],
    ['Reviewrondes', String(t.reviewrondes)],
    ['CI-rood', String(t.ciRood)],
    ['Weigeringen (bovengrens)', String(t.weigeringen)],
    ['Weigeringen per rol', rolDelen(new Map(Object.entries(t.weigeringenPerRol))).join(' · ') || '0'],
    ['Subagents per rol', runDelen(new Map(Object.entries(t.subagentsPerRol)), false).join(' · ') || '0'],
  ];
  const lijnen = ['| Kerncijfer | Waarde |', '|---|---|', ...rijen.map(([naam, waarde]) => `| ${naam} | ${waarde} |`)];
  return `${lijnen.join('\n')}\n`;
}

/** @param {readonly string[]} args */
function opties(args) {
  /** @type {(naam: string) => string | undefined} */
  const waarde = (naam) => {
    const i = args.indexOf(naam);
    return i === -1 ? undefined : args[i + 1];
  };
  return {
    json: args.includes('--json'),
    prTabel: args.includes('--pr-tabel'),
    schaduw: args.includes('--schaduw'),
    sessie: waarde('--sessie'),
    branch: waarde('--branch'),
  };
}

/** `--schaduw`: the hits per check in shadow mode (spec schaduwmodus). @param {string | null} dir @param {ReturnType<typeof opties>} args */
function schaduw(dir, args) {
  const rijen = schaduwOverzicht(dir, repoRoot(process.cwd()) ?? process.cwd(), args.branch);
  process.stdout.write(args.json ? `${JSON.stringify({ schaduw: rijen }, null, 2)}\n` : schaduwTekst(rijen));
}

/** @param {readonly string[]} argv */
function main(argv) {
  if (argv.includes('--help')) {
    process.stdout.write(HELP);
    return;
  }
  const fouten = omgevingFouten(process.env);
  if (fouten.length > 0) {
    process.stderr.write(fouten.map((fout) => `${fout}\n`).join(''));
    process.exitCode = 1;
    return;
  }
  const args = opties(argv);
  const dir = opslagmap(process.cwd(), process.env);
  if (argv.includes('--trend')) {
    const prs = prsUitGh(ghOpties(process.env), reviewrondesPerBranch(dir));
    const t = prs === null ? null : trend(prs);
    process.stdout.write(args.json ? `${JSON.stringify({ trend: t }, null, 2)}\n` : trendTekst(t));
    return;
  }
  if (args.schaduw) {
    schaduw(dir, args);
    return;
  }
  if (args.prTabel) {
    if (args.branch === undefined || args.branch === '' || args.branch.startsWith('-')) {
      process.stderr.write('meting: --pr-tabel needs --branch <naam>\n');
      process.exitCode = 1;
      return;
    }
    const tabel = prTabel(dir, args.branch, process.env);
    process.stdout.write(args.json ? `${JSON.stringify({ prTabel: tabel }, null, 2)}\n` : prTabelTekst(tabel));
    return;
  }
  const filter = {
    ...(args.sessie === undefined ? {} : { sessie: args.sessie }),
    ...(args.branch === undefined ? {} : { branch: args.branch }),
  };
  const data = overzicht(dir, filter, ghCi(process.env));
  process.stdout.write(args.json ? alsJson(data) : alsTekst(data, dir));
}

/** The arguments with the English flags in their Dutch form (AC-19); both names of one flag is a usage error (AC-35). */
function dutchArgs() {
  try {
    return dutchFlags('meting.mjs', process.argv.slice(2), ['metricsFlags']);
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
 * @param {string | null} dir @param {string} branch @returns {Map<string, Venster>}
 */
export function sessieVensters(dir, branch) {
  /** @type {Map<string, Venster>} */
  const vensters = new Map();
  const perSessie = lees(dir);
  for (const sessie of [...perSessie.keys()].sort()) {
    const lijst = (perSessie.get(sessie) ?? []).filter((r) => r.b === branch);
    if (lijst.length > 0) vensters.set(sessie, venster(lijst));
  }
  return vensters;
}

/**
 * The `createdAt` times (ms, undefined when invalid) of the CI runs of a branch, one call per branch; null on an error,
 * timeout or invalid output (the same call and options as `ghCi`).
 * @param {Record<string, string | undefined>} env
 * @returns {(branch: string) => (number | undefined)[] | null}
 */
export function ghRunTijden(env) {
  const opties = ghOpties(env);
  /** @type {Map<string, (number | undefined)[] | null>} */
  const cache = new Map();
  return (branch) => {
    if (!cache.has(branch)) cache.set(branch, runs(opties, branch)?.map((r) => r.t) ?? null);
    return cache.get(branch) ?? null;
  };
}
