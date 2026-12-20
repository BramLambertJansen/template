// Metrics per session and branch (ADR 0046 point 36): the pure parts of the metrics hook (rails/hooks/meting.mjs) and the
// storage the overview (scripts/kit/meting.mjs) reads. Only counts and keys: never prompt or answer text, command arguments
// beyond the prefix, file content or secrets. Tested in test/hooks/meting.test.ts.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { canonical, envValue } from './bilingual.mjs';
import { payloadCwd } from './root.mjs';

const TOOL_EVENTS = new Set(['PreToolUse', 'PermissionRequest', 'PermissionDenied', 'PostToolUse', 'PostToolUseFailure']);
const EVENTS = new Set([...TOOL_EVENTS, 'UserPromptSubmit', 'Stop', 'SessionEnd']);
// Only for these programs is the second word a subcommand; for others it can be a secret or a name.
const SUBCOMMANDO = new Set(['git', 'pnpm', 'npm', 'npx', 'gh', 'mise', 'corepack', 'dbmate', 'yarn']);
const PAD_VELD = new Map([
  ['Edit', 'file_path'],
  ['Write', 'file_path'],
  ['MultiEdit', 'file_path'],
  ['Read', 'file_path'],
  ['NotebookEdit', 'notebook_path'],
]);

/** @param {unknown} value @returns {Record<string, unknown>} */
function record(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' ? value : undefined;
}

const SYMBOLIC_HEAD = /^ref:[ \t]*refs\/([^\r\n]+)$/;
const DETACHED_HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const INVALID_REF_SYNTAX = /[~^:?*[\\]|\.\.|@\{|\.$/;

/** Check Git ref names without a Git process. Non-breaking spaces are valid. @param {string} head */
function symbolicRef(head) {
  const ref = SYMBOLIC_HEAD.exec(head)?.[1];
  if (ref === undefined || INVALID_REF_SYNTAX.test(ref)) return undefined;
  if (ref.split('/').some((part) => part === '' || part.startsWith('.') || part.endsWith('.lock'))) return undefined;
  for (const char of ref) {
    const code = char.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) return undefined;
  }
  return ref;
}

/** The Git directory itself or the target of a worktree pointer. Read directly (codeql-bewaking/AC-4). @param {string} root */
function gitDir(root) {
  const dir = path.join(root, '.git');
  /** @type {string} */
  let inhoud;
  try {
    inhoud = readFileSync(dir, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EISDIR') return dir;
    throw error;
  }
  const verwijzing = /^gitdir: ([^\r\n]+)$/.exec(inhoud.replace(/[ \t\r\n]+$/, ''))?.[1];
  return verwijzing === undefined ? null : path.resolve(root, verwijzing);
}

/** An empty sandbox mount point named `.git` is no checkout. @param {string} root */
function readRepo(root) {
  try {
    const dir = gitDir(root);
    if (dir === null) return null;
    const head = readFileSync(path.join(dir, 'HEAD'), 'utf8').replace(/[ \t\r\n]+$/, '');
    return symbolicRef(head) !== undefined || DETACHED_HEAD.test(head) ? { root, dir, head } : null;
  } catch {
    return null;
  }
}

/** @param {string} cwd */
function findRepo(cwd) {
  for (let root = path.resolve(cwd); ; root = path.dirname(root)) {
    const repo = readRepo(root);
    if (repo !== null) return repo;
    if (path.dirname(root) === root) return null;
  }
}

/** The nearest checkout from `cwd`; null outside a repo. @param {string} cwd */
export function repoRoot(cwd) {
  return findRepo(cwd)?.root ?? null;
}

/** The shared git dir: `<gitdir>/commondir` if it exists (a worktree), otherwise the git dir itself. @param {string} dir */
function commonDir(dir) {
  const bestand = path.join(dir, 'commondir');
  return existsSync(bestand) ? path.resolve(dir, readFileSync(bestand, 'utf8').trim()) : dir;
}

/** @param {string | undefined} head */
function branchFromHead(head) {
  if (head === undefined) return 'onbekend';
  const ref = symbolicRef(head);
  if (ref?.startsWith('heads/')) return ref.slice('heads/'.length);
  return DETACHED_HEAD.test(head) ? 'detached' : 'onbekend';
}

/** Branch from `HEAD` in the git dir, without a git process. @param {string | null} root */
export function branch(root) {
  return branchFromHead(root === null ? undefined : readRepo(root)?.head);
}

/** Bash: at most two safe words (the second only after a program from SUBCOMMANDO); `X=..` can be a secret. @param {string} command */
export function bashSleutel(command) {
  const [eerste = '', tweede = '', ...rest] = command.trim().split(/\s+/);
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(eerste)) return 'env-toewijzing';
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(eerste)) return '';
  // A trial push is no CI round: fixed label; the arguments are only read, never stored.
  if (eerste === 'git' && tweede === 'push' && rest.some((w) => w === '--dry-run' || w === '-n')) return 'git push --dry-run';
  return SUBCOMMANDO.has(eerste) && /^[a-z][a-z0-9:_-]*$/.test(tweede) ? `${eerste} ${tweede}` : eerste;
}

