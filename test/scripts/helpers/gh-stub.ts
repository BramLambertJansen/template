// Shared helper for the `gh` stubs of the ruleset tests (spec nieuwe-app-script, build step 2, Test plan): one place
// for
//  1. running `scripts/github-ruleset.sh` with a `gh` stub that keeps the payload (moved from github-ruleset.test.ts),
//  2. the payload that script really writes, as the expectation for `ruleset-controle.mjs`,
//  3. a `gh` stub per endpoint (answer and exit code), as a command on PATH and as an injected function,
//  4. the answers of a healthy repo (ruleset equal to the payload, settings equal to "Ruleset and repo settings" of
//     docs/app-naslag.md).
// Nothing goes to GitHub.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '../../..');
const SCRIPT = path.join(ROOT, 'scripts/github-ruleset.sh');
const dirs: string[] = [];

/** Remove all temporary directories of this helper; call in afterEach. */
export function ruimGhStubOp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

// --- 1. scripts/github-ruleset.sh with a gh stub --------------------------------------------------------------------

export type Uitvoer = { status: number | null; stdout: string; stderr: string; aanroepen: string[]; payload: unknown };

// CHANGED (templateregime, ADR 0089 point 3): after the ruleset the script requests `codeowners/errors`; the stub
// answers it with an empty list, so that the existing cases keep passing.
// gh stub. GH_MODE: empty (no ruleset `main`), bestaat (ruleset 42 exists), upgrade (private repo without Pro/Team).
const GH = `
echo "gh $*" >> "$STUB_DIR/log"
if [[ "$GH_MODE" == upgrade ]]; then
  echo 'gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)' >&2
  exit 1
fi
if [[ " $* " == *"/codeowners/errors"* ]]; then echo '{"errors":[]}'; exit 0; fi
if [[ " $* " == *" --input - "* ]]; then cat > "$STUB_DIR/payload.json"; echo '{"id":42}'; exit 0; fi
if [[ "$GH_MODE" == bestaat ]]; then echo 42; fi
`;

