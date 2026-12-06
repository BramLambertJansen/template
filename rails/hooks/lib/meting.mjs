// Meten per sessie en branch (ADR 0046 punt 36): de pure delen van de meethook (rails/hooks/meting.mjs) en de opslag
// die het overzicht (scripts/kit/meting.mjs) leest. Alleen tellingen en sleutels: nooit prompt- of antwoordtekst,
// commando-argumenten buiten het prefix, bestandsinhoud of geheimen. Getest in test/hooks/meting.test.ts.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { canonical, envValue } from './bilingual.mjs';
import { payloadCwd } from './root.mjs';

const TOOL_EVENTS = new Set(['PreToolUse', 'PermissionRequest', 'PermissionDenied', 'PostToolUse', 'PostToolUseFailure']);
const EVENTS = new Set([...TOOL_EVENTS, 'UserPromptSubmit', 'Stop', 'SessionEnd']);
// Alleen bij deze programma's is het tweede woord een subcommando; bij andere kan het een geheim of een naam zijn.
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

/** Controleer Git-refnamen zonder een Git-proces. Vaste spaties zijn geldig. @param {string} head */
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

/** De Git-map zelf of het doel van een worktree-verwijzing. Lees direct (codeql-bewaking/AC-4). @param {string} root */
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

/** Een leeg sandbox-mountpoint met de naam `.git` is geen checkout. @param {string} root */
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

/** De dichtstbijzijnde checkout vanaf `cwd`; null buiten een repo. @param {string} cwd */
export function repoRoot(cwd) {
  return findRepo(cwd)?.root ?? null;
}

/** De gedeelde git-dir: `<gitdir>/commondir` als die bestaat (een worktree), anders de git-dir zelf. @param {string} dir */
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

/** Branch uit `HEAD` in de git-dir, zonder git-proces. @param {string | null} root */
export function branch(root) {
  return branchFromHead(root === null ? undefined : readRepo(root)?.head);
}

/** Bash: hoogstens twee veilige woorden (het tweede alleen na een programma uit SUBCOMMANDO); `X=..` kan een geheim zijn. @param {string} command */
export function bashSleutel(command) {
  const [eerste = '', tweede = '', ...rest] = command.trim().split(/\s+/);
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(eerste)) return 'env-toewijzing';
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(eerste)) return '';
  // Een proefpush is geen CI-ronde: vast label; de argumenten worden alleen gelezen, nooit opgeslagen.
  if (eerste === 'git' && tweede === 'push' && rest.some((w) => w === '--dry-run' || w === '-n')) return 'git push --dry-run';
  return SUBCOMMANDO.has(eerste) && /^[a-z][a-z0-9:_-]*$/.test(tweede) ? `${eerste} ${tweede}` : eerste;
}

/** Subagent: alleen het type (vaste kleine letters), nooit prompt of beschrijving. @param {unknown} type */
function agentSleutel(type) {
  return typeof type === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(type) ? `agent ${type}` : 'agent';
}

/** Pad relatief aan de repo-root (zonder repo: aan cwd); daarbuiten `buiten-repo`. @param {unknown} pad @param {string} cwd */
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
 * Toolcalls van een afgeronde subagent-run: alleen het gehele getal `totalToolUseCount` uit de `tool_response`, nooit
 * tokens of tekst (spec agents-leveren, OV-2); ontbreekt hij (een start op de achtergrond), dan undefined.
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

/** De permission_mode als vaste modusnaam (alleen letters); anders undefined en wordt `m` weggelaten. @param {unknown} value */
function modus(value) {
  return typeof value === 'string' && /^[a-zA-Z]+$/.test(value) ? value : undefined;
}

/** De velden `{t,e,s,b,a}` die elke meetregel heeft. @param {Record<string, unknown>} p @param {string} e @param {Date} nu */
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
 * Een treffer van een controle in schaduw (spec schaduwmodus, ADR 0106): `{t,e:"Schaduw",s,b,a,c,k}`, met `c` de naam van
 * de controle en `k` de sleutel van de toolcall uit dezelfde payload, nooit inhoud. Null bij een ongeldige controle of een
 * payload die zelf `Schaduw` of `Shadow` heet (EVENTS blijft voor hookpayloads; english-conversion-expand/AC-25).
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
 * Eén meetregel `{t,e,s,b,a,m,tool,id,k,tc}` (`m` alleen bij een geldige permission_mode; `tc` alleen bij een
 * PostToolUse van Agent of Task met een geldige telling), of null voor een event dat niet gemeten wordt.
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
 * De map met de meetbestanden: `METING_DIR` (of `METRICS_DIR`, english-conversion-expand/AC-44; beide gezet: null), anders `<git common dir>/agent-meting` vanaf `cwd` (buiten git-tracking, ook
 * voor een worktree dezelfde map). Buiten een repo null: dan wordt niets geschreven of gelezen.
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
 * Het bestand voor deze payload: `<opslagmap>/<session_id>.jsonl`, of null zonder opslagmap.
 * @param {unknown} payload
 * @param {Record<string, string | undefined>} env
 */
export function bestand(payload, env) {
  const map = opslagmap(payloadCwd(payload), env);
  return map === null ? null : path.join(map, `${sessieId(record(payload)['session_id'])}.jsonl`);
}
