// Read-only check of the ruleset `main` and the repo settings on GitHub (spec
// docs/template/specs/old-app-route-removed.md, PR 2): `node scripts/kit/ruleset-controle.mjs`, the start of
// scripts/check-github.mjs from ST-01. Exit 0 equal, 1 a finding or refusal, 2 wrong usage.
// `controleerRuleset` checks against the payload of scripts/github-ruleset.sh (ADR 0093 point 2), `controleerInstellingen`
// against docs/app-naslag.md, "Ruleset and repo settings". Both return a list `{ code, details }` (empty = equal);
// `details` are names (field, rule type, check name or endpoint), never a value from a response. The texts per finding
// belong to the command line below.
// `gh` is injected, `(args) => { ok, stdout, stderr }`, and is only called as `api <endpoint>`; never an exception on
// a gh error or invalid JSON. Only `node:` modules (nieuwe-app-script/AC-19); an import runs nothing. Tested in
// test/scripts/ruleset-controle.test.ts and test/scripts/ruleset-check-cli.test.ts.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ ok: boolean, stdout: string, stderr: string }} GhOutput
 * @typedef {(args: string[]) => GhOutput} Gh
 * @typedef {{ code: string, details: string[] }} Finding
 * @typedef {Record<string, unknown>} Obj
 * @typedef {{ deviating: string[], missing: string[] }} CheckResult
 */

const GITHUB_ACTIONS = 15368;
const RULE_TYPES = ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'];
/** The parameters of the rule `pull_request` as scripts/github-ruleset.sh sets them; `allowed_merge_methods` separately. */
const PULL_REQUEST = /** @type {const} */ ([
  ['required_approving_review_count', 0],
  ['dismiss_stale_reviews_on_push', true],
  ['require_code_owner_review', false],
  ['require_last_push_approval', false],
  ['required_review_thread_resolution', false],
]);
const MERGE_SETTINGS = /** @type {const} */ ([
  ['allow_merge_commit', true],
  ['allow_squash_merge', true],
  ['allow_rebase_merge', false],
  ['allow_auto_merge', false],
  ['delete_branch_on_merge', true],
]);
const WORKFLOW_SETTINGS = /** @type {const} */ ([
  ['default_workflow_permissions', 'read'],
  ['can_approve_pull_request_reviews', false],
]);
const ACTIONS_SETTINGS = /** @type {const} */ ([
  ['enabled', true],
  ['allowed_actions', 'all'],
]);

// --- helpers ---------------------------------------------------------------------------------------------------------------

