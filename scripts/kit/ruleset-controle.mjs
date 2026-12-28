// Read-only check of the ruleset `main` and the repo settings on GitHub (spec
// docs/template/specs/old-app-route-removed.md, PR 2): `node scripts/kit/ruleset-controle.mjs`, the start of
// scripts/check-github.mjs from roadmap ST-01. Exit 0 equal, 1 a finding or refusal, 2 wrong usage.
// `controleerRuleset` checks against the payload of scripts/github-ruleset.sh (ADR 0093 point 2), `controleerInstellingen`
// against docs/app-naslag.md, "Ruleset and repo settings". Both return a list `{ code, details }` (empty = equal);
// `details` are names (field, rule type, check name or endpoint), never a value from a response. The texts per finding
// belong to the command line below.
// `gh` is injected with the shape of `voer()` in scripts/kit/nieuwe-app.mjs, `(args) => { ok, stdout, stderr }`, and is
// only called as `api <endpoint>`; never an exception on a gh error or invalid JSON. Only `node:` modules, so that
// scripts/kit/nieuwe-app.mjs can load it on its own; an import runs nothing. Tested in
// test/scripts/ruleset-controle.test.ts and test/scripts/ruleset-check-cli.test.ts.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ ok: boolean, stdout: string, stderr: string }} GhUitvoer
 * @typedef {(args: string[]) => GhUitvoer} Gh
 * @typedef {{ code: string, details: string[] }} Bevinding
 * @typedef {Record<string, unknown>} Obj
 * @typedef {{ afwijkend: string[], ontbreekt: string[] }} Toets
 */

const GITHUB_ACTIONS = 15368;
const REGELTYPES = ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'];
/** The parameters of the rule `pull_request` as scripts/github-ruleset.sh sets them; `allowed_merge_methods` separately. */
const PULL_REQUEST = /** @type {const} */ ([
  ['required_approving_review_count', 0],
  ['dismiss_stale_reviews_on_push', true],
  ['require_code_owner_review', false],
  ['require_last_push_approval', false],
  ['required_review_thread_resolution', false],
]);
const MERGE_INSTELLINGEN = /** @type {const} */ ([
  ['allow_merge_commit', true],
  ['allow_squash_merge', true],
  ['allow_rebase_merge', false],
  ['allow_auto_merge', false],
  ['delete_branch_on_merge', true],
]);
const WORKFLOW_INSTELLINGEN = /** @type {const} */ ([
  ['default_workflow_permissions', 'read'],
  ['can_approve_pull_request_reviews', false],
]);
const ACTIONS_INSTELLINGEN = /** @type {const} */ ([
  ['enabled', true],
  ['allowed_actions', 'all'],
]);

// --- helpers ---------------------------------------------------------------------------------------------------------------

/** @param {unknown} waarde @returns {waarde is Obj} */
function isObj(waarde) {
  return typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);
}

/** @param {Obj} o @param {string} naam */
function heeft(o, naam) {
  return Object.hasOwn(o, naam);
}

/**
 * `gh api <endpoint>` as JSON; `undefined` on a gh error or no JSON.
 * @param {Gh} gh @param {string} endpoint @returns {{ json: unknown, uit: GhUitvoer }}
 */
function haal(gh, endpoint) {
  /** @type {GhUitvoer} */
  let uit;
  try {
    uit = gh(['api', endpoint]);
  } catch {
    return { json: undefined, uit: { ok: false, stdout: '', stderr: '' } };
  }
  if (!uit.ok) return { json: undefined, uit };
  try {
    return { json: JSON.parse(uit.stdout), uit };
  } catch {
    return { json: undefined, uit };
  }
}

/** @returns {Toets} */
function leeg() {
  return { afwijkend: [], ontbreekt: [] };
}

/**
 * Compare fixed fields of an object; a missing field counts as unreadable, not as a deviation.
 * @param {Obj} o @param {ReadonlyArray<readonly [string, unknown]>} verwacht @param {string} [voor] prefix of the name
 * @returns {Toets}
 */
function velden(o, verwacht, voor = '') {
  const toets = leeg();
  for (const [naam, waarde] of verwacht) {
    if (!heeft(o, naam)) toets.ontbreekt.push(`${voor}${naam}`);
    else if (o[naam] !== waarde) toets.afwijkend.push(`${voor}${naam}`);
  }
  return toets;
}

