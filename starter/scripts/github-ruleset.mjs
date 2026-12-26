// `node scripts/github-ruleset.mjs <owner>/<repo>`: sets the ruleset `main` from .github/ruleset.json on the app repo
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

/** @param {unknown} value @param {string} key */
function field(value, key) {
  return typeof value === 'object' && value !== null
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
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

/** @param {string[]} args @returns {{ repo: string, file: string }} */
export function parseArgs(args) {
  const repo = args[0] ?? '';
  if (args.length !== 1 || !REPO.test(repo)) throw new Error('Usage: node scripts/github-ruleset.mjs <owner>/<repo>');
  return { repo, file: path.join(import.meta.dirname, '../.github/ruleset.json') };
}

/**
 * Creates or updates the ruleset `main`. `run(args, input)` calls `gh` and returns stdout.
 * @param {(args: string[], input?: string) => string} run @param {{ repo: string, payload: unknown }} options
 * @returns {string} what was done
 */
export function applyRuleset(run, { repo, payload }) {
  const problems = rulesetProblems(payload);
  if (problems.length > 0) throw new Error(`Ruleset refused:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  const body = JSON.stringify(payload);
  const id = run(['api', '--paginate', `repos/${repo}/rulesets`, '--jq', '.[] | select(.name == "main") | .id']).trim();
  if (!/^\d*$/.test(id)) throw new Error(`Unexpected answer when searching for ruleset main: ${id}`);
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
    const { repo, file } = parseArgs(process.argv.slice(2));
    console.log(applyRuleset(gh, { repo, payload: JSON.parse(readFileSync(file, 'utf8')) }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