/** @param {unknown} value @returns {value is Obj} */
function isObj(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {Obj} o @param {string} name */
function has(o, name) {
  return Object.hasOwn(o, name);
}

/**
 * `gh api <endpoint>` as JSON; `undefined` on a gh error or no JSON.
 * @param {Gh} gh @param {string} endpoint @returns {{ json: unknown, out: GhOutput }}
 */
function fetch(gh, endpoint) {
  /** @type {GhOutput} */
  let out;
  try {
    out = gh(['api', endpoint]);
  } catch {
    return { json: undefined, out: { ok: false, stdout: '', stderr: '' } };
  }
  if (!out.ok) return { json: undefined, out };
  try {
    return { json: JSON.parse(out.stdout), out };
  } catch {
    return { json: undefined, out };
  }
}

/** @returns {CheckResult} */
function empty() {
  return { deviating: [], missing: [] };
}

/**
 * Compare fixed fields of an object; a missing field counts as unreadable, not as a deviation.
 * @param {Obj} o @param {ReadonlyArray<readonly [string, unknown]>} expected @param {string} [before] prefix of the name
 * @returns {CheckResult}
 */
function fields(o, expected, before = '') {
  const check = empty();
  for (const [name, value] of expected) {
    if (!has(o, name)) check.missing.push(`${before}${name}`);
    else if (o[name] !== value) check.deviating.push(`${before}${name}`);
  }
  return check;
}

/** @param {unknown} value @param {readonly string[]} expected exactly this text, as a set */
function sameSet(value, expected) {
  if (!Array.isArray(value) || value.length !== expected.length) return false;
  return expected.every((name) => value.includes(name));
}

/** @param {string} code @param {string[]} details @returns {Finding[]} */
function finding(code, details) {
  return details.length === 0 ? [] : [{ code, details }];
}

/**
 * Findings per code plus one `…_ONLEESBAAR` for all missing fields.
 * @param {ReadonlyArray<readonly [string, CheckResult]>} check @param {string} unreadable @returns {Finding[]}
 */
function collect(check, unreadable) {
  const out = check.flatMap(([code, check]) => finding(code, check.deviating));
  return [
    ...out,
    ...finding(
      unreadable,
      check.flatMap(([, check]) => check.missing),
    ),
  ];
}

// --- ruleset: the list and the detail ---------------------------------------------------------------------------------------

/**
 * The id of the repo ruleset `main` from the list, or a finding. Org rulesets do not count.
 * @param {Gh} gh @param {string} repo @returns {{ id: unknown } | { findings: Finding[] }}
 */
function searchRuleset(gh, repo) {
  const path = `repos/${repo}/rulesets`;
  const { json, out } = fetch(gh, path);
  if (!out.ok && `${out.stdout}\n${out.stderr}`.includes('Upgrade to GitHub Pro'))
    return { findings: [{ code: 'RULESETS_NIET_BESCHIKBAAR', details: [] }] };
  if (!Array.isArray(json) || !json.every(isObj))
    return { findings: [{ code: 'RULESET_ONLEESBAAR', details: [path] }] };
  const missing = ['name', 'source_type'].filter((name) => json.some((item) => !has(item, name)));
  if (missing.length > 0) return { findings: [{ code: 'RULESET_ONLEESBAAR', details: missing }] };
  const found = json.find((item) => item['name'] === 'main' && item['source_type'] === 'Repository');
  if (found === undefined) return { findings: [{ code: 'GEEN_RULESET', details: [] }] };
  if (!has(found, 'id')) return { findings: [{ code: 'RULESET_ONLEESBAAR', details: ['id'] }] };
  return { id: found['id'] };
}

/** @param {Obj} detail @returns {CheckResult} */
function checkActive(detail) {
  const check = fields(detail, [
    ['enforcement', 'active'],
    ['target', 'branch'],
  ]);
  const conditions = detail['conditions'];
  if (!isObj(conditions)) {
    check.missing.push('conditions');
    return check;
  }
  const refName = conditions['ref_name'];
  if (!isObj(refName) || !has(refName, 'include') || !has(refName, 'exclude'))
    check.missing.push('conditions.ref_name');
  else if (!sameSet(refName['include'], ['~DEFAULT_BRANCH']) || !sameSet(refName['exclude'], []))
    check.deviating.push('conditions.ref_name');
  return check;
}

/** @param {Obj} detail @returns {CheckResult} */
function checkBypass(detail) {
  const check = fields(detail, [['current_user_can_bypass', 'never']]);
  const actors = detail['bypass_actors'];
  if (!Array.isArray(actors)) check.missing.push('bypass_actors');
  else if (actors.length > 0) check.deviating.push('bypass_actors');
  return check;
}

/**
 * The rules per type; `undefined` when `rules` is missing or not a list of rules.
 * @param {Obj} detail @returns {Map<string, Obj> | undefined}
 */
function lines(detail) {
  const list = detail['rules'];
  if (!Array.isArray(list) || !list.every((r) => isObj(r) && typeof r['type'] === 'string')) return undefined;
  return new Map(list.map((r) => [String(r['type']), r]));
}

/**
 * The parameters of a rule; a missing `parameters` goes into `toets.ontbreekt`.
 * @param {Obj} line @param {string} type @param {CheckResult} check @returns {Obj | undefined}
 */
function parametersOf(line, type, check) {
  const parameters = line['parameters'];
  if (isObj(parameters)) return parameters;
  check.missing.push(`${type}.parameters`);
  return undefined;
}

/** @param {Map<string, Obj>} perType @returns {CheckResult} */
function checkLines(perType) {
  const check = empty();
  check.deviating.push(...RULE_TYPES.slice(0, 3).filter((type) => !perType.has(type)));
  check.deviating.push(...[...perType.keys()].filter((type) => !RULE_TYPES.includes(type)));
  const line = perType.get('pull_request');
  const parameters = line === undefined ? undefined : parametersOf(line, 'pull_request', check);
  if (parameters === undefined) return check;
  const pr = fields(parameters, PULL_REQUEST, 'pull_request.');
  check.deviating.push(...pr.deviating);
  check.missing.push(...pr.missing);
  if (!has(parameters, 'allowed_merge_methods')) check.missing.push('pull_request.allowed_merge_methods');
  else if (!sameSet(parameters['allowed_merge_methods'], ['merge', 'squash']))
    check.deviating.push('pull_request.allowed_merge_methods');
  return check;
}

/**
 * The check names that are missing, extra or have another `integration_id`. A check without `context` or without
 * `integration_id` is unreadable (`required_status_checks.<veld>`), no deviation.
 * @param {unknown[]} checks @param {readonly string[]} requiredChecks @returns {CheckResult}
 */
function verifyCheckNames(checks, requiredChecks) {
  const check = empty();
  if (!checks.every((check) => isObj(check) && typeof check['context'] === 'string')) {
    check.missing.push('required_status_checks.context');
    return check;
  }
  const list = checks.filter(isObj);
  const names = list.map((check) => String(check['context']));
  check.deviating.push(...requiredChecks.filter((name) => !names.includes(name)));
  check.deviating.push(...names.filter((name) => !requiredChecks.includes(name)));
  if (list.some((check) => !has(check, 'integration_id'))) check.missing.push('required_status_checks.integration_id');
  const source = list.filter(
    (check) =>
      has(check, 'integration_id') &&
      check['integration_id'] !== GITHUB_ACTIONS &&
      requiredChecks.includes(String(check['context'])),
  );
  check.deviating.push(...source.map((check) => String(check['context'])));
  return check;
}

/** @param {Map<string, Obj>} perType @param {readonly string[]} requiredChecks @returns {CheckResult} */
function verifyChecks(perType, requiredChecks) {
  const check = empty();
  const line = perType.get('required_status_checks');
  if (line === undefined) return { deviating: ['required_status_checks'], missing: [] };
  const parameters = parametersOf(line, 'required_status_checks', check);
  if (parameters === undefined) return check;
  const strict = fields(parameters, [['strict_required_status_checks_policy', false]], 'required_status_checks.');
  check.missing.push(...strict.missing);
  if (strict.deviating.length > 0) check.deviating.push('strict_required_status_checks_policy');
  const checks = parameters['required_status_checks'];
  if (!Array.isArray(checks)) check.missing.push('required_status_checks.required_status_checks');
  else {
    const names = verifyCheckNames(checks, requiredChecks);
    check.deviating.push(...names.deviating);
    check.missing.push(...names.missing);
  }
  return check;
}

/**
 * Findings from the detail of the ruleset (`repos/<repo>/rulesets/<id>`).
 * @param {Obj} detail @param {readonly string[]} requiredChecks @returns {Finding[]}
 */
function checkDetail(detail, requiredChecks) {
  const perType = lines(detail);
  /** @type {Array<[string, CheckResult]>} */
  const check = [
    ['RULESET_NIET_ACTIEF', checkActive(detail)],
    ['BYPASS', checkBypass(detail)],
  ];
  if (perType === undefined) check.push(['REGELS', { deviating: [], missing: ['rules'] }]);
  else check.push(['REGELS', checkLines(perType)], ['CHECKS', verifyChecks(perType, requiredChecks)]);
  return collect(check, 'RULESET_ONLEESBAAR');
}

/**
 * The ruleset `main` of the repo against the payload of scripts/github-ruleset.sh.
 * @param {Gh} gh @param {{ repo: string, requiredChecks: readonly string[] }} options @returns {Finding[]}
 */
export function checkRuleset(gh, { repo, requiredChecks }) {
  const searched = searchRuleset(gh, repo);
  if ('bevindingen' in searched) return searched.bevindingen;
  const path = `repos/${repo}/rulesets/${String(searched.id)}`;
  const { json } = fetch(gh, path);
  if (!isObj(json)) return [{ code: 'RULESET_ONLEESBAAR', details: [path] }];
  return checkDetail(json, requiredChecks);
}

// --- settings (docs/app-naslag.md) -------------------------------------------------------------------------------------

/** ACTIONS; a missing `sha_pinning_required` is SHA_PINNING_ONBEKEND, no deviation. @param {Obj} actions @returns {CheckResult} */
function checkActions(actions) {
  const check = fields(actions, ACTIONS_SETTINGS);
  if (has(actions, 'sha_pinning_required') && actions['sha_pinning_required'] !== true)
    check.deviating.push('sha_pinning_required');
  return check;
}

/**
 * The repo settings against docs/app-naslag.md: merge methods, workflow permissions and Actions.
 * @param {Gh} gh @param {{ repo: string }} options @returns {Finding[]}
 */
export function checkSettings(gh, { repo }) {
  const paths = [`repos/${repo}`, `repos/${repo}/actions/permissions/workflow`, `repos/${repo}/actions/permissions`];
  const [repoJson, workflow, actions] = paths.map((path) => fetch(gh, path).json);
  const unreadable = paths.filter((_path, i) => !isObj([repoJson, workflow, actions][i]));
  /** @type {Array<[string, CheckResult]>} */
  const check = [['INSTELLINGEN_ONLEESBAAR', { deviating: [], missing: unreadable }]];
  if (isObj(repoJson)) check.push(['MERGE_METHODEN', fields(repoJson, MERGE_SETTINGS)]);
  if (isObj(workflow)) check.push(['WORKFLOW_RECHTEN', fields(workflow, WORKFLOW_SETTINGS)]);
  const shaUnknown = isObj(actions) && !has(actions, 'sha_pinning_required');
  if (isObj(actions)) check.push(['ACTIONS', checkActions(actions)]);
  const out = collect(check, 'INSTELLINGEN_ONLEESBAAR');
  return shaUnknown ? [...out, { code: 'SHA_PINNING_ONBEKEND', details: [] }] : out;
}

// --- command line ------------------------------------------------------------------------------------------------------

const USAGE = 'Usage: node scripts/kit/ruleset-controle.mjs';
const ROOT = path.resolve(import.meta.dirname, '../..');
const PAGE = 'docs/app-naslag.md, "Ruleset and repo settings"';
const REPAIR_READING =
  'check that gh is installed, gh auth status and your admin access to the repo, then run again; if it persists, ask the owner';
const REPAIR_SETTING = `the owner sets it on GitHub (${PAGE})`;
const SHA_PINNING = /** @type {const} */ ([
  'sha_pinning_required unknown',
  'Settings → Actions → General → Require actions to be pinned to a full-length commit SHA',
]);

/** @param {string} repo */
function rulesetRepair(repo) {
  return `the owner runs scripts/github-ruleset.sh ${repo} again (${PAGE})`;
}

/**
 * Notice and repair per finding code.
 * @typedef {(repo: string, details: string) => readonly [string, string]} Text
 * @type {ReadonlyMap<string, Text>}
 */
const FINDING_TEXT = new Map(
  /** @type {Array<[string, Text]>} */ ([
    [
      'RULESETS_NIET_BESCHIKBAAR',
      (r) => [
        `GitHub gives no rulesets on ${r}: a private repo needs GitHub Pro or Team`,
        `the owner chooses Pro, an organisation with Team, or public; then they run scripts/github-ruleset.sh ${r} (${PAGE})`,
      ],
    ],
    ['GEEN_RULESET', (r) => [`no ruleset main on ${r}`, `the owner runs scripts/github-ruleset.sh ${r} (${PAGE})`]],
    ['RULESET_NIET_ACTIEF', (r, d) => [`ruleset main is not active on the default branch: ${d}`, rulesetRepair(r)]],
    ['BYPASS', (r, d) => [`ruleset main has a bypass: ${d}`, rulesetRepair(r)]],
    ['REGELS', (r, d) => [`rules of ruleset main differ: ${d}`, rulesetRepair(r)]],
    ['CHECKS', (r, d) => [`required checks on main differ from requiredChecks: ${d}`, rulesetRepair(r)]],
    ['RULESET_ONLEESBAAR', (_r, d) => [`ruleset main cannot be read: ${d}`, REPAIR_READING]],
    ['MERGE_METHODEN', (_r, d) => [`merge settings differ: ${d}`, REPAIR_SETTING]],
    ['WORKFLOW_RECHTEN', (_r, d) => [`workflow permissions differ: ${d}`, REPAIR_SETTING]],
    ['ACTIONS', (_r, d) => [`Actions settings differ: ${d}`, REPAIR_SETTING]],
    ['SHA_PINNING_ONBEKEND', () => SHA_PINNING],
    ['INSTELLINGEN_ONLEESBAAR', (_r, d) => [`repo settings cannot be read: ${d}`, REPAIR_READING]],
  ]),
);

/**
 * Per finding a `✗` line with its repair; without findings the green line of this half.
 * @param {Finding[]} findings @param {{ repo: string, id: string, ok: string }} step
 */
function reportFindings(findings, step) {
  if (findings.length === 0) console.log(`✓ ${step.id}: ${step.ok}`);
  for (const { code, details } of findings) {
    const text = FINDING_TEXT.get(code);
    const [message, repair] =
      text === undefined ? [`${code}: ${details.join(', ')}`, REPAIR_READING] : text(step.repo, details.join(', '));
    console.log(`✗ ${code}: ${message}\n  → ${repair}`);
  }
}

/** `requiredChecks` from `.claude/decisions.json` (ADR 0068 point 1), or undefined. @param {string} root */
function readRequiredChecks(root) {
  /** @type {unknown} */
  let content;
  try {
    content = JSON.parse(readFileSync(path.join(root, '.claude/decisions.json'), 'utf8'));
  } catch {
    return undefined;
  }
  const list = isObj(content) ? content['requiredChecks'] : undefined;
  if (!Array.isArray(list) || list.length === 0 || !list.every((name) => typeof name === 'string' && name !== ''))
    return undefined;
  return list.map(String);
}

/**
 * The host is anchored, so `notgithub.com/a/b` is no repo; the name has the form of scripts/github-ruleset.sh, because it
 * goes into endpoints and into a command for the owner.
 * @param {string} url
 */
function githubRepo(url) {
  const repo = /^(?:\w+:\/\/)?(?:[^/@]+@)?github\.com[:/]([a-z0-9][a-z0-9-]*\/[\w.-]+?)(?:\.git)?\/?$/i.exec(
    url.trim(),
  )?.[1];
  return repo === undefined || /\/\.\.?$/.test(repo) ? undefined : repo.toLowerCase();
}

/**
 * A program in the repo, without a shell and without an exception. `gh` speaks to github.com whatever the session says.
 * @param {string} command @param {string[]} args @returns {GhOutput}
 */
function run(command, args) {
  try {
    const stdout = execFileSync(command, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GH_HOST: 'github.com' },
    });
    return { ok: true, stdout, stderr: '' };
  } catch (error) {
    const out = (/** @type {string} */ name) => (isObj(error) && typeof error[name] === 'string' ? error[name] : '');
    return { ok: false, stdout: out('stdout'), stderr: out('stderr') };
  }
}

/** @param {string} reason */
function refuse(reason) {
  console.error(`✗ ruleset-controle: ${reason}`);
  return 1;
}

/**
 * Ruleset and settings of the repo of `origin`; both refusals come before any gh call, both halves always run.
 * @param {string[]} args @returns {number} the exit code
 */
function execute(args) {
  if (args.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const repo = githubRepo(run('git', ['config', '--get', 'remote.origin.url']).stdout);
  if (repo === undefined) return refuse('origin is no GitHub repository');
  const requiredChecks = readRequiredChecks(ROOT);
  if (requiredChecks === undefined) return refuse('.claude/decisions.json: requiredChecks is missing or empty');
  /** @type {Gh} */
  const gh = (ghArgs) => run('gh', ghArgs);
  const ruleset = checkRuleset(gh, { repo, requiredChecks });
  reportFindings(ruleset, { repo, id: 'ruleset', ok: `ruleset main of ${repo} equal to scripts/github-ruleset.sh` });
  const settings = checkSettings(gh, { repo });
  reportFindings(settings, { repo, id: 'settings', ok: `repo settings of ${repo} equal to docs/app-naslag.md` });
  return ruleset.length + settings.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = execute(process.argv.slice(2));