/** @param {unknown} waarde @param {readonly string[]} verwacht exactly this text, as a set */
function zelfdeVerzameling(waarde, verwacht) {
  if (!Array.isArray(waarde) || waarde.length !== verwacht.length) return false;
  return verwacht.every((naam) => waarde.includes(naam));
}

/** @param {string} code @param {string[]} details @returns {Bevinding[]} */
function bevinding(code, details) {
  return details.length === 0 ? [] : [{ code, details }];
}

/**
 * Findings per code plus one `…_ONLEESBAAR` for all missing fields.
 * @param {ReadonlyArray<readonly [string, Toets]>} toetsen @param {string} onleesbaar @returns {Bevinding[]}
 */
function verzamel(toetsen, onleesbaar) {
  const uit = toetsen.flatMap(([code, toets]) => bevinding(code, toets.afwijkend));
  return [
    ...uit,
    ...bevinding(
      onleesbaar,
      toetsen.flatMap(([, toets]) => toets.ontbreekt),
    ),
  ];
}

// --- ruleset: the list and the detail ---------------------------------------------------------------------------------------

/**
 * The id of the repo ruleset `main` from the list, or a finding. Org rulesets do not count.
 * @param {Gh} gh @param {string} repo @returns {{ id: unknown } | { bevindingen: Bevinding[] }}
 */
function zoekRuleset(gh, repo) {
  const pad = `repos/${repo}/rulesets`;
  const { json, uit } = haal(gh, pad);
  if (!uit.ok && `${uit.stdout}\n${uit.stderr}`.includes('Upgrade to GitHub Pro'))
    return { bevindingen: [{ code: 'RULESETS_NIET_BESCHIKBAAR', details: [] }] };
  if (!Array.isArray(json) || !json.every(isObj))
    return { bevindingen: [{ code: 'RULESET_ONLEESBAAR', details: [pad] }] };
  const ontbreekt = ['name', 'source_type'].filter((naam) => json.some((item) => !heeft(item, naam)));
  if (ontbreekt.length > 0) return { bevindingen: [{ code: 'RULESET_ONLEESBAAR', details: ontbreekt }] };
  const gevonden = json.find((item) => item['name'] === 'main' && item['source_type'] === 'Repository');
  if (gevonden === undefined) return { bevindingen: [{ code: 'GEEN_RULESET', details: [] }] };
  if (!heeft(gevonden, 'id')) return { bevindingen: [{ code: 'RULESET_ONLEESBAAR', details: ['id'] }] };
  return { id: gevonden['id'] };
}

/** @param {Obj} detail @returns {Toets} */
function toetsActief(detail) {
  const toets = velden(detail, [
    ['enforcement', 'active'],
    ['target', 'branch'],
  ]);
  const conditions = detail['conditions'];
  if (!isObj(conditions)) {
    toets.ontbreekt.push('conditions');
    return toets;
  }
  const refName = conditions['ref_name'];
  if (!isObj(refName) || !heeft(refName, 'include') || !heeft(refName, 'exclude'))
    toets.ontbreekt.push('conditions.ref_name');
  else if (!zelfdeVerzameling(refName['include'], ['~DEFAULT_BRANCH']) || !zelfdeVerzameling(refName['exclude'], []))
    toets.afwijkend.push('conditions.ref_name');
  return toets;
}

/** @param {Obj} detail @returns {Toets} */
function toetsBypass(detail) {
  const toets = velden(detail, [['current_user_can_bypass', 'never']]);
  const actors = detail['bypass_actors'];
  if (!Array.isArray(actors)) toets.ontbreekt.push('bypass_actors');
  else if (actors.length > 0) toets.afwijkend.push('bypass_actors');
  return toets;
}

/**
 * The rules per type; `undefined` when `rules` is missing or not a list of rules.
 * @param {Obj} detail @returns {Map<string, Obj> | undefined}
 */
function regels(detail) {
  const lijst = detail['rules'];
  if (!Array.isArray(lijst) || !lijst.every((r) => isObj(r) && typeof r['type'] === 'string')) return undefined;
  return new Map(lijst.map((r) => [String(r['type']), r]));
}

/**
 * The parameters of a rule; a missing `parameters` goes into `toets.ontbreekt`.
 * @param {Obj} regel @param {string} type @param {Toets} toets @returns {Obj | undefined}
 */
function parametersVan(regel, type, toets) {
  const parameters = regel['parameters'];
  if (isObj(parameters)) return parameters;
  toets.ontbreekt.push(`${type}.parameters`);
  return undefined;
}

