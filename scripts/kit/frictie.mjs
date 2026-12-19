// `node scripts/kit/frictie.mjs [--branch <name>] [--help]` (spec frictie): the role-gate refusals of one branch per rule
// and role, the retries that went through after a refusal (candidates only) and the refusals that occurred three times or
// more (stop rows), read from the local metrics directory (rails/hooks/lib/meting.mjs `opslagmap`). Reads only; no
// network and no `gh`. The numbers are meant for the `## Retro` heading of a PR. Tested in test/scripts/frictie.test.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { branch as currentBranch, opslagmap, repoRoot } from '../../rails/hooks/lib/meting.mjs';

/** @typedef {{ r: string, a: string, k: string }} Candidate */
/** @typedef {{ r: string, a: string, k: string, n: number }} StopRow */
/** @typedef {{ r: string, a: string, n: number }} RuleRole */
/** @typedef {{ refusals: number, perRuleRole: RuleRole[], candidates: Candidate[], stopRows: StopRow[] }} Friction */
/** @typedef {{ kind: 'refusal', t: string, r: string, a: string, k: string } | { kind: 'pre', a: string, k: string, tool: string, id: string } | { kind: 'post', id: string }} Entry */
/** @typedef {{ line: number, entry: Entry }} Numbered */

/** Keys that are never a candidate: no key at all, and a path outside the repo. */
const NO_CANDIDATE_KEYS = new Set(['', 'buiten-repo']);
/** Reading cannot redo a refused action. */
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
/** How many `PreToolUse` lines of the same role after a refusal can be its retry. */
const WINDOW = 3;
/** A stop row needs this many refusals. */
const STOP_COUNT = 3;
const MAX_ROWS = { rules: 4, candidates: 2, stops: 2 };

/** @param {Record<string, unknown>} r @param {string[]} names */
const strings = (r, names) => names.every((name) => typeof r[name] === 'string');

/** @param {string} text @param {string} branch @returns {Entry | null} */
function entryOf(text, branch) {
  /** @type {unknown} */
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = Object.fromEntries(Object.entries(value));
  if (r['e'] === 'Refusal' && strings(r, ['r', 'a', 'k', 'b']) && r['b'] === branch) {
    return {
      kind: 'refusal',
      t: typeof r['t'] === 'string' ? r['t'] : '',
      r: String(r['r']),
      a: String(r['a']),
      k: String(r['k']),
    };
  }
  if (r['e'] === 'PreToolUse' && strings(r, ['a', 'k', 'tool', 'id'])) {
    return { kind: 'pre', a: String(r['a']), k: String(r['k']), tool: String(r['tool']), id: String(r['id']) };
  }
  if ((r['e'] === 'PostToolUse' || r['e'] === 'PostToolUseFailure') && typeof r['id'] === 'string')
    return { kind: 'post', id: r['id'] };
  return null;
}

/** The valid entries of one session file, numbered by their line. @param {string} file @param {string} branch @returns {Numbered[]} */
function readFile(file, branch) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((text, line) => {
      const entry = entryOf(text, branch);
      return entry === null ? [] : [{ line, entry }];
    });
}

/**
 * The refusals of one session file whose retry went through, in file order.
 * @param {Numbered[]} lines
 * @returns {{ line: number, refusal: Extract<Entry, { kind: 'refusal' }> }[]}
 */
function candidatesOf(lines) {
  const passed = new Set(lines.flatMap(({ entry }) => (entry.kind === 'post' ? [entry.id] : [])));
  const pres = lines.flatMap(({ line, entry }) => (entry.kind === 'pre' ? [{ line, ...entry }] : []));
  return lines.flatMap(({ line, entry }) => {
    if (entry.kind !== 'refusal' || NO_CANDIDATE_KEYS.has(entry.k)) return [];
    const after = pres.filter((p) => p.line > line && p.a === entry.a);
    const refusedCall = after.find((p) => p.k === entry.k && !passed.has(p.id));
    const window = after.filter((p) => p !== refusedCall).slice(0, WINDOW);
    const retried = window.some((p) => p.k === entry.k && !READ_TOOLS.has(p.tool) && passed.has(p.id));
    return retried ? [{ line, refusal: entry }] : [];
  });
}

/** @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @template {{ n: number }} T @param {Map<string, T>} map @param {string} key @param {() => T} make */
function bump(map, key, make) {
  const found = map.get(key);
  if (found === undefined) map.set(key, make());
  else found.n += 1;
}

