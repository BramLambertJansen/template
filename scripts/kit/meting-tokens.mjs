// Tokens per role from local Claude Code transcripts: `pnpm meting:tokens [<directory>] [--json] [--help]`.
// Reads `<dir>/<session>.jsonl` (main session) and `<dir>/<session>/subagents/agent-<id>.jsonl` with
// `agent-<id>.meta.json` (`agentType` is the role; without meta the role is "unknown"). Default directory:
// `~/.claude/projects/<repo root with every non-alphanumeric character replaced by "-">`. Read-only, local files only,
// no hook and no network. One message id can repeat over several transcript lines with the same usage: usage is counted
// once per id (taken from the first line of that id), tool_use blocks on every line. Broken JSON lines and the model `<synthetic>` (no call, no context) are skipped.
// Baseline for the token levers in docs/plans/backlog/framework-refactor-review.md section 5.
// Tested in test/rails/meting-tokens.test.ts.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { veld } from './veld.mjs';

const TOP_TOOLS = 12;
const MAIN_ROLE = 'main';
const UNKNOWN_ROLE = 'unknown';
const SYNTHETIC = '<synthetic>';

const HELP = `Usage: pnpm meting:tokens [<directory>] [--json] [--help]

Tokens per role from local Claude Code transcripts (no hook, no network).
  <directory>  Transcript directory; default ~/.claude/projects/<repo root with non-alphanumerics as "-">.
  --json       Machine-readable output.
  --help       This explanation.
`;

/**
 * @typedef {{ sessions: number, calls: number, input: number, cacheCreation: number, cacheRead: number, output: number,
 *   minContext: number, maxContext: number, contextSum: number, tools: Map<string, number>, models: Map<string, number> }} Role
 */

/** Claude Code's directory name for a project root. @param {string} root @param {string} [home] */
export function defaultDirectory(root, home = homedir()) {
  return path.join(home, '.claude', 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
}

/** @returns {Role} */
function newRole() {
  return {
    sessions: 0,
    calls: 0,
    input: 0,
    cacheCreation: 0,
    cacheRead: 0,
    output: 0,
    minContext: Infinity,
    maxContext: 0,
    contextSum: 0,
    tools: new Map(),
    models: new Map(),
  };
}

/** @param {unknown} value */
function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Parsed lines of a transcript; broken lines are skipped. @param {string} text @returns {unknown[]} */
export function parseLines(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      try {
        /** @type {unknown} */
        const parsed = JSON.parse(line);
        return [parsed];
      } catch {
        return [];
      }
    });
}

