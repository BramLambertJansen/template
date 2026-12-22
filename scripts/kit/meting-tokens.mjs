// Tokens per role and model from local Claude Code transcripts: `pnpm meting:tokens [<directory>] [--json] [--help]`.
// Reads `<dir>/<session>.jsonl` (main session) and `<dir>/<session>/subagents/agent-<id>.jsonl` with
// `agent-<id>.meta.json` (`agentType` is the role; without meta the role is "unknown"). Default directory:
// `~/.claude/projects/<repo root with every non-alphanumeric character replaced by "-">`. Read-only, local files only,
// no hook and no network. One message id can repeat over several transcript lines with the same usage: usage is counted
// once per id (taken from the first line of that id), tool_use blocks on every line. Broken JSON lines and the model `<synthetic>` (no call, no context) are skipped.
// Main context mix (docs/template/specs/context-mix.md): for the main role, tool_result bytes per source key (Bash first
// word(s), Read directory, Agent type, other tool name), weighted by the calls after the result up to the next
// `compact_boundary`; sidechain lines are skipped and a tool_use_id is counted once per run.
// Hand-over (same spec): the input bytes of `Agent`, `Task` and `SendMessage` blocks and the bytes of what comes back
// (their tool_result, hand-back lines, task notifications), weighted the same way, as a share of the main cache reads.
// Per role, one row per model (calls, input plus cache creation, cache read, output; spec tokens-per-model).
// `collect(dir, sessions)` counts only the transcripts of a session set (scripts/kit/retro.mjs, spec retro); `modelTable`
// and `mega` are shared with that block.
// Baseline for the token levers in docs/plans/backlog/framework-refactor-review.md section 5.
// Tested in test/rails/meting-tokens.test.ts, meting-tokens-mix.test.ts, meting-tokens-handover.test.ts and
// meting-tokens-model.test.ts.
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { veld } from './veld.mjs';

const TOP_TOOLS = 12;
const MIX_ROWS = 10;
const MAIN_ROLE = 'main';
const UNKNOWN_ROLE = 'unknown';
const SYNTHETIC = '<synthetic>';
const DISPATCH_TOOLS = new Set(['Agent', 'Task', 'SendMessage']);
const BYTES_PER_TOKEN = 4;

const HELP = `Usage: pnpm meting:tokens [<directory>] [--json] [--help]

Tokens per role and model from local Claude Code transcripts (no hook, no network).
  <directory>  Transcript directory; default ~/.claude/projects/<repo root with non-alphanumerics as "-">.
  --json       Machine-readable output.
  --help       This explanation.
`;

/**
 * @typedef {{ sessions: number, calls: number, input: number, cacheCreation: number, cacheRead: number, output: number,
 *   minContext: number, maxContext: number, contextSum: number, tools: Map<string, number>, models: Map<string, number>,
 *   mix: Map<string, { results: number, bytes: number, weight: number }>, perModel: Map<string, ModelTokens>,
 *   handover: { dispatches: Traffic, reports: Traffic } }} Role
 * @typedef {{ count: number, bytes: number, weight: number }} Traffic
 * @typedef {{ calls: number, inputAndCacheCreation: number, cacheRead: number, output: number }} ModelTokens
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
    mix: new Map(),
    perModel: new Map(),
    handover: { dispatches: { count: 0, bytes: 0, weight: 0 }, reports: { count: 0, bytes: 0, weight: 0 } },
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

/** @param {Role} role @param {unknown} message @returns {boolean} whether a call was counted */
function countUsage(role, message) {
  const usage = veld(message, 'usage');
  const input = num(veld(usage, 'input_tokens'));
  const creation = num(veld(usage, 'cache_creation_input_tokens'));
  const read = num(veld(usage, 'cache_read_input_tokens'));
  const model = String(veld(message, 'model') ?? UNKNOWN_ROLE);
  if (model === SYNTHETIC) return false;
  const output = num(veld(usage, 'output_tokens'));
  role.calls += 1;
  role.input += input;
  role.cacheCreation += creation;
  role.cacheRead += read;
  role.output += output;
  const entry = role.perModel.get(model) ?? { calls: 0, inputAndCacheCreation: 0, cacheRead: 0, output: 0 };
  entry.calls += 1;
  entry.inputAndCacheCreation += input + creation;
  entry.cacheRead += read;
  entry.output += output;
  role.perModel.set(model, entry);
  const context = input + creation + read;
  role.minContext = Math.min(role.minContext, context);
  role.maxContext = Math.max(role.maxContext, context);
  role.contextSum += context;
  bump(role.models, model);
  return true;
}

