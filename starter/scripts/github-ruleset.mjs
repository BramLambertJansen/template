// `node scripts/github-ruleset.mjs <owner>/<repo>`, with `--without <check> …` only taking those checks out: sets the ruleset `main` from .github/ruleset.json on the app repo
// (starter design section 6, decision 6): no delete or force push, PR required, squash only, resolved conversations and
// the required checks listed in the JSON. No code owner review: the agent works under the owner's own account, so GitHub
// would never count an approval and every owner-path PR would be blocked (starter/docs/landing-boundary.md). The payload
// has no bypass actors, but that holds only when this script runs: an agent with the owner's admin rights can change or
// delete the ruleset later. Run by the owner with their `gh` login; running again updates the
// existing ruleset. Never changes the visibility. `gh` starts only from the absolute folders of PATH that are no
// node_modules/.bin, and asks github.com (spec kit-script-input).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { programEnv } from './kit/pr-merge.mjs';

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
const GITHUB_ACTIONS = 15368;
const USAGE = 'Usage: node scripts/github-ruleset.mjs <owner>/<repo> [--without <check> [<check> …]]';
// The names that the PR text of an update puts in the command: nothing that a shell or GitHub reads as more.
const CHECK = /^[A-Za-z0-9][A-Za-z0-9 :._/-]*$/;
/** What `--without` writes back of the ruleset that GitHub gives. */
const WRITTEN = ['name', 'target', 'enforcement', 'bypass_actors', 'conditions', 'rules'];

/** @param {unknown} value @param {string} key */
function field(value, key) {
  return typeof value === 'object' && value !== null
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
}

/** The list of required checks of one rule, or an empty one. @param {unknown} rule @returns {unknown[]} */
function checksOf(rule) {
  const checks = field(field(rule, 'parameters'), 'required_status_checks');
  return field(rule, 'type') === 'required_status_checks' && Array.isArray(checks) ? checks : [];
}

/** The names of the required checks of a ruleset. @param {unknown} ruleset @returns {unknown[]} */
function contexts(ruleset) {
  const rules = field(ruleset, 'rules');
  return Array.isArray(rules) ? rules.flatMap(checksOf).map((check) => field(check, 'context')) : [];
}

/** @param {(args: string[]) => string} run @param {string} repo @returns {string} the id of the ruleset `main`, or '' */
function mainRuleset(run, repo) {
  const id = run(['api', '--paginate', `repos/${repo}/rulesets`, '--jq', '.[] | select(.name == "main") | .id']).trim();
  if (!/^\d*$/.test(id)) throw new Error(`Unexpected answer when searching for ruleset main: ${id}`);
  return id;
}

/** @param {string} text @returns {unknown} */
function answerOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The answer of GitHub is no JSON. Nothing was written.');
  }
}

/** The fields that are written, without the named checks. @param {unknown} live @param {readonly unknown[]} gone */
function stripped(live, gone) {
  const payload = Object.fromEntries(WRITTEN.map((key) => [key, field(live, key)]));
  const rules = field(live, 'rules');
  if (!Array.isArray(rules)) return payload;
  payload['rules'] = rules.map((rule) => {
    if (checksOf(rule).length === 0) return rule;
    const kept = checksOf(rule).filter((check) => !gone.includes(field(check, 'context')));
    return { ...rule, parameters: { ...rule.parameters, required_status_checks: kept } };
  });
  return payload;
}

/** @param {unknown} payload throws with what makes it unsafe to write */
function refuseUnsafe(payload) {
  const problems = rulesetProblems(payload);
  if (problems.length > 0) throw new Error(`Ruleset refused:\n${problems.map((p) => `- ${p}`).join('\n')}`);
}

/**
 * Takes the named checks out of the live ruleset `main` and leaves all the rest.
 * @param {(args: string[], input?: string) => string} run
 * @param {{ repo: string, file: unknown, without: readonly string[] }} options `file` is what the checkout holds
 * @returns {string} what was done
 */