/** @param {Map<string, number>} map @param {string} key */
function bump(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** @param {Role} role @param {unknown} message */
function countUsage(role, message) {
  const usage = veld(message, 'usage');
  const input = num(veld(usage, 'input_tokens'));
  const creation = num(veld(usage, 'cache_creation_input_tokens'));
  const read = num(veld(usage, 'cache_read_input_tokens'));
  const model = String(veld(message, 'model') ?? UNKNOWN_ROLE);
  if (model === SYNTHETIC) return;
  role.calls += 1;
  role.input += input;
  role.cacheCreation += creation;
  role.cacheRead += read;
  role.output += num(veld(usage, 'output_tokens'));
  const context = input + creation + read;
  role.minContext = Math.min(role.minContext, context);
  role.maxContext = Math.max(role.maxContext, context);
  role.contextSum += context;
  bump(role.models, model);
}

/**
 * Adds the parsed lines of one transcript (one session) to a role. `seen` holds the counted message ids; share one set
 * per run so a resumed session that copies history into a new file is not counted twice.
 * @param {Role} role @param {readonly unknown[]} lines @param {Set<string>} [seen]
 */
export function countLines(role, lines, seen = new Set()) {
  role.sessions += 1;
  for (const line of lines) {
    const message = veld(line, 'message');
    if (veld(line, 'type') !== 'assistant' || typeof veld(message, 'usage') !== 'object') continue;
    const content = veld(message, 'content');
    for (const block of Array.isArray(content) ? content : []) {
      if (veld(block, 'type') === 'tool_use') bump(role.tools, String(veld(block, 'name') ?? UNKNOWN_ROLE));
    }
    const id = veld(message, 'id');
    if (typeof id === 'string') {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    countUsage(role, message);
  }
}

/** @param {string} file */
function readLines(file) {
  return parseLines(readFileSync(file, 'utf8'));
}

/** The role name of a subagent transcript from its meta file. @param {string} metaFile */
function roleName(metaFile) {
  if (!existsSync(metaFile)) return UNKNOWN_ROLE;
  try {
    /** @type {unknown} */
    const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
    const type = veld(meta, 'agentType');
    return typeof type === 'string' && type !== '' ? type : UNKNOWN_ROLE;
  } catch {
    return UNKNOWN_ROLE;
  }
}

/** @param {string} dir @returns {string[]} */
function jsonlIn(dir) {
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.jsonl')) : [];
}

/**
 * Counts every transcript in a directory per role.
 * @param {string} dir
 * @returns {Map<string, Role>}
 */
export function collect(dir) {
  /** @type {Map<string, Role>} */
  const roles = new Map();
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string} name */
  const roleFor = (name) => {
    const role = roles.get(name) ?? newRole();
    roles.set(name, role);
    return role;
  };
  for (const file of jsonlIn(dir)) {
    countLines(roleFor(MAIN_ROLE), readLines(path.join(dir, file)), seen);
    const sub = path.join(dir, file.replace(/\.jsonl$/, ''), 'subagents');
    for (const agent of jsonlIn(sub)) {
      const meta = path.join(sub, agent.replace(/\.jsonl$/, '.meta.json'));
      countLines(roleFor(roleName(meta)), readLines(path.join(sub, agent)), seen);
    }
  }
  return roles;
}

/** @param {number} part @param {number} whole */
function percent(part, whole) {
  return whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10;
}

/**
 * The report from counted roles: per role and in total.
 * @param {ReadonlyMap<string, Role>} roles
 */
export function report(roles) {
  const sum = (/** @type {Role} */ r) => r.input + r.cacheCreation + r.cacheRead + r.output;
  const all = [...roles.values()];
  const total = all.reduce((s, r) => s + sum(r), 0);
  const cacheRead = all.reduce((s, r) => s + r.cacheRead, 0);
  const inputAll = all.reduce((s, r) => s + r.input + r.cacheCreation + r.cacheRead, 0);
  const perRole = [...roles.entries()]
    .sort((a, b) => b[1].cacheRead - a[1].cacheRead)
    .map(([name, r]) => {
      const withContext = r.minContext !== Infinity;
      return {
        role: name,
        sessions: r.sessions,
        calls: r.calls,
        inputAndCacheCreation: r.input + r.cacheCreation,
        cacheRead: r.cacheRead,
        output: r.output,
        share: percent(sum(r), total),
        minContext: withContext ? r.minContext : null,
        maxContext: withContext ? r.maxContext : null,
        averageContext: withContext ? Math.round(r.contextSum / r.calls) : null,
        models: [...r.models.keys()],
      };
    });
  const tools = [...(roles.get(MAIN_ROLE)?.tools ?? new Map()).entries()].sort((a, b) => b[1] - a[1]);
  return {
    roles: perRole,
    total: { tokens: total, cacheReadShareOfInput: percent(cacheRead, inputAll) },
    mainTopTools: tools.slice(0, TOP_TOOLS).map(([name, count]) => ({ name, count })),
  };
}

/** @param {number | null} n */
function kilo(n) {
  return n === null ? '-' : `${(n / 1000).toFixed(0)}K`;
}

/** @param {number} n */
function mega(n) {
  return `${(n / 1e6).toFixed(2)}M`;
}

/** Markdown text of a report. @param {ReturnType<typeof report>} data */
export function render(data) {
  const header = [
    '| Role | Sessions | Calls | Input+create | Cache read | Output | Share | Min ctx | Avg ctx | Max ctx | Models |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const rows = data.roles.map(
    (r) =>
      `| ${r.role} | ${String(r.sessions)} | ${String(r.calls)} | ${mega(r.inputAndCacheCreation)} | ${mega(r.cacheRead)} | ${kilo(r.output)} | ${String(r.share)}% | ${kilo(r.minContext)} | ${kilo(r.averageContext)} | ${kilo(r.maxContext)} | ${r.models.join(', ')} |`,
  );
  const tools = data.mainTopTools.map((t) => `${t.name} ${String(t.count)}`).join(', ');
  return `${[
    ...header,
    ...rows,
    '',
    `Total tokens ${mega(data.total.tokens)}; cache-read share of input ${String(data.total.cacheReadShareOfInput)}%`,
    '',
    `Main session tool calls: ${tools === '' ? 'none' : tools}`,
  ].join('\n')}\n`;
}

/** @param {readonly string[]} argv @param {{ out: (text: string) => void, root?: string, home?: string }} io @returns {number} */
export function main(argv, io) {
  if (argv.includes('--help')) {
    io.out(HELP);
    return 0;
  }
  const dir = argv.find((arg) => !arg.startsWith('--')) ?? defaultDirectory(io.root ?? process.cwd(), io.home);
  if (existsSync(dir) && !statSync(dir).isDirectory()) {
    io.out(`${dir} is not a directory; give the transcript directory.\n`);
    return 1;
  }
  if (!existsSync(dir)) {
    io.out(`No transcript directory found at ${dir}; nothing to measure.\n`);
    return 0;
  }
  const data = report(collect(dir));
  io.out(argv.includes('--json') ? `${JSON.stringify(data, null, 2)}\n` : render(data));
  return 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    root: path.resolve(import.meta.dirname, '../..'),
  });
}