/** Subagent: only the type (fixed lower-case letters), never prompt or description. @param {unknown} type */
function agentSleutel(type) {
  return typeof type === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(type) ? `agent ${type}` : 'agent';
}

/** Path relative to the repo root (without a repo: to cwd); outside it `buiten-repo`. @param {unknown} pad @param {string} cwd */
function padSleutel(pad, cwd) {
  if (typeof pad !== 'string' || pad === '') return '';
  const rel = path.relative(repoRoot(cwd) ?? path.resolve(cwd), path.resolve(cwd, pad));
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return 'buiten-repo';
  return rel === '' ? '.' : rel.split(path.sep).join('/');
}

/** @param {string} tool @param {Record<string, unknown>} input @param {string} cwd */
export function sleutel(tool, input, cwd) {
  if (tool.startsWith('mcp__')) return tool;
  if (tool === 'Bash') return bashSleutel(text(input['command']) ?? '');
  if (tool === 'Agent' || tool === 'Task') return agentSleutel(input['subagent_type']);
  const veld = PAD_VELD.get(tool);
  return veld === undefined ? '' : padSleutel(input[veld], cwd);
}

/**
 * Tool calls of a finished subagent run: only the integer `totalToolUseCount` from the `tool_response`, never tokens or
 * text (spec agents-leveren, OV-2); if it is missing (a start in the background), undefined.
 * @param {unknown} response
 */
function toolcalls(response) {
  const n = record(response)['totalToolUseCount'];
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** @param {unknown} value */
function sessieId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) ? value : 'onbekend';
}

/** The permission_mode as a fixed mode name (letters only); otherwise undefined and `m` is left out. @param {unknown} value */
function modus(value) {
  return typeof value === 'string' && /^[a-zA-Z]+$/.test(value) ? value : undefined;
}

/** The fields `{t,e,s,b,a}` that every metrics line has. @param {Record<string, unknown>} p @param {string} e @param {Date} nu */
function basisVelden(p, e, nu) {
  return {
    t: nu.toISOString(),
    e,
    s: sessieId(p['session_id']),
    b: branchFromHead(findRepo(payloadCwd(p))?.head),
    a: text(p['agent_type']) ?? 'hoofdsessie',
  };
}

/**
 * A hit of a check in shadow (spec schaduwmodus, ADR 0106): `{t,e:"Schaduw",s,b,a,c,k}`, with `c` the name of the check
 * and `k` the key of the tool call from the same payload, never content. Null for an invalid check or a payload that is
 * itself called `Schaduw` or `Shadow` (EVENTS stays for hook payloads; english-conversion-expand/AC-25).
 * @param {unknown} payload
 * @param {unknown} controle
 * @param {Date} nu
 */