const SHELL_WORDS = new Set(['pnpm', 'node', 'git', 'gh']);

/** @param {unknown} command */
function bashKey(command) {
  const words = String(command ?? '')
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');
  while (words.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? '')) words.shift();
  const first = words[0];
  if (first === undefined) return 'Bash';
  return `Bash ${SHELL_WORDS.has(first) ? words.slice(0, 2).join(' ') : first}`;
}

/** @param {unknown} filePath @param {unknown} cwd */
function readKey(filePath, cwd) {
  if (typeof filePath !== 'string' || filePath === '') return 'Read';
  const name = path.basename(filePath);
  if (typeof cwd !== 'string' || cwd === '') return `Read ${name}`;
  const relative = path.relative(cwd, path.resolve(cwd, filePath));
  if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    return `Read ${name}`;
  return `Read ${relative.split(path.sep).slice(0, 2).join('/')}`;
}

/** Source key of a tool_use block. @param {unknown} block @param {unknown} cwd */
function sourceKey(block, cwd) {
  const name = String(veld(block, 'name') ?? UNKNOWN_ROLE);
  const input = veld(block, 'input');
  /** @param {string} label @param {string} field */
  const labelled = (label, field) => {
    const value = veld(input, field);
    return typeof value === 'string' && value !== '' ? `${label} ${value}` : label;
  };
  if (name === 'Bash') return bashKey(veld(input, 'command'));
  if (name === 'Read') return readKey(veld(input, 'file_path'), cwd);
  if (name === 'Agent' || name === 'Task') return labelled('Agent', 'subagent_type');
  if (name === 'Skill') return labelled('Skill', 'skill');
  return name;
}

/** UTF-8 bytes of a tool_result's text. @param {unknown} content */
function resultBytes(content) {
  if (typeof content === 'string') return Buffer.byteLength(content);
  if (!Array.isArray(content)) return 0;
  return content.reduce((sum, part) => {
    const text = veld(part, 'text');
    return sum + (typeof text === 'string' ? Buffer.byteLength(text) : 0);
  }, 0);
}

/**
 * @typedef {{ uses: Map<string, string>, pending: { key: string, bytes: number, at: number }[], calls: number,
 *   dispatchIds: Set<string>, sent: { kind: 'dispatches' | 'reports', bytes: number, at: number }[] }} FileState
 */

/** @param {unknown} line @returns {unknown[]} */
function blocksOf(line) {
  const content = veld(veld(line, 'message'), 'content');
  return Array.isArray(content) ? content : [];
}

/** Remembers the source key of every tool_use of an assistant line. @param {FileState} file @param {unknown} line */
function recordUses(file, line) {
  for (const block of blocksOf(line)) {
    const id = veld(block, 'id');
    if (veld(block, 'type') === 'tool_use' && typeof id === 'string') {
      file.uses.set(id, sourceKey(block, veld(line, 'cwd')));
    }
  }
}

/** Books the pending items with their weight and starts a new compaction segment. @param {Role} role @param {FileState} file */
function flushSegment(role, file) {
  for (const { key, bytes, at } of file.pending) {
    const entry = role.mix.get(key) ?? { results: 0, bytes: 0, weight: 0 };
    entry.results += 1;
    entry.bytes += bytes;
    entry.weight += bytes * (file.calls - at);
    role.mix.set(key, entry);
  }
  for (const { kind, bytes, at } of file.sent) {
    const entry = role.handover[kind];
    entry.count += 1;
    entry.bytes += bytes;
    entry.weight += bytes * (file.calls - at);
  }
  file.pending = [];
  file.sent = [];
  file.calls = 0;
}

/** @param {FileState} file @param {unknown} line @param {Set<string>} seen */
function recordResults(file, line, seen) {
  for (const block of blocksOf(line)) {
    if (veld(block, 'type') !== 'tool_result') continue;
    const id = veld(block, 'tool_use_id');
    if (typeof id === 'string') {
      if (seen.has(`result:${id}`)) continue;
      seen.add(`result:${id}`);
    }
    const key = typeof id === 'string' ? file.uses.get(id) : undefined;
    const bytes = resultBytes(veld(block, 'content'));
    file.pending.push({ key: key ?? UNKNOWN_ROLE, bytes, at: file.calls });
    if (typeof id === 'string' && file.dispatchIds.has(id)) file.sent.push({ kind: 'reports', bytes, at: file.calls });
  }
}