/** @param {{ r: string, a: string, k: string }[]} refusals */
function counts(refusals) {
  /** @type {Map<string, RuleRole>} */
  const perRule = new Map();
  /** @type {Map<string, StopRow>} */
  const perKey = new Map();
  for (const x of refusals) {
    bump(perRule, JSON.stringify([x.r, x.a]), () => ({ r: x.r, a: x.a, n: 1 }));
    bump(perKey, JSON.stringify([x.r, x.a, x.k]), () => ({ r: x.r, a: x.a, k: x.k, n: 1 }));
  }
  const order = (/** @type {RuleRole} */ x, /** @type {RuleRole} */ y) =>
    y.n - x.n || compare(x.r, y.r) || compare(x.a, y.a);
  return {
    perRuleRole: [...perRule.values()].sort(order),
    stopRows: [...perKey.values()].filter((x) => x.n >= STOP_COUNT).sort((x, y) => order(x, y) || compare(x.k, y.k)),
  };
}

/**
 * The friction record of one branch: refusals per rule and role, candidates and stop rows. A missing directory gives zeros.
 * @param {string | null} dir @param {string} branch @returns {Friction}
 */
export function frictie(dir, branch) {
  if (dir === null || !existsSync(dir)) return { refusals: 0, perRuleRole: [], candidates: [], stopRows: [] };
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .sort(compare);
  const found = names.flatMap((name) => {
    const lines = readFile(path.join(dir, name), branch);
    const refusals = lines.flatMap(({ entry }) => (entry.kind === 'refusal' ? [entry] : []));
    const candidates = candidatesOf(lines).map(({ line, refusal }) => ({ name, line, ...refusal }));
    return [{ refusals, candidates }];
  });
  const refusals = found.flatMap((f) => f.refusals);
  const candidates = found
    .flatMap((f) => f.candidates)
    .sort((x, y) => compare(x.t, y.t) || compare(x.name, y.name) || x.line - y.line)
    .map(({ r, a, k }) => ({ r, a, k }));
  return { refusals: refusals.length, ...counts(refusals), candidates };
}

/** @param {string} title @param {string[]} rows @param {number} max */
function section(title, rows, max) {
  if (rows.length === 0) return [];
  const more = rows.length > max ? [`  … ${String(rows.length - max)} more`] : [];
  return [title, ...rows.slice(0, max).map((row) => `  ${row}`), ...more];
}

/** The text of at most 15 lines for the `## Retro` heading. @param {Friction} result @param {string} branch @returns {string} */
export function frictieTekst(result, branch) {
  const key = (/** @type {string} */ k) => (k === '' ? '(no key)' : k);
  const header = `frictie ${branch}: ${String(result.refusals)} gate refusals (one per reason), ${String(result.candidates.length)} candidates, ${String(result.stopRows.length)} stop rows`;
  const lines = [
    header,
    ...section(
      'per rule and role:',
      result.perRuleRole.map((x) => `${x.r} ${x.a}: ${String(x.n)}`),
      MAX_ROWS.rules,
    ),
    ...section(
      'candidates (a retry that went through after a refusal):',
      result.candidates.map((x) => `${x.r} ${x.a} ${key(x.k)}`),
      MAX_ROWS.candidates,
    ),
    ...section(
      'stop rule signal (same refusal 3 times or more):',
      result.stopRows.map((x) => `${x.r} ${x.a} ${key(x.k)}: ${String(x.n)}`),
      MAX_ROWS.stops,
    ),
  ];
  return `${lines.join('\n')}\n`;
}

const HELP = `Usage: node scripts/kit/frictie.mjs [--branch <name>] [--help]

Role-gate refusals of one branch (default: the current branch), read from the local metrics directory (METING_DIR or
<git common dir>/agent-meting). The numbers are for the \`## Retro\` heading of a PR.
- per rule and role: one count per refusal reason, so one refused call with two reasons counts twice.
- candidates: a retry that went through right after a refusal (same role and key). Only a candidate: a Bash key is a
  prefix such as \`git push\`, so a nearby passed call can match.
- stop rows: the same rule, role and key refused 3 times or more on the branch. A signal for the stop rule of
  \`opleveren\`, not proof of three in a row.
These are role-gate refusals, not the upper bound that \`pnpm meting --pr-tabel\` shows.
`;

/** @param {readonly string[]} argv @returns {{ help: boolean, branch: string | undefined } | string} a usage error as text */
function parse(argv) {
  let help = false;
  /** @type {string | undefined} */
  let chosen;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help') help = true;
    else if (arg === '--branch') {
      const value = argv[i + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'frictie: --branch needs a branch name';
      chosen = value;
      i += 1;
    } else return `frictie: unknown option ${String(arg)} (see --help)`;
  }
  return { help, branch: chosen };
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
  const name = args.branch ?? currentBranch(repoRoot(process.cwd()));
  process.stdout.write(frictieTekst(frictie(opslagmap(process.cwd(), process.env), name), name));
}

const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