export function schaduwRegel(payload, controle, nu) {
  if (typeof controle !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(controle)) return null;
  const p = record(payload);
  const event = p['hook_event_name'];
  if (typeof event === 'string' && canonical('shadowEvent', event) !== undefined) return null;
  const tool = text(p['tool_name']);
  const k = tool === undefined ? '' : sleutel(tool, record(p['tool_input']), payloadCwd(payload));
  return { ...basisVelden(p, 'Schaduw', nu), c: controle, k };
}

/**
 * A refusal of the role gate (spec refusal-rule-id): `{t,e:"Refusal",s,b,a,k,r}`, with `k` the key of the tool call from
 * the same payload and `r` the rule id (rails/hooks/lib/refusal-rules.mjs); never the reason text or content.
 * @param {unknown} payload
 * @param {string} regelId
 * @param {Date} nu
 */
export function refusalRegel(payload, regelId, nu) {
  const p = record(payload);
  const tool = text(p['tool_name']);
  const k = tool === undefined ? '' : sleutel(tool, record(p['tool_input']), payloadCwd(payload));
  return { ...basisVelden(p, 'Refusal', nu), k, r: regelId };
}

/**
 * A reviewer stop checked against the Signals block (spec signal-answers/AC-7): `{t,e:"Signals",s,b,a,n,ans,o,p}` with
 * `n` the non-zero lines, `ans` those answered, `o` the labels with a circumvention answer and `p` 1 with a review package
 * and 0 without; numbers only, never labels, places or report text.
 * @param {unknown} payload
 * @param {{ n: number, ans: number, o: number, p: 0 | 1 }} counts
 * @param {Date} nu
 */
export function signalsLine(payload, { n, ans, o, p }, nu) {
  return { ...basisVelden(record(payload), 'Signals', nu), n, ans, o, p };
}

/**
 * One metrics line `{t,e,s,b,a,m,tool,id,k,tc}` (`m` only with a valid permission_mode; `tc` only for a PostToolUse of
 * Agent or Task with a valid count), or null for an event that is not measured.
 * @param {unknown} payload
 * @param {Date} nu
 */
export function regel(payload, nu) {
  const p = record(payload);
  const e = text(p['hook_event_name']);
  if (e === undefined || !EVENTS.has(e)) return null;
  const cwd = payloadCwd(payload);
  const basis = basisVelden(p, e, nu);
  const m = modus(p['permission_mode']);
  if (m !== undefined) Object.assign(basis, { m });
  if (!TOOL_EVENTS.has(e)) return basis;
  const tool = text(p['tool_name']);
  const k = tool === undefined ? '' : sleutel(tool, record(p['tool_input']), cwd);
  const uit = { ...basis, tool, id: text(p['tool_use_id']), k };
  const tc = e === 'PostToolUse' && (tool === 'Agent' || tool === 'Task') ? toolcalls(p['tool_response']) : undefined;
  return tc === undefined ? uit : { ...uit, tc };
}

/**
 * The directory with the metrics files: `METING_DIR` (or `METRICS_DIR`, english-conversion-expand/AC-44; both set: null),
 * otherwise `<git common dir>/agent-meting` from `cwd` (outside git tracking, the same directory for a worktree too).
 * Outside a repo null: then nothing is written or read.
 * @param {string} cwd
 * @param {Record<string, string | undefined>} env
 */
export function opslagmap(cwd, env) {
  const gelezen = envValue('metricsEnv', 'METING_DIR', env);
  if ('error' in gelezen) return null;
  const eigen = gelezen.value;
  if (eigen !== undefined && eigen !== '') return eigen;
  const repo = findRepo(cwd);
  return repo === null ? null : path.join(commonDir(repo.dir), 'agent-meting');
}

/**
 * The file for this payload: `<opslagmap>/<session_id>.jsonl`, or null without a storage directory.
 * @param {unknown} payload
 * @param {Record<string, string | undefined>} env
 */
export function bestand(payload, env) {
  const map = opslagmap(payloadCwd(payload), env);
  return map === null ? null : path.join(map, `${sessieId(record(payload)['session_id'])}.jsonl`);
}