/** @param {Map<string, Obj>} perType @returns {Toets} */
function toetsRegels(perType) {
  const toets = leeg();
  toets.afwijkend.push(...REGELTYPES.slice(0, 3).filter((type) => !perType.has(type)));
  toets.afwijkend.push(...[...perType.keys()].filter((type) => !REGELTYPES.includes(type)));
  const regel = perType.get('pull_request');
  const parameters = regel === undefined ? undefined : parametersVan(regel, 'pull_request', toets);
  if (parameters === undefined) return toets;
  const pr = velden(parameters, PULL_REQUEST, 'pull_request.');
  toets.afwijkend.push(...pr.afwijkend);
  toets.ontbreekt.push(...pr.ontbreekt);
  if (!heeft(parameters, 'allowed_merge_methods')) toets.ontbreekt.push('pull_request.allowed_merge_methods');
  else if (!zelfdeVerzameling(parameters['allowed_merge_methods'], ['merge', 'squash']))
    toets.afwijkend.push('pull_request.allowed_merge_methods');
  return toets;
}

/**
 * The check names that are missing, extra or have another `integration_id`. A check without `context` or without
 * `integration_id` is unreadable (`required_status_checks.<veld>`), no deviation.
 * @param {unknown[]} checks @param {readonly string[]} requiredChecks @returns {Toets}
 */
function toetsCheckNamen(checks, requiredChecks) {
  const toets = leeg();
  if (!checks.every((check) => isObj(check) && typeof check['context'] === 'string')) {
    toets.ontbreekt.push('required_status_checks.context');
    return toets;
  }
  const lijst = checks.filter(isObj);
  const namen = lijst.map((check) => String(check['context']));
  toets.afwijkend.push(...requiredChecks.filter((naam) => !namen.includes(naam)));
  toets.afwijkend.push(...namen.filter((naam) => !requiredChecks.includes(naam)));
  if (lijst.some((check) => !heeft(check, 'integration_id')))
    toets.ontbreekt.push('required_status_checks.integration_id');
  const bron = lijst.filter(
    (check) =>
      heeft(check, 'integration_id') &&
      check['integration_id'] !== GITHUB_ACTIONS &&
      requiredChecks.includes(String(check['context'])),
  );
  toets.afwijkend.push(...bron.map((check) => String(check['context'])));
  return toets;
}

/** @param {Map<string, Obj>} perType @param {readonly string[]} requiredChecks @returns {Toets} */
function toetsChecks(perType, requiredChecks) {
  const toets = leeg();
  const regel = perType.get('required_status_checks');
  if (regel === undefined) return { afwijkend: ['required_status_checks'], ontbreekt: [] };
  const parameters = parametersVan(regel, 'required_status_checks', toets);
  if (parameters === undefined) return toets;
  const strikt = velden(parameters, [['strict_required_status_checks_policy', false]], 'required_status_checks.');
  toets.ontbreekt.push(...strikt.ontbreekt);
  if (strikt.afwijkend.length > 0) toets.afwijkend.push('strict_required_status_checks_policy');
  const checks = parameters['required_status_checks'];
  if (!Array.isArray(checks)) toets.ontbreekt.push('required_status_checks.required_status_checks');
  else {
    const namen = toetsCheckNamen(checks, requiredChecks);
    toets.afwijkend.push(...namen.afwijkend);
    toets.ontbreekt.push(...namen.ontbreekt);
  }
  return toets;
}

/**
 * Findings from the detail of the ruleset (`repos/<repo>/rulesets/<id>`).
 * @param {Obj} detail @param {readonly string[]} requiredChecks @returns {Bevinding[]}
 */
function toetsDetail(detail, requiredChecks) {
  const perType = regels(detail);
  /** @type {Array<[string, Toets]>} */
  const toetsen = [
    ['RULESET_NIET_ACTIEF', toetsActief(detail)],
    ['BYPASS', toetsBypass(detail)],
  ];
  if (perType === undefined) toetsen.push(['REGELS', { afwijkend: [], ontbreekt: ['rules'] }]);
  else toetsen.push(['REGELS', toetsRegels(perType)], ['CHECKS', toetsChecks(perType, requiredChecks)]);
  return verzamel(toetsen, 'RULESET_ONLEESBAAR');
}