export function removeChecks(run, { repo, file, without }) {
  // A file without a list of checks would let every name through.
  refuseUnsafe(file);
  const held = without.find((name) => contexts(file).includes(name));
  if (held !== undefined)
    throw new Error(
      `${held} is still in .github/ruleset.json of this checkout. Are you on the branch of the update? Nothing was written.`,
    );
  const id = mainRuleset(run, repo);
  if (id === '') throw new Error(`${repo} has no ruleset main. Nothing was written.`);
  const live = answerOf(run(['api', `repos/${repo}/rulesets/${id}`]));
  const rules = field(live, 'rules');
  if (!Array.isArray(rules)) refuseUnsafe(live);
  else if (rules.filter((rule) => field(rule, 'type') === 'required_status_checks').length > 1)
    throw new Error('The live ruleset main has more than one rule for required checks. Nothing was written.');
  const gone = without.filter((name) => contexts(live).includes(name));
  if (gone.length === 0) return `ruleset main on ${repo} does not require ${without.join(', ')}: nothing to do`;
  const payload = stripped(live, gone);
  refuseUnsafe(payload);
  run(['api', '-X', 'PUT', `repos/${repo}/rulesets/${id}`, '--input', '-'], JSON.stringify(payload));
  const written = `ruleset main updated on ${repo}: no longer required: ${gone.join(', ')}`;
  const absent = without.filter((name) => !gone.includes(name));
  return absent.length === 0 ? written : `${written}\nnot required, so nothing to take out: ${absent.join(', ')}`;
}

/**
 * The checks of a ruleset payload that make it unsafe; an empty list means the payload may be applied.
 * @param {unknown} payload @returns {string[]}
 */
export function rulesetProblems(payload) {
  const problems = [];
  const rules = field(payload, 'rules');
  if (!Array.isArray(rules)) return ['rules is missing'];
  /** @param {string} type */
  const rule = (type) => rules.find((item) => field(item, 'type') === type);
  const bypass = field(payload, 'bypass_actors');
  if (!Array.isArray(bypass) || bypass.length > 0) problems.push('bypass_actors must be an empty list');
  if (field(payload, 'enforcement') !== 'active') problems.push('enforcement must be active');
  if (field(payload, 'target') !== 'branch') problems.push('target must be branch');
  const include = field(field(field(payload, 'conditions'), 'ref_name'), 'include');
  if (!Array.isArray(include) || include.length === 0) problems.push('conditions.ref_name.include must not be empty');
  if (rule('pull_request') === undefined) problems.push('rule pull_request is missing');
  for (const type of ['deletion', 'non_fast_forward'])
    if (rule(type) === undefined) problems.push(`rule ${type} is missing`);
  const review = field(rule('pull_request'), 'parameters');
  if (field(review, 'require_code_owner_review') === true)
    problems.push(
      'require_code_owner_review must not be true: the agent works under the owner account, so no approval would count and every owner-path PR would be blocked',
    );
  const contexts = field(field(rule('required_status_checks'), 'parameters'), 'required_status_checks');
  if (!Array.isArray(contexts) || contexts.length === 0) problems.push('required_status_checks is empty');
  else if (contexts.some((check) => field(check, 'integration_id') !== GITHUB_ACTIONS))
    problems.push(`every check needs integration_id ${String(GITHUB_ACTIONS)} (GitHub Actions)`);
  return problems;
}

/** @param {string[]} args @returns {{ repo: string, file: string, without?: string[] }} */
export function parseArgs(args) {
  const [repo = '', flag, ...names] = args;
  const without = flag === '--without' && names.length > 0 && names.every((name) => CHECK.test(name));
  if (!REPO.test(repo) || (args.length !== 1 && !without)) throw new Error(USAGE);
  const file = path.join(import.meta.dirname, '../.github/ruleset.json');
  return without ? { repo, file, without: names } : { repo, file };
}

/**
 * Creates or updates the ruleset `main`. `run(args, input)` calls `gh` and returns stdout.
 * @param {(args: string[], input?: string) => string} run @param {{ repo: string, payload: unknown }} options
 * @returns {string} what was done
 */
export function applyRuleset(run, { repo, payload }) {
  refuseUnsafe(payload);
  const body = JSON.stringify(payload);
  const id = mainRuleset(run, repo);
  if (id === '') {
    run(['api', '-X', 'POST', `repos/${repo}/rulesets`, '--input', '-'], body);
    return `ruleset main set on ${repo}`;
  }
  run(['api', '-X', 'PUT', `repos/${repo}/rulesets/${id}`, '--input', '-'], body);
  return `ruleset main updated on ${repo}`;
}

/** @param {string[]} args @param {string} [input] */
function gh(args, input) {
  const env = programEnv(process.env);
  return execFileSync('gh', args, { encoding: 'utf8', env, input, stdio: ['pipe', 'pipe', 'inherit'] });
}

if (import.meta.main) {
  try {
    const { repo, file, without } = parseArgs(process.argv.slice(2));
    const payload = JSON.parse(readFileSync(file, 'utf8'));
    console.log(
      without === undefined ? applyRuleset(gh, { repo, payload }) : removeChecks(gh, { repo, file: payload, without }),
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
