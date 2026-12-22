// `pnpm pr:create <title-file> <body-file> [<branch>]` (spec github-route, ADR 0120): opens a PR on `main` through REST, the
// same locally and in the cloud. Runs outside the sandbox under the anchor check of the role gate.
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { isPinned } from '../../rails/hooks/lib/runner-authority.mjs';
import { call, git, GitHubError, readInput, Refusal, run } from './github-rest.mjs';
import { veld } from './veld.mjs';

const SCRIPT = 'pr:create';
const NO_BRANCH = `${SCRIPT}: no PR from main, a detached HEAD or an invalid branch`;

/** The trimmed output of git, or '' when git fails. @param {string} root @param {readonly string[]} args */
function ask(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return '';
  }
}

/** The head of the PR: the argument, else the checked-out branch. @param {string} root @param {string | undefined} given */
function headBranch(root, given) {
  const branch = given ?? ask(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  // `check-ref-format --branch` expands `@{-1}`: only a name that comes back as it went in counts.
  if (branch === '' || branch === 'main' || ask(root, ['check-ref-format', '--branch', branch]) !== branch)
    throw new Refusal(NO_BRANCH);
  return branch;
}

/** The commit of the branch on GitHub, or undefined when it is not there. @param {string} repo @param {string} branch */
function remoteSha(repo, branch) {
  try {
    const template = 'repos/{repo}/git/ref/heads/{branch}';
    return veld(call({ method: 'GET', template, params: { repo, branch }, jq: '{sha: .object.sha}' }), 'sha');
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return undefined;
    throw error;
  }
}

/** Refuses when the branch is not pushed as it is here or already has an open PR. */
function checkBranch(/** @type {string} */ root, /** @type {string} */ repo, /** @type {string} */ branch) {
  const local = ask(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`]);
  if (local === '' || remoteSha(repo, branch) !== local)
    throw new Refusal(`${SCRIPT}: push the branch first (git push origin ${branch})`);
  const open = call({
    method: 'GET',
    template: 'repos/{repo}/pulls',
    params: { repo },
    query: { head: `${repo.split('/')[0] ?? ''}:${branch}`, state: 'open' },
    jq: '[.[].number]',
  });
  if (!Array.isArray(open)) throw new TypeError('no list of PRs');
  if (open.length > 0) throw new Refusal(`${SCRIPT}: PR #${String(open[0])} is already open for ${branch}`);
}

/** The repository of `origin`; in the template it must be the one the anchor names. @param {string} root */
function repository(root) {
  const authority = readAuthority({ root, base: 'refs/remotes/origin/main' });
  if (authority === null) throw new Error('no readable trusted base');
  if (!isPinned(authority))
    throw new Refusal(`${SCRIPT}: origin is not the repository that .claude/gates.json on main names`);
  return authority.repository;
}

/** @param {readonly string[]} args @returns {string} */
export function create(args) {
  const [titleFile, bodyFile, given] = args;
  if (titleFile === undefined || bodyFile === undefined || args.length > 3)
    throw new Refusal(`${SCRIPT}: usage: pnpm pr:create <title-file> <body-file> [<branch>]`);
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const title = readInput({ root, file: titleFile, kind: 'title', script: SCRIPT });
  const body = readInput({ root, file: bodyFile, kind: 'body', script: SCRIPT });
  const head = headBranch(root, given);
  const repo = repository(root);
  checkBranch(root, repo, head);
  const created = call({
    method: 'POST',
    template: 'repos/{repo}/pulls',
    params: { repo },
    body: { title, body, head, base: 'main' },
    jq: '{number, html_url}',
  });
  const [number, url] = [veld(created, 'number'), veld(created, 'html_url')];
  if (typeof number !== 'number' || typeof url !== 'string') throw new TypeError('no PR in the answer');
  return `PR #${String(number)} ${url}`;
}

if (import.meta.main) run(SCRIPT, () => create(process.argv.slice(2)));