/**
 * The ruleset `main` of the repo against the payload of scripts/github-ruleset.sh.
 * @param {Gh} gh @param {{ repo: string, requiredChecks: readonly string[] }} opties @returns {Bevinding[]}
 */
export function controleerRuleset(gh, { repo, requiredChecks }) {
  const gezocht = zoekRuleset(gh, repo);
  if ('bevindingen' in gezocht) return gezocht.bevindingen;
  const pad = `repos/${repo}/rulesets/${String(gezocht.id)}`;
  const { json } = haal(gh, pad);
  if (!isObj(json)) return [{ code: 'RULESET_ONLEESBAAR', details: [pad] }];
  return toetsDetail(json, requiredChecks);
}

// --- settings (docs/app-naslag.md) -------------------------------------------------------------------------------------

/** ACTIONS; a missing `sha_pinning_required` is SHA_PINNING_ONBEKEND, no deviation. @param {Obj} actions @returns {Toets} */
function toetsActions(actions) {
  const toets = velden(actions, ACTIONS_INSTELLINGEN);
  if (heeft(actions, 'sha_pinning_required') && actions['sha_pinning_required'] !== true)
    toets.afwijkend.push('sha_pinning_required');
  return toets;
}

/**
 * The repo settings against docs/app-naslag.md: merge methods, workflow permissions and Actions.
 * @param {Gh} gh @param {{ repo: string }} opties @returns {Bevinding[]}
 */
export function controleerInstellingen(gh, { repo }) {
  const paden = [`repos/${repo}`, `repos/${repo}/actions/permissions/workflow`, `repos/${repo}/actions/permissions`];
  const [repoJson, workflow, actions] = paden.map((pad) => haal(gh, pad).json);
  const onleesbaar = paden.filter((_pad, i) => !isObj([repoJson, workflow, actions][i]));
  /** @type {Array<[string, Toets]>} */
  const toetsen = [['INSTELLINGEN_ONLEESBAAR', { afwijkend: [], ontbreekt: onleesbaar }]];
  if (isObj(repoJson)) toetsen.push(['MERGE_METHODEN', velden(repoJson, MERGE_INSTELLINGEN)]);
  if (isObj(workflow)) toetsen.push(['WORKFLOW_RECHTEN', velden(workflow, WORKFLOW_INSTELLINGEN)]);
  const shaOnbekend = isObj(actions) && !heeft(actions, 'sha_pinning_required');
  if (isObj(actions)) toetsen.push(['ACTIONS', toetsActions(actions)]);
  const uit = verzamel(toetsen, 'INSTELLINGEN_ONLEESBAAR');
  return shaOnbekend ? [...uit, { code: 'SHA_PINNING_ONBEKEND', details: [] }] : uit;
}

// --- command line ------------------------------------------------------------------------------------------------------

const USAGE = 'Usage: node scripts/kit/ruleset-controle.mjs';
const ROOT = path.resolve(import.meta.dirname, '../..');
const PAGE = 'docs/app-naslag.md, "Ruleset and repo settings"';
const HERSTEL_LEZEN =
  'check that gh is installed, gh auth status and your admin access to the repo, then run again; if it persists, ask the owner';
const HERSTEL_INSTELLING = `the owner sets it on GitHub (${PAGE})`;
const SHA_PINNING = /** @type {const} */ ([
  'sha_pinning_required unknown',
  'Settings → Actions → General → Require actions to be pinned to a full-length commit SHA',
]);

/** @param {string} repo */
function rulesetHerstel(repo) {
  return `the owner runs scripts/github-ruleset.sh ${repo} again (${PAGE})`;
}

/**
 * Notice and repair per finding code.
 * @typedef {(repo: string, details: string) => readonly [string, string]} Tekst
 * @type {ReadonlyMap<string, Tekst>}
 */
