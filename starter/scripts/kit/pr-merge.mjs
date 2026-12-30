// `pnpm pr:merge <nr>`: the only route by which the main session lands a PR in an app (starter design section 6,
// decisions 5 and 9). Everything is read through GitHub's REST API; every missing condition gives its own line and
// exit 1 without a write. Only when everything holds: squash with the head SHA as condition, so a later push cannot
// slip in. The conditions: the PR itself (open, no draft, base main, no fork, head equals the local HEAD, GitHub
// says `clean`), the required checks of the ruleset green on the head, no changed file on an owner path, no changed file of
// the kit (kitFiles of the birth card .kit/owned.json on the tip of main) and no removed or renamed test.
// Owner paths: the patterns of .github/CODEOWNERS on the tip of main plus a fixed floor below, so an edited
// CODEOWNERS in the PR itself cannot lift the refusal. GitHub does not enforce the owner boundary (the agent works under the
// owner's account; the ruleset has no code owner review). This script and the guard hook stop mistakes; the agent
// can edit its local copy of this script, so they are not a boundary. The owner reviewing and landing owner-path PRs
// in the GitHub UI is the real control. This script never reads the ruleset's bypass or approvals.
// `gh` and `git` start only from the absolute folders of PATH that are no node_modules/.bin, `gh` asks github.com, and
// only an origin on github.com counts: `git@github.com:<owner>/<repo>`, or an https or ssh URL (spec kit-script-input).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const SHA = /^[0-9a-f]{40}$/;
const MAX_PAGES = 10;
const GITHUB_ACTIONS = 15368;
const MAX_NAMED = 5;
// A test: a name with .test. or .spec., or a .sql or .psql file below db/tests/.
const TEST = /\.(?:test|spec)\.[^/]*$|^db\/tests\/.*\.p?sql$/isu;
// The statuses of GitHub that neither remove nor rename a file.
const KEEPS = ['added', 'modified', 'changed', 'copied', 'unchanged'];

/** Always the owner's, whatever CODEOWNERS says (patterns as in CODEOWNERS). */
export const FLOOR = [
  '/db/migrations/',
  '/src/shared/permissions.ts',
  '/package.json',
  '/pnpm-lock.yaml',
  '/pnpm-workspace.yaml',
  '/osv-scanner.toml',
  '/.npmrc',
  '/mise.toml',
  '/scripts/kit/',
  '/scripts/github-ruleset.mjs',
  '/.github/',
  '/**/.claude/',
  '/**/AGENTS.md',
  '/**/CLAUDE*.md',
  '/docs/app-skills/',
  // The folders of the kit: the birth card does not name a new file in them.
  '/.kit/',
  '/src/core/',
  '/rails/',
  '/db/init/',
  // Roles, the registration of the account module and the security lists of the app.
  '/src/shared/roles.ts',
  '/src/shared/account.ts',
  '/src/web/lib/account.ts',
  '/test/security/app/',
  '/db/tests/app/',
  // How the app looks, and so every new own component (spec style-book).
  '/docs/design/style-book.md',
];

/** @typedef {(endpoint: string) => unknown} Api */

/** @param {unknown} value @param {...string} keys */
function at(value, ...keys) {
  return keys.reduce((current, key) => {
    if (typeof current !== 'object' || current === null) return undefined;
    return Object.entries(current).find(([name]) => name === key)?.[1];
  }, value);
}

/** @param {unknown} value */
const text = (value) => (typeof value === 'string' ? value : '');

