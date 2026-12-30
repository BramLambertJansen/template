// `pnpm pr:reply <nr> <id> <body-file>` (spec github-route, ADR 0120): answers the thread of a bot's root review comment
// through REST, the same locally and in the cloud. It resolves nothing: `pnpm pr:merge` checks the threads. Runs outside the
// sandbox under the anchor check of the role gate.
import { call, git, GitHubError, readInput, Refusal, repository, run } from './github-rest.mjs';
import { fieldOf } from './field.mjs';

const SCRIPT = 'pr:reply';
const NUMBER = /^[1-9]\d{0,19}$/;

/**
 * A read whose 404 is a refusal: the answer, or undefined when it is not there.
 * @param {{ template: string, params: Record<string, string>, jq: string }} read
 */
function readOrMissing(read) {
  try {
    return call({ method: 'GET', ...read });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return undefined;
    throw error;
  }
}

/** @param {{ repo: string, n: string }} params */
function checkPull(params) {
  const pull = readOrMissing({ template: 'repos/{repo}/pulls/{n}', params, jq: '{state, base: {ref: .base.ref}}' });
  if (fieldOf(pull, 'state') !== 'open' || fieldOf(fieldOf(pull, 'base'), 'ref') !== 'main')
    throw new Refusal(`${SCRIPT}: #${params.n} is not an open PR on main`);
}

/** Only the root review comment of a bot on this PR gets a reply. @param {{ repo: string, n: string, id: string }} params */
function checkRoot(params) {
  const comment = readOrMissing({
    template: 'repos/{repo}/pulls/comments/{id}',
    params,
    jq: '{in_reply_to_id, pull_request_url, user: {type: .user.type}}',
  });
  const url = fieldOf(comment, 'pull_request_url');
  const ofThisPull = `/repos/${params.repo}/pulls/${params.n}`.toLowerCase();
  const botRoot =
    fieldOf(fieldOf(comment, 'user'), 'type') === 'Bot' && (fieldOf(comment, 'in_reply_to_id') ?? null) === null;
  if (!botRoot || typeof url !== 'string' || !url.toLowerCase().endsWith(ofThisPull))
    throw new Refusal(`${SCRIPT}: ${params.id} is not a bot thread of #${params.n}`);
}

/** @param {readonly string[]} args @returns {string} */
export function reply(args) {
  const [n = '', id = '', bodyFile] = args;
  if (args.length !== 3 || bodyFile === undefined || !NUMBER.test(n) || !NUMBER.test(id))
    throw new Refusal(`${SCRIPT}: usage: pnpm pr:reply <nr> <id> <body-file>`);
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const body = readInput({ root, file: bodyFile, kind: 'body', script: SCRIPT });
  const params = { repo: repository(root, SCRIPT), n, id };
  checkPull(params);
  checkRoot(params);
  const created = call({
    method: 'POST',
    template: 'repos/{repo}/pulls/{n}/comments/{id}/replies',
    params,
    body: { body },
    jq: '{html_url}',
  });
  const url = fieldOf(created, 'html_url');
  if (typeof url !== 'string') throw new TypeError('no reply in the answer');
  return `reply on #${n} ${url}`;
}

if (import.meta.main) run(SCRIPT, () => reply(process.argv.slice(2)));