/**
 * Records the dispatch blocks of a main assistant line, after its call is counted so that call is not in the weight.
 * @param {FileState} file @param {unknown} line @param {Set<string>} seen
 */
function recordDispatches(file, line, seen) {
  for (const block of blocksOf(line)) {
    if (veld(block, 'type') !== 'tool_use' || !DISPATCH_TOOLS.has(String(veld(block, 'name')))) continue;
    const id = veld(block, 'id');
    if (typeof id === 'string') {
      file.dispatchIds.add(id);
      if (seen.has(`dispatch:${id}`)) continue;
      seen.add(`dispatch:${id}`);
    }
    const bytes = Buffer.byteLength(JSON.stringify(veld(block, 'input') ?? {}));
    file.sent.push({ kind: 'dispatches', bytes, at: file.calls });
  }
}

/** The text of a string or of the `text` parts of a content array. @param {unknown} content */
function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => String(veld(part, 'text') ?? '')).join('');
}

/**
 * The content of a line that reports back from a helper (hand-back or task notification of a dispatch in this file),
 * otherwise undefined.
 * @param {FileState} file @param {unknown} line @returns {unknown}
 */
function reportContent(file, line) {
  const type = veld(line, 'type');
  const origin = veld(line, 'origin');
  const content = veld(veld(line, 'message'), 'content');
  if (type === 'user' && veld(origin, 'handback') === true) return content;
  const attachment = veld(line, 'attachment');
  const queued =
    type === 'attachment' &&
    veld(attachment, 'type') === 'queued_command' &&
    veld(attachment, 'commandMode') === 'task-notification';
  if (!queued && !(type === 'user' && veld(origin, 'kind') === 'task-notification')) return undefined;
  const notice = queued ? veld(attachment, 'prompt') : content;
  const id = /<tool-use-id>([^<]*)<\/tool-use-id>/.exec(textOf(notice))?.[1];
  return id !== undefined && file.dispatchIds.has(id) ? notice : undefined;
}

/** Records a report line, once per line uuid. @param {FileState} file @param {unknown} line @param {Set<string>} seen */
function recordReport(file, line, seen) {
  const content = reportContent(file, line);
  if (content === undefined) return;
  const uuid = veld(line, 'uuid');
  if (typeof uuid === 'string') {
    if (seen.has(`report:${uuid}`)) return;
    seen.add(`report:${uuid}`);
  }
  file.sent.push({ kind: 'reports', bytes: resultBytes(content), at: file.calls });
}

/** Counts one assistant line; returns whether it was a counted call. @param {Role} role @param {unknown} line @param {Set<string>} seen */
function countAssistant(role, line, seen) {
  const message = veld(line, 'message');
  if (typeof veld(message, 'usage') !== 'object') return false;
  for (const block of blocksOf(line)) {
    if (veld(block, 'type') === 'tool_use') bump(role.tools, String(veld(block, 'name') ?? UNKNOWN_ROLE));
  }
  const id = veld(message, 'id');
  if (typeof id === 'string') {
    if (seen.has(id)) return false;
    seen.add(id);
  }
  return countUsage(role, message);
}

/**
 * Adds the parsed lines of one transcript (one session) to a role. `seen` holds the counted message, tool result,
 * dispatch and report ids; share one set per run so a resumed session that copies history into a new file is not counted twice.
 * @param {Role} role @param {readonly unknown[]} lines @param {Set<string>} [seen]
 */