/** @param {string} glob @returns {string} a regular expression source for one gitignore-style piece */
function globSource(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob.charAt(i);
    if (char === '*' && glob.charAt(i + 1) === '*') {
      const slash = glob.charAt(i + 2) === '/';
      out += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (char === '*') out += '[^/]*';
    else if (char === '?') out += '[^/]';
    else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return out;
}

/**
 * A CODEOWNERS pattern as a regular expression: a leading slash anchors it, a pattern without a slash matches at
 * any depth, a trailing slash (or a name that is a directory) matches everything below it. Capitals make no difference
 * (stricter than GitHub): on some disks `docs/App-Skills/` is the same folder as `docs/app-skills/`.
 * @param {string} pattern @returns {RegExp}
 */
export function patternRegex(pattern) {
  const anchored = pattern.startsWith('/') || pattern.slice(0, -1).includes('/');
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  const prefix = anchored ? '^' : '^(?:.*/)?';
  return new RegExp(`${prefix}${globSource(body)}(?:/.*)?$`, 'isu');
}

/**
 * The patterns of a CODEOWNERS file that name an owner. Deliberately stricter than GitHub: a line without an owner
 * does not un-own a path, so no line can lift the refusal. @param {string} content @returns {RegExp[]}
 */
export function ownedPatterns(content) {
  const lines = content
    .split('\n')
    .map((line) => line.replace(/\s#.*$/, '').trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split(/\s+/));
  return lines.filter((parts) => parts.length > 1).map(([pattern]) => patternRegex(pattern ?? ''));
}

/**
 * The files that are on an owner path. @param {string[]} files @param {{ codeowners: string }} options
 * @returns {string[]}
 */
export function ownerFiles(files, { codeowners }) {
  const owned = [...ownedPatterns(codeowners), ...FLOOR.map(patternRegex)];
  return files.filter((file) => owned.some((regex) => regex.test(file)));
}

/** @param {string[]} paths */
function named(paths) {
  const more = paths.length - MAX_NAMED;
  return paths.slice(0, MAX_NAMED).join(', ') + (more > 0 ? `, and ${String(more)} more` : '');
}

/**
 * The PR itself. @param {unknown} raw @param {{ repo: string, head: string }} options @returns {string[]}
 */
export function prReasons(raw, { repo, head }) {
  const reasons = [];
  if (text(at(raw, 'state')) !== 'open') reasons.push('the PR is not open');
  if (at(raw, 'draft') !== false) reasons.push('the PR is a draft');
  if (text(at(raw, 'base', 'ref')) !== 'main') reasons.push('the base is not main');
  if (text(at(raw, 'head', 'repo', 'full_name')) !== repo) reasons.push('the head is not in this repository (fork)');
  const branch = text(at(raw, 'head', 'ref'));
  // Spec starter-release: the whole content changes, also where no owner path is.
  if (branch === '') reasons.push('the head branch of the PR cannot be read');
  if (branch.startsWith('release/template-v'))
    reasons.push(`a kit release (${branch}): the owner lands it in the GitHub UI`);
  const prHead = text(at(raw, 'head', 'sha'));
  if (prHead !== head)
    reasons.push(`the head of the PR (${prHead.slice(0, 7)}) is not the local HEAD (${head.slice(0, 7)})`);
  const state = text(at(raw, 'mergeable_state'));
  if (state !== 'clean') reasons.push(`GitHub says the PR is not clean (mergeable_state: ${state || 'unknown'})`);
  return reasons;
}

/**
 * The required checks of the ruleset, the union over all required_status_checks rules in the effective rules on main. Empty means unreadable or missing.
 * @param {unknown} rules @returns {string[]}
 */
export function requiredChecks(rules) {
  if (!Array.isArray(rules)) return [];
  const lists = rules
    .filter((item) => at(item, 'type') === 'required_status_checks')
    .map((rule) => at(rule, 'parameters', 'required_status_checks'));
  const names = lists.flatMap((list) => (Array.isArray(list) ? list.map((check) => text(at(check, 'context'))) : []));
  return [...new Set(names.filter((name) => name !== ''))];
}

/**
 * Every required check has a latest run (from GitHub Actions only, like the ruleset) on the head that ended in success. @param {unknown[]} runs
 * @param {{ names: string[] }} options @returns {string[]}
 */
export function checkReasons(runs, { names }) {
  if (names.length === 0) return ['the required checks of the ruleset on main are empty or unreadable'];
  const bad = names.filter((name) => {
    const own = runs.filter((run) => at(run, 'name') === name && at(run, 'app', 'id') === GITHUB_ACTIONS);
    const latest = own.toSorted((a, b) => Number(at(b, 'id')) - Number(at(a, 'id')))[0];
    return latest === undefined || at(latest, 'status') !== 'completed' || at(latest, 'conclusion') !== 'success';
  });
  return bad.length === 0 ? [] : [`required checks not green on the head: ${bad.join(', ')}`];
}

/** @param {unknown} item @returns {string[]} filename and, for a rename, the previous name */
function namesOf(item) {
  const name = at(item, 'filename');
  const previous = at(item, 'previous_filename');
  if (typeof name !== 'string' || name === '') throw new Error('file without filename');
  if (previous === undefined) return [name];
  if (typeof previous !== 'string' || previous === '') throw new Error('previous_filename is no text');
  return [name, previous];
}

/** @param {unknown} item @returns {string[]} the name of the test that this file of the PR removes or renames */
function goneTest(item) {
  const status = text(at(item, 'status'));
  if (KEEPS.includes(status)) return [];
  const [name = '', previous] = namesOf(item);
  const gone = status === 'removed' ? name : status === 'renamed' ? previous : undefined;
  if (gone === undefined) throw new Error('unknown status, or a rename without a previous name');
  return TEST.test(gone) ? [gone] : [];
}

/** All pages of a list; `key` when the items sit under a field. @param {Api} api @param {string} endpoint @param {string} [key] */
function pages(api, endpoint, key) {
  /** @type {unknown[]} */
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const join = endpoint.includes('?') ? '&' : '?';
    const answer = api(`${endpoint}${join}per_page=100&page=${String(page)}`);
    const part = key === undefined ? answer : at(answer, key);
    if (!Array.isArray(part)) throw new Error(`GitHub answer is no list: ${endpoint}`);
    items.push(...part);
    if (part.length < 100) return items;
  }
  throw new Error(`Too many items: ${endpoint}`);
}

/** @param {string} what @param {string[]} files @returns {string[]} */
function fileReasons(what, files) {
  return files.length === 0 ? [] : [`${what} (${named(files)}): the owner lands it`];
}

/** @param {Api} api @param {string} endpoint @returns {string} the content of a file behind the contents API */
function contentOf(api, endpoint) {
  return Buffer.from(text(at(api(endpoint), 'content')), 'base64').toString('utf8');
}

/**
 * The files against the kit files of the birth card on the tip of main. A card that cannot be read or names no
 * file of the kit is a reason of its own.
 * @param {Api} api @param {{ repo: string, mainSha: string, files: string[] }} options @returns {string[]}
 */
function kitReasons(api, { repo, mainSha, files }) {
  /** @type {RegExp[]} */
  let patterns = [];
  try {
    const card = JSON.parse(contentOf(api, `repos/${repo}/contents/.kit/owned.json?ref=${mainSha}`));
    const kitFiles = at(card, 'kitFiles');
    if (typeof kitFiles === 'object' && kitFiles !== null && !Array.isArray(kitFiles))
      patterns = Object.keys(kitFiles).map((file) => patternRegex(`/${file}`));
  } catch {
    patterns = [];
  }
  if (patterns.length === 0)
    return ['the birth card on main (.kit/owned.json) cannot be read or names no file of the kit: the owner lands it'];
  const touched = files.filter((file) => patterns.some((regex) => regex.test(file)));
  return fileReasons('touches a file of the kit', touched);
}

/**
 * The path check: the files of the PR (all pages, also old names of a rename) against CODEOWNERS on the tip of
 * main and the floor, against the kit files, and for a test that is removed or renamed. Any unreadable input gives a reason, never a crash and never a merge.
 * @param {Api} api @param {{ repo: string, prNumber: number, mainSha: string }} options @returns {string[]}
 */
export function pathReasons(api, { repo, prNumber, mainSha }) {
  try {
    const codeowners = contentOf(api, `repos/${repo}/contents/.github/CODEOWNERS?ref=${mainSha}`);
    if (codeowners.trim() === '') throw new Error('empty CODEOWNERS');
    const items = pages(api, `repos/${repo}/pulls/${String(prNumber)}/files`);
    const total = Number(at(api(`repos/${repo}/pulls/${String(prNumber)}`), 'changed_files'));
    if (!Number.isInteger(total) || items.length < total) throw new Error('file list incomplete');
    const files = [...new Set(items.flatMap(namesOf))];
    const gone = [...new Set(items.flatMap(goneTest))];
    return [
      ...fileReasons('touches an owner path', ownerFiles(files, { codeowners })),
      ...kitReasons(api, { repo, mainSha, files }),
      ...fileReasons('removes or renames a test', gone),
    ];
  } catch {
    return ['the files of the PR or CODEOWNERS on main cannot be read: the owner lands it'];
  }
}

/**
 * All conditions; no reasons means merging. @param {Api} api @param {{ repo: string, prNumber: number, head: string }} options
 * @returns {{ reasons: string[] }}
 */
export function judgeMerge(api, { repo, prNumber, head }) {
  if (!SHA.test(head)) return { reasons: ['no valid local HEAD'] };
  /** @type {string} */
  let mainSha;
  /** @type {unknown} */
  let pull;
  try {
    mainSha = text(at(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
    pull = api(`repos/${repo}/pulls/${String(prNumber)}`);
  } catch {
    return { reasons: ['GitHub cannot be read: the tip of main or the PR'] };
  }
  if (!SHA.test(mainSha)) return { reasons: ['the tip of main cannot be read'] };
  /** @type {string[]} */
  let names;
  /** @type {unknown[]} */
  let runs;
  try {
    names = requiredChecks(pages(api, `repos/${repo}/rules/branches/main`));
  } catch {
    names = [];
  }
  try {
    runs = pages(api, `repos/${repo}/commits/${head}/check-runs`, 'check_runs');
  } catch {
    return { reasons: ['the check runs on the head cannot be read'] };
  }
  const reasons = [
    ...prReasons(pull, { repo, head }),
    ...pathReasons(api, { repo, prNumber, mainSha }),
    ...checkReasons(runs, { names }),
  ];
  return { reasons };
}

/** @param {string[]} args @returns {number} */
export function numberFrom(args) {
  if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0] ?? '')) throw new Error('Usage: pnpm pr:merge <number>');
  return Number(args[0]);
}

/** @param {string} entry of PATH; an empty or relative one means the working directory */
const isProgramFolder = (entry) => path.isAbsolute(entry) && !/\/node_modules\/\.bin\/?$/.test(path.normalize(entry));

/**
 * The environment for `gh` and `git` (spec kit-script-input). PATH is left out when no folder remains: an empty PATH
 * searches the working directory, without one the system default folders are searched.
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string | undefined>}
 */
export function programEnv(env) {
  const { PATH = '', ...rest } = env;
  const folders = PATH.split(':').filter(isProgramFolder).join(':');
  return { ...rest, ...(folders === '' ? {} : { PATH: folders }), GH_HOST: 'github.com' };
}

// Read as text, from start to end: a URL parser repairs its input, so another text than `git` uses would be judged.
const ORIGIN = /^(?:git@github\.com:|(?:https|ssh):\/\/(?:[^\s/?#@\\]+@)?github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?$/;

/** `<owner>/<repo>` of an origin on github.com, else null. @param {string} url @returns {string | null} */
export function originRepository(url) {
  const name = ORIGIN.exec(url)?.[1] ?? null;
  return name === null || /\/\.\.?$/.test(name) ? null : name;
}

/** @param {string} endpoint @returns {unknown} */
function gh(endpoint) {
  try {
    const env = programEnv(process.env);
    return JSON.parse(
      execFileSync('gh', ['api', endpoint], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }),
    );
  } catch (error) {
    throw new Error(`GitHub cannot be read: ${endpoint}`, { cause: error });
  }
}

/** @param {...string} args */
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', env: programEnv(process.env) }).trim();
}

/** The `gh` arguments of the squash; `sha` is the head that was checked. @param {{ repo: string, prNumber: number, head: string }} options @returns {string[]} */
export function mergeArgs({ repo, prNumber, head }) {
  const put = ['api', '-X', 'PUT', `repos/${repo}/pulls/${String(prNumber)}/merge`];
  return [...put, '-f', 'merge_method=squash', '-f', `sha=${head}`];
}

function main() {
  const prNumber = numberFrom(process.argv.slice(2));
  const repo = originRepository(git('remote', 'get-url', 'origin'));
  if (repo === null) throw new Error('origin is not a GitHub repository');
  const head = git('rev-parse', 'HEAD');
  const { reasons } = judgeMerge(gh, { repo, prNumber, head });
  if (reasons.length > 0) throw new Error(`No merge:\n${reasons.map((r) => `- ${r}`).join('\n')}`);
  const env = programEnv(process.env);
  execFileSync('gh', mergeArgs({ repo, prNumber, head }), { env, stdio: ['ignore', 'pipe', 'inherit'] });
  console.log(`PR #${String(prNumber)} merged at ${head}. Report PR and SHA in the thread and follow the CI on main.`);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
