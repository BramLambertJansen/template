// The replaced GitHub forms of the role gate (spec github-route, ADR 0120 point 8): per form the card rows that replace
// it, plus the matching. Pure; every text ends with the card line. The literal commands are those of the card.
import { isPinned } from './runner-authority.mjs';

export const KAART = 'All GitHub forms: docs/operations/recepten.md.';

const VIEW = '`gh api "repos/{owner}/{repo}/pulls/<nr>" --jq ' +
  "'{state, merged_at, merge_commit_sha, closed_at, draft, ref: .head.ref, sha: .head.sha}'`";
const COMMENTS = '`gh api --paginate "repos/{owner}/{repo}/issues/<nr>/comments" --jq ' + "'.[] | {id, user: .user.login, body}'`";
const CI = 'Main session: `pnpm pr:verify <nr> --watch`; reviewer: ' +
  '`gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq ' + "'.check_runs[] | {id, name, status, conclusion}'`";
const LOG = 'Main session: `pnpm pr:log <nr>`; reviewer: `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"`';
const LIST = '`gh api --paginate "repos/{owner}/{repo}/pulls?state=open" --jq ' + "'.[] | {number, title, ref: .head.ref}'`";
const CREATE = 'Main session only, after the push: `pnpm pr:create <title-file> <body-file>`';
const REPO = '`gh api "repos/{owner}/{repo}" --jq \'{name, default_branch, private}\'` (not for the reviewer)';

/** @type {ReadonlyMap<string, string>} `<group> <action>` as gh finds it, built-in aliases included. */
const FORMS = new Map([
  ['pr view', VIEW],
  ['pr diff', '`git diff origin/main...HEAD`'],
  ['pr checks', CI],
  ['run view', CI],
  ['run list', CI],
  ['run ls', CI],
  ['run watch', CI],
  ['pr list', LIST],
  ['pr ls', LIST],
  ['pr status', LIST],
  ['pr create', CREATE],
  ['pr new', CREATE],
  ['repo view', REPO],
]);

// An option that changes which row replaces the form.
const VARIANTS = [
  { form: 'pr view', option: /^(?:--comments(?:=|$)|-(?:c|cw|wc)$)/, row: COMMENTS },
  { form: 'run view', option: /^--log(?:-failed)?(?:=|$)/, row: LOG },
];

/**
 * @param {readonly string[]} words the command words of gh (`group`, `action`)
 * @param {readonly string[]} args every argument of gh
 * @returns {string[]} the refusal of a replaced form, or nothing
 */
export function replacedFormReasons([group = '', action = ''], args) {
  const form = `${group} ${action}`;
  const variant = VARIANTS.find((found) => found.form === form && args.some((arg) => found.option.test(arg)));
  const row = variant?.row ?? FORMS.get(form);
  return row === undefined ? [] : [`\`gh ${form}\` is replaced (ADR 0120). ${row}. ${KAART}`];
}

const REPLY_ROWS = 'Answer a bot thread with `pnpm pr:reply <nr> <id> <body-file>`; the root ids: ' +
  '`gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq ' +
  "'.[] | select(.in_reply_to_id == null) | {id, path, line, user: .user.login, body}'`";
export const RESOLVE_REPLACED =
  `The close script and the GraphQL mutation resolveReviewThread are replaced (ADR 0120). ${REPLY_ROWS}. ${KAART}`;

// The unknown-task row of the card, verbatim.
const UNKNOWN_TASK = 'Task not on this card: find the REST endpoint and read with gh api "<endpoint>" --jq <fields>. A ' +
  'write that is not on this card: stop and report; never improvise a write. A form you needed that worked: add it as a ' +
  'row (exact form, output, roles) in the PR you are working on when it fits the topic, otherwise file a lesson (kind ' +
  'Friction in the workflow, "missing recipe" in the title).';

/**
 * The tool name of a tool of a GitHub MCP server, else null. The server is everything between `mcp__` and the last `__`
 * and contains `github`; the role gate and `pnpm meting:tokens` share this.
 * @param {string} tool
 */
export function githubToolName(tool) {
  const end = tool.lastIndexOf('__');
  return tool.startsWith('mcp__') && /github/i.test(tool.slice(5, Math.max(5, end))) ? tool.slice(end + 2) : null;
}

/**
 * A tool of a GitHub MCP server. Issue tools are not judged here (spec
 * issue-leerpunt); the file writing tools have their own refusal in the caller.
 * @param {{ tool: string, input: unknown, role: string }} call
 * @param {import('./rolhek.mjs').Ctx} ctx
 * @returns {string | null}
 */
export function githubMcpRefusal({ tool, input, role }, ctx) {
  const name = githubToolName(tool);
  if (name === null || /issue/i.test(name)) return null;
  if (name !== 'create_pull_request') return `${tool} has no row on the card. ${UNKNOWN_TASK} ${KAART}`;
  if (role === 'hoofdsessie' && inFallback(input, ctx)) return null;
  return `${tool} is replaced (ADR 0120). ${CREATE}. ${KAART}`;
}

/**
 * The branch fallback of `pr:create` in the cloud, with exactly the call of its message (AC-17).
 * @param {unknown} input @param {import('./rolhek.mjs').Ctx} ctx
 */
function inFallback(input, ctx) {
  if (ctx.cloud !== true || ctx.cwd !== ctx.root || !ctx.authority || !isPinned(ctx.authority)) return false;
  return isFallbackCall(input, ctx.authority.repository, ctx.branch) && ctx.kitFallback?.() !== undefined;
}

/**
 * Exactly the own repository, base `main`, the checked-out branch and a boolean or no `draft`.
 * @param {unknown} input @param {string} repository @param {string} branch
 */
function isFallbackCall(input, repository, branch) {
  const fields = new Map(typeof input === 'object' && input !== null ? Object.entries(input) : []);
  const [owner, repo, draft] = [fields.get('owner'), fields.get('repo'), fields.get('draft')];
  if (typeof owner !== 'string' || typeof repo !== 'string') return false;
  return `${owner}/${repo}`.toLowerCase() === repository.toLowerCase() && fields.get('base') === 'main' &&
    branch !== 'HEAD' && fields.get('head') === branch && (draft === undefined || typeof draft === 'boolean');
}