const BEVINDING_TEKST = new Map(
  /** @type {Array<[string, Tekst]>} */ ([
    [
      'RULESETS_NIET_BESCHIKBAAR',
      (r) => [
        `GitHub gives no rulesets on ${r}: a private repo needs GitHub Pro or Team`,
        `the owner chooses Pro, an organisation with Team, or public; then they run scripts/github-ruleset.sh ${r} (${PAGE})`,
      ],
    ],
    ['GEEN_RULESET', (r) => [`no ruleset main on ${r}`, `the owner runs scripts/github-ruleset.sh ${r} (${PAGE})`]],
    ['RULESET_NIET_ACTIEF', (r, d) => [`ruleset main is not active on the default branch: ${d}`, rulesetHerstel(r)]],
    ['BYPASS', (r, d) => [`ruleset main has a bypass: ${d}`, rulesetHerstel(r)]],
    ['REGELS', (r, d) => [`rules of ruleset main differ: ${d}`, rulesetHerstel(r)]],
    ['CHECKS', (r, d) => [`required checks on main differ from requiredChecks: ${d}`, rulesetHerstel(r)]],
    ['RULESET_ONLEESBAAR', (_r, d) => [`ruleset main cannot be read: ${d}`, HERSTEL_LEZEN]],
    ['MERGE_METHODEN', (_r, d) => [`merge settings differ: ${d}`, HERSTEL_INSTELLING]],
    ['WORKFLOW_RECHTEN', (_r, d) => [`workflow permissions differ: ${d}`, HERSTEL_INSTELLING]],
    ['ACTIONS', (_r, d) => [`Actions settings differ: ${d}`, HERSTEL_INSTELLING]],
    ['SHA_PINNING_ONBEKEND', () => SHA_PINNING],
    ['INSTELLINGEN_ONLEESBAAR', (_r, d) => [`repo settings cannot be read: ${d}`, HERSTEL_LEZEN]],
  ]),
);

/**
 * Per finding a `✗` line with its repair; without findings the green line of this half.
 * @param {Bevinding[]} bevindingen @param {{ repo: string, id: string, ok: string }} stap
 */
function meldBevindingen(bevindingen, stap) {
  if (bevindingen.length === 0) console.log(`✓ ${stap.id}: ${stap.ok}`);
  for (const { code, details } of bevindingen) {
    const tekst = BEVINDING_TEKST.get(code);
    const [melding, herstel] =
      tekst === undefined ? [`${code}: ${details.join(', ')}`, HERSTEL_LEZEN] : tekst(stap.repo, details.join(', '));
    console.log(`✗ ${code}: ${melding}\n  → ${herstel}`);
  }
}

/** `requiredChecks` from `.claude/decisions.json` (ADR 0068 point 1), or undefined. @param {string} root */
function leesRequiredChecks(root) {
  /** @type {unknown} */
  let inhoud;
  try {
    inhoud = JSON.parse(readFileSync(path.join(root, '.claude/decisions.json'), 'utf8'));
  } catch {
    return undefined;
  }
  const lijst = isObj(inhoud) ? inhoud['requiredChecks'] : undefined;
  if (!Array.isArray(lijst) || lijst.length === 0 || !lijst.every((naam) => typeof naam === 'string' && naam !== ''))
    return undefined;
  return lijst.map(String);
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
 * @param {string} commando @param {string[]} args @returns {GhUitvoer}
 */
function voer(commando, args) {
  try {
    const stdout = execFileSync(commando, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GH_HOST: 'github.com' },
    });
    return { ok: true, stdout, stderr: '' };
  } catch (fout) {
    const uit = (/** @type {string} */ naam) => (isObj(fout) && typeof fout[naam] === 'string' ? fout[naam] : '');
    return { ok: false, stdout: uit('stdout'), stderr: uit('stderr') };
  }
}

/** @param {string} reden */
function weiger(reden) {
  console.error(`✗ ruleset-controle: ${reden}`);
  return 1;
}

/**
 * Ruleset and settings of the repo of `origin`; both refusals come before any gh call, both halves always run.
 * @param {string[]} args @returns {number} the exit code
 */
function uitvoeren(args) {
  if (args.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const repo = githubRepo(voer('git', ['config', '--get', 'remote.origin.url']).stdout);
  if (repo === undefined) return weiger('origin is no GitHub repository');
  const requiredChecks = leesRequiredChecks(ROOT);
  if (requiredChecks === undefined) return weiger('.claude/decisions.json: requiredChecks is missing or empty');
  /** @type {Gh} */
  const gh = (ghArgs) => voer('gh', ghArgs);
  const ruleset = controleerRuleset(gh, { repo, requiredChecks });
  meldBevindingen(ruleset, { repo, id: 'ruleset', ok: `ruleset main of ${repo} equal to scripts/github-ruleset.sh` });
  const instellingen = controleerInstellingen(gh, { repo });
  meldBevindingen(instellingen, { repo, id: 'settings', ok: `repo settings of ${repo} equal to docs/app-naslag.md` });
  return ruleset.length + instellingen.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = uitvoeren(process.argv.slice(2));