export function draaiRulesetScript(args: string[], mode = ''): Uitvoer {
  const dir = mkdtempSync(path.join(tmpdir(), 'github-ruleset-'));
  dirs.push(dir);
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\n${GH}`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'log'), '');
  const result = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { HOME: dir, PATH: `${dir}:/usr/bin:/bin`, STUB_DIR: dir, GH_MODE: mode },
  });
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(path.join(dir, 'payload.json'), 'utf8'));
  } catch {
    payload = null;
  }
  const aanroepen = readFileSync(path.join(dir, 'log'), 'utf8').split('\n').filter(Boolean);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, aanroepen, payload };
}

// ADR 0068 point 1: `requiredChecks` in .claude/decisions.json is the only list; ruleset and workflows follow it.
export function requiredChecks(): string[] {
  const register: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/decisions.json'), 'utf8'));
  const lijst =
    typeof register === 'object' && register !== null && 'requiredChecks' in register ? register.requiredChecks : [];
  return Array.isArray(lijst) ? lijst.map(String) : [];
}

// --- 2. the payload the script really writes ------------------------------------------------------------------------

export type Json = Record<string, unknown>;

export function isJson(waarde: unknown): waarde is Json {
  return typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);
}

/** An object from an answer; the test fails (with a clear error) if it is not there. */
export function obj(waarde: unknown): Json {
  if (!isJson(waarde)) throw new Error('expected an object in the answer');
  return waarde;
}

/** A list from an answer; the test fails (with a clear error) if it is not there. */
export function lijst(waarde: unknown): unknown[] {
  if (!Array.isArray(waarde)) throw new Error('expected a list in the answer');
  return waarde;
}

let gelezen: Json | undefined;

/** The payload of `scripts/github-ruleset.sh` (without `--zonder-codeql`), copied fresh; no second list in tests. */
export function rulesetPayload(): Json {
  gelezen ??= obj(draaiRulesetScript(['eigenaar/app']).payload);
  return structuredClone(gelezen);
}

// --- 4. answers of a healthy repo -----------------------------------------------------------------------------------

export interface Antwoorden {
  /** `repos/<repo>/rulesets`: the list with items. */
  lijst: Json[];
  /** `repos/<repo>/rulesets/<id>`: the payload plus `id`, `source_type` and `current_user_can_bypass` `never`. */
  detail: Json;
  /** `repos/<repo>`. */
  repo: Json;
  /** `repos/<repo>/actions/permissions/workflow`. */
  workflow: Json;
  /** `repos/<repo>/actions/permissions`. */
  actions: Json;
}

export const RULESET_ID = 42;

/** Ruleset equal to the payload of the script (completed, as AC-19) and settings equal to docs/app-naslag.md. */
export function goedeAntwoorden(): Antwoorden {
  return {
    lijst: [{ id: RULESET_ID, name: 'main', source_type: 'Repository', enforcement: 'active' }],
    detail: {
      ...rulesetPayload(),
      id: RULESET_ID,
      source_type: 'Repository',
      current_user_can_bypass: 'never',
    },
    repo: {
      allow_merge_commit: true,
      allow_squash_merge: true,
      allow_rebase_merge: false,
      allow_auto_merge: false,
      delete_branch_on_merge: true,
    },
    workflow: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
    actions: { enabled: true, allowed_actions: 'all', sha_pinning_required: true },
  };
}

/** The rule of a type from the payload of a ruleset answer. */
export function regel(a: Antwoorden, type: string): Json {
  const gevonden = lijst(a.detail['rules'])
    .map(obj)
    .find((kandidaat) => kandidaat['type'] === type);
  if (gevonden === undefined) throw new Error(`rule ${type} is missing from the payload`);
  return gevonden;
}

export function parameters(a: Antwoorden, type: string): Json {
  return obj(regel(a, type)['parameters']);
}

export function checkLijst(a: Antwoorden): Json[] {
  return lijst(parameters(a, 'required_status_checks')['required_status_checks']).map(obj);
}

// --- 3. a gh stub per endpoint --------------------------------------------------------------------------------------

/** What `gh api <endpoint>` returns: stdout, stderr and exit code. An endpoint without an answer gives 404 (exit 1). */
export interface Antwoord {
  stdout: string;
  stderr: string;
  exit: number;
}
export type Endpoints = Record<string, Antwoord>;

export const json = (waarde: unknown): Antwoord => ({ stdout: JSON.stringify(waarde), stderr: '', exit: 0 });
export const tekst = (stdout: string): Antwoord => ({ stdout, stderr: '', exit: 0 });
export const faal = (stderr: string, exit = 1): Antwoord => ({ stdout: '', stderr, exit });
export const UPGRADE = 'gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)';

/** The endpoints of a repo from the answers. An extra answer (for example the shape of `main`) goes in `extra`. */
export function endpointsVoor(repo: string, a: Antwoorden, extra: Endpoints = {}): Endpoints {
  const id = String(RULESET_ID);
  return {
    [`repos/${repo}`]: json(a.repo),
    [`repos/${repo}/actions/permissions/workflow`]: json(a.workflow),
    [`repos/${repo}/actions/permissions`]: json(a.actions),
    [`repos/${repo}/rulesets`]: json(a.lijst),
    [`repos/${repo}/rulesets/${id}`]: json(a.detail),
    ...extra,
  };
}

export const EERSTE_OUDER = 'sha-first-parent';

/**
 * The shape of `main` on GitHub (spec werking 7): `repos/<repo>/commits/main` with `ouders` parents, the first with sha
 * `EERSTE_OUDER`, and `repos/<repo>/commits/<EERSTE_OUDER>` with `ouders1` parents. Correct is 1 and 2. There is no
 * `main~1` endpoint: a call with it gives 404. Without `--jq` the stub returns the full object
 * `{ sha, parents: [{ sha }, …] }`.
 */
export function mainVorm(repo: string, ouders: number, ouders1: number): Endpoints {
  const commit = (sha: string, n: number, eerste: string): Antwoord =>
    json({
      sha,
      parents: Array.from({ length: n }, (_x, i) => ({ sha: i === 0 ? eerste : `${eerste}-${String(i)}` })),
    });
  return {
    [`repos/${repo}/commits/main`]: commit('sha-main', ouders, EERSTE_OUDER),
    [`repos/${repo}/commits/${EERSTE_OUDER}`]: commit(EERSTE_OUDER, ouders1, 'sha-grandparent'),
  };
}

export type GhUitvoer = { ok: boolean; stdout: string; stderr: string };
export type GhFunctie = (args: string[]) => GhUitvoer;

/** An injected `gh` (the shape of `voer()`): answers per endpoint and logs every call in `log`. */
export function ghFunctie(endpoints: Endpoints, log: string[][] = []): GhFunctie {
  return (args) => {
    log.push(args);
    const eindpunt = args[0] === 'api' ? (args[1] ?? '') : '';
    const antwoord = endpoints[eindpunt.replace(/^\/+/, '')];
    if (antwoord === undefined) return { ok: false, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
    return { ok: antwoord.exit === 0, stdout: antwoord.stdout, stderr: antwoord.stderr };
  };
}

// The stub on PATH. Logs every call as a JSON line with the arguments in $STUB_DIR/gh.log (same shape as the stub of
// nieuwe-app-kit.ts, so `ghLog` and `schrijvendeGhAanroepen` of that kit work on it). `gh api <endpoint>` reads
// $STUB_DIR/endpoints.json (key: the endpoint, without leading slash or query); without `--jq` the output is the full
// answer. `--jq`/`-q` knows only a dot path (`.parents`, `.sha`) and `| length` (`.parents | length`); nothing more.
// A writing call (`-X PUT|POST|PATCH|DELETE` or `--input`) and `gh repo edit` give `{}` and exit code 0, unless the
// table has an answer under the key `<METHODE> <endpoint>` (for example `PUT repos/a/b/actions/permissions`) or
// `repo edit <repo>`: then that answer applies (on exit ≠ 0 stdout, stderr, exit code). A failed call is still in the
// log.
const NODE_STUB = `
const fs = require('node:fs');
const dir = process.env.STUB_DIR;
const args = process.argv.slice(2);
fs.appendFileSync(dir + '/gh.log', JSON.stringify(args) + '\\n');
fs.appendFileSync(dir + '/gh-host.log', (process.env.GH_HOST ?? '') + '\\n');
const MET_WAARDE = new Set(['--jq', '-q', '-X', '--method', '-H', '--header', '-f', '-F', '--field', '--raw-field', '--input', '--hostname', '--cache', '-t', '--template', '--json', '--description', '-d']);
function opties(lijst) {
  const vlaggen = {};
  const los = [];
  for (let i = 0; i < lijst.length; i++) {
    const kaal = lijst[i].split('=')[0];
    if (MET_WAARDE.has(lijst[i])) vlaggen[lijst[i]] = lijst[++i];
    else if (lijst[i].startsWith('-')) vlaggen[kaal] = lijst[i];
    else los.push(lijst[i]);
  }
  return { vlaggen, los };
}
function jq(waarde, uitdrukking) {
  let w = waarde;
  for (const deel of uitdrukking.split('|').map((d) => d.trim())) {
    if (deel === 'length') w = Array.isArray(w) ? w.length : Object.keys(w ?? {}).length;
    else for (const sleutel of deel.replace(/^\\./, '').split('.').filter(Boolean)) w = w == null ? null : w[sleutel];
  }
  if (w === null || w === undefined) return 'null';
  return typeof w === 'string' ? w : JSON.stringify(w);
}
const [commando, ...rest] = args;
const tabel = JSON.parse(fs.readFileSync(dir + '/endpoints.json', 'utf8'));
function faalt(antwoord) {
  if (antwoord.exit === 0) return;
  // Zoals de echte gh bij een HTTP-fout: de body naar stdout, de melding naar stderr, dan exitcode.
  if (antwoord.stdout) process.stdout.write(antwoord.stdout + '\\n');
  if (antwoord.stderr) process.stderr.write(antwoord.stderr + '\\n');
  process.exit(antwoord.exit);
}
if (commando === 'repo' && rest[0] === 'edit') {
  const gezet = tabel['repo edit ' + (rest[1] ?? '')];
  if (gezet !== undefined) faalt(gezet);
  process.exit(0);
}
if (commando === 'api') {
  const { vlaggen, los } = opties(rest);
  const methode = String(vlaggen['-X'] ?? vlaggen['--method'] ?? 'GET').toUpperCase();
  const eindpunt = (los[0] ?? '').replace(/^\\/+/, '').split('?')[0];
  if (['PUT', 'POST', 'PATCH', 'DELETE'].includes(methode) || vlaggen['--input'] !== undefined) {
    const gezet = tabel[methode + ' ' + eindpunt];
    if (gezet !== undefined) faalt(gezet);
    process.stdout.write('{}\\n');
    process.exit(0);
  }
  const antwoord = tabel[eindpunt];
  if (antwoord === undefined) {
    process.stderr.write('gh: Not Found (HTTP 404)\\n');
    process.exit(1);
  }
  faalt(antwoord);
  if (antwoord.stderr) process.stderr.write(antwoord.stderr + '\\n');
  const uitdrukking = vlaggen['--jq'] ?? vlaggen['-q'];
  process.stdout.write((uitdrukking === undefined ? antwoord.stdout : jq(JSON.parse(antwoord.stdout), uitdrukking)) + '\\n');
  process.exit(0);
}
process.exit(0);
`;

/** Puts the stub as `gh` in `bin` and the endpoints in `stub` (the STUB_DIR directory of the env); empties the log. */
export function zetGhStub(plaats: { bin: string; stub: string }, endpoints: Endpoints): void {
  mkdirSync(plaats.bin, { recursive: true });
  mkdirSync(plaats.stub, { recursive: true });
  writeFileSync(path.join(plaats.bin, 'gh'), `#!${process.execPath}\n${NODE_STUB}\n`);
  chmodSync(path.join(plaats.bin, 'gh'), 0o755);
  writeFileSync(path.join(plaats.stub, 'endpoints.json'), JSON.stringify(endpoints));
  writeFileSync(path.join(plaats.stub, 'gh.log'), '');
}