export function countLines(role, lines, seen = new Set()) {
  role.sessions += 1;
  /** @type {FileState} */
  const file = { uses: new Map(), pending: [], calls: 0, dispatchIds: new Set(), sent: [] };
  for (const line of lines) {
    const type = veld(line, 'type');
    const main = veld(line, 'isSidechain') !== true;
    if (type === 'system' && veld(line, 'subtype') === 'compact_boundary') flushSegment(role, file);
    else if (type === 'assistant') {
      if (main) recordUses(file, line);
      if (countAssistant(role, line, seen) && main) file.calls += 1;
      if (main) recordDispatches(file, line, seen);
    } else if (main) {
      if (type === 'user') recordResults(file, line, seen);
      recordReport(file, line, seen);
    }
  }
  flushSegment(role, file);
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
 * Counts every transcript in a directory per role; with `sessions` only the transcripts named `<id>.jsonl` for an id in
 * the set (and their `subagents/`).
 * @param {string} dir
 * @param {ReadonlySet<string>} [sessions]
 * @returns {Map<string, Role>}
 */
export function collect(dir, sessions) {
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
  const files = jsonlIn(dir).filter((file) => sessions === undefined || sessions.has(file.replace(/\.jsonl$/, '')));
  for (const file of files) {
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

/** Rows per model of a role: calls descending, then model in code-unit order. @param {Role} role */
function perModelRows(role) {
  return [...role.perModel.entries()]
    .map(([model, t]) => ({
      model,
      calls: t.calls,
      inputAndCacheCreation: t.inputAndCacheCreation,
      cacheRead: t.cacheRead,
      output: t.output,
    }))
    .sort((a, b) => b.calls - a.calls || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0));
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
        perModel: perModelRows(r),
      };
    });
  const tools = [...(roles.get(MAIN_ROLE)?.tools ?? new Map()).entries()].sort((a, b) => b[1] - a[1]);
  return {
    roles: perRole,
    total: { tokens: total, cacheReadShareOfInput: percent(cacheRead, inputAll) },
    mainTopTools: tools.slice(0, TOP_TOOLS).map(([name, count]) => ({ name, count })),
    mainContextMix: contextMix(roles.get(MAIN_ROLE)),
    mainHandover: handover(roles.get(MAIN_ROLE)),
  };
}

/** Hand-over of the main role; the shares estimate tokens as bytes / 4. @param {Role | undefined} role */
function handover(role) {
  const { dispatches, reports } = (role ?? newRole()).handover;
  const share = (/** @type {number} */ weight) => percent(weight / BYTES_PER_TOKEN, role?.cacheRead ?? 0);
  return {
    dispatches: { ...dispatches, share: share(dispatches.weight) },
    reports: { ...reports, share: share(reports.weight) },
    share: share(dispatches.weight + reports.weight),
  };
}

/** The text line of the hand-over. @param {ReturnType<typeof handover>} data */
function handoverLine({ dispatches, reports, share }) {
  if (dispatches.count === 0 && reports.count === 0) return 'Main hand-over: none';
  const part = (/** @type {typeof dispatches} */ t) =>
    `${String(t.count)} (${(t.bytes / 1000).toFixed(0)} KB, ${String(t.share)}%)`;
  return `Main hand-over: dispatches ${part(dispatches)}, reports ${part(reports)}, together ${String(share)}% of main cache reads (estimate, 4 bytes per token)`;
}

/** Rows of the main context mix, heaviest first. @param {Role | undefined} role */
function contextMix(role) {
  const entries = role === undefined ? [] : [...role.mix.entries()];
  const total = entries.reduce((sum, [, e]) => sum + e.weight, 0);
  return entries
    .map(([key, e]) => ({ key, results: e.results, bytes: e.bytes, weight: e.weight, share: percent(e.weight, total) }))
    .sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** @param {number | null} n */
function kilo(n) {
  return n === null ? '-' : `${(n / 1000).toFixed(0)}K`;
}

/** Millions with two decimals. @param {number} n */
export function mega(n) {
  return `${(n / 1e6).toFixed(2)}M`;
}

/** Header, separator and one row per role and model of the `Tokens per model:` table. @param {ReturnType<typeof report>} data */
export function modelTable(data) {
  const rows = data.roles.flatMap((r) =>
    r.perModel.map(
      (m) =>
        `| ${r.role} | ${m.model} | ${String(m.calls)} | ${mega(m.inputAndCacheCreation)} | ${mega(m.cacheRead)} | ${kilo(m.output)} |`,
    ),
  );
  return ['| Role | Model | Calls | Input+create | Cache read | Output |', '|---|---|---|---|---|---|', ...rows];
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
  const mix = data.mainContextMix
    .slice(0, MIX_ROWS)
    .map((m) => `${String(m.share)}% ${m.key} (${String(m.results)} results, ${(m.bytes / 1000).toFixed(0)} KB)`);
  return `${[
    ...header,
    ...rows,
    '',
    'Tokens per model:',
    ...modelTable(data),
    '',
    `Total tokens ${mega(data.total.tokens)}; cache-read share of input ${String(data.total.cacheReadShareOfInput)}%`,
    '',
    `Main session tool calls: ${tools === '' ? 'none' : tools}`,
    '',
    ...(mix.length === 0 ? ['Main context mix: none'] : ['Main context mix (share of re-read bytes):', ...mix]),
    '',
    handoverLine(data.mainHandover),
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
