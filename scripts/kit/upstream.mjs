// Notices when a source of our skills changes (spec skill-upstream, workflow `.github/workflows/upstream.yml`): compares
// each source in `plugins/sources.json` with its pinned commit and, with `--issue`, keeps one issue with the differences.
// It changes no skill and no pin. Only `node:` and relative imports, without install. Template only.
// Exit codes: 0 no differences (or with `--issue` a successful issue), 1 differences, 2 error.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inTemplate } from './template-release.mjs';
import { keepIssue, oneLine, UpstreamError, visible } from './upstream-issue.mjs';
import { fieldOf } from './field.mjs';

export { BODY_LIMIT, digestIn, fenced, TITLE, visible } from './upstream-issue.mjs';

const FILE = 'plugins/sources.json';
const NAME = /^[a-z0-9-]+$/;
const REPOSITORY = /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/;
const COMMIT = /^[0-9a-f]{40}$/;
const LICENCE = /^(license|licence|copying|notice|third-party-notices)/i;
const GONE = [404, 410, 451];
const MOVED = [301, 302, 307, 308];
/** The only variables of our environment that git gets: where it is, and how to get out. */
const PASSED = ['PATH', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'GIT_SSL_CAINFO', 'SSL_CERT_FILE'];
const MAX_OUTPUT = 256 * 1024 * 1024;

/** @typedef {{ id: string, repository: string, commit: string, skills: { name: string, paths: string[] }[] }} Source */
/** @typedef {{ url: (source: Source) => string, protocol: 'https' | 'file' }} Remote */
/** @typedef {(command: string, args: string[], options: { cwd: string, env: Record<string, string> }) => { status: number | null, stdout: string, stderr: string }} Spawn */
/** @typedef {{ args: string[], env: Record<string, string | undefined>, fetch: typeof globalThis.fetch, read: (file: string) => string, template: boolean, scratch: string, spawn?: Spawn, remote?: Remote }} Context */
/** @typedef {import('./upstream-issue.mjs').Result} Result */
/** @typedef {{ dir: string, temp: string, env: Record<string, string>, spawn: Spawn }} Repo */
/** @typedef {{ context: Context, temp: string, token: string | null }} Session */

// --- plugins/sources.json -----------------------------------------------------------------------------------------------------

/** @param {string} reason @returns {never} */
function bad(reason) {
  throw new UpstreamError(`${FILE}: ${oneLine(reason)}`);
}

/** @param {unknown} value @returns {value is string} a relative path without control characters or empty, `.` or `..` segments */
function isPath(value) {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return false;
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** @param {string} id @param {unknown} skills */
function readSkills(id, skills) {
  if (typeof skills !== 'object' || skills === null || Array.isArray(skills)) bad(`${id}: skills is no object`);
  return Object.entries(skills).map(([name, skill]) => {
    if (!NAME.test(name)) bad(`${id}: skill name ${name} is not [a-z0-9-]+`);
    const paths = fieldOf(skill, 'paths');
    if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isPath))
      bad(`${id}: ${name}: paths must be a list of relative paths`);
    return { name, paths };
  });
}

/** @param {unknown} repository */
function isRepository(repository) {
  const match = typeof repository === 'string' ? REPOSITORY.exec(repository) : null;
  if (match === null) return false;
  const [, owner = '', name = ''] = match;
  return ![owner, name].some((part) => part === '.' || part === '..') && !name.endsWith('.git');
}

/** @param {unknown} entry @returns {Source} */
function readSource(entry) {
  const id = fieldOf(entry, 'id');
  if (typeof id !== 'string' || !NAME.test(id)) bad('an id is not [a-z0-9-]+');
  const repository = fieldOf(entry, 'repository');
  if (typeof repository !== 'string' || !isRepository(repository))
    bad(`${id}: repository is not https://github.com/<owner>/<name>`);
  const commit = fieldOf(entry, 'commit');
  if (typeof commit !== 'string' || !COMMIT.test(commit)) bad(`${id}: commit is not 40 lower-case hex`);
  return { id, repository, commit, skills: readSkills(id, fieldOf(entry, 'skills')) };
}

/** Throws on a bad file. @param {string} text @returns {Source[]} */
export function readSources(text) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    bad(`no valid JSON (${oneLine(error)})`);
  }
  const sources = fieldOf(data, 'sources');
  if (!Array.isArray(sources) || sources.length === 0) bad('sources is missing or empty');
  return sources.map(readSource);
}

// --- git ----------------------------------------------------------------------------------------------------------------------

/** @type {Spawn} */
function spawnGit(command, args, { cwd, env }) {
  const done = spawnSync(command, args, {
    cwd,
    env: /** @type {NodeJS.ProcessEnv} */ (env),
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT,
  });
  const stderr = done.error === undefined ? (done.stderr ?? '') : done.error.message;
  return { status: done.error === undefined ? done.status : null, stdout: done.stdout ?? '', stderr };
}

/** @param {Context} context @param {string} temp @returns {Record<string, string>} */
function gitEnv({ env, remote }, temp) {
  const passed = PASSED.flatMap((name) => {
    const value = env[name];
    return value === undefined ? [] : [[name, value]];
  });
  return {
    ...Object.fromEntries(passed),
    HOME: temp,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ALLOW_PROTOCOL: remote?.protocol ?? 'https',
    LC_ALL: 'C',
  };
}

/** @param {Repo} repo @param {string[]} args */
function tryGit({ temp, env, spawn }, args) {
  const settings = ['http.followRedirects=false', 'core.hooksPath=/dev/null', 'gc.auto=0', 'maintenance.auto=false'];
  const all = ['--literal-pathspecs', ...settings.flatMap((setting) => ['-c', setting]), ...args];
  return spawn('git', all, { cwd: temp, env });
}

/** The output of a git call that must succeed. @param {Repo} repo @param {string[]} args */
function git(repo, args) {
  const done = tryGit(repo, args);
  if (done.status !== 0) throw new Error(done.stderr.trim() || `git ended with ${String(done.status)}`);
  return done.stdout;
}

/** Fetches one commit or ref without history or tags. @param {Repo} repo @param {string} url @param {string} ref */
const fetchArgs = (repo, url, ref) => ['-C', repo.dir, 'fetch', '--quiet', '--no-tags', '--depth=1', url, ref];

/** Fetches HEAD and the pin; `pin` is false when the source no longer has it. @param {Repo} repo @param {Source} source @param {string} url */
function fetchBoth(repo, source, url) {
  git(repo, ['init', '--quiet', '--bare', '--template=', repo.dir]);
  git(repo, fetchArgs(repo, url, 'HEAD'));
  const head = git(repo, ['-C', repo.dir, 'rev-parse', '--verify', 'FETCH_HEAD^{commit}']).trim();
  const done = tryGit(repo, fetchArgs(repo, url, source.commit));
  if (done.status === 0) return { head, pin: true };
  if (`${done.stdout}\n${done.stderr}`.includes(`not our ref ${source.commit}`)) return { head, pin: false };
  throw new Error(done.stderr.trim() || `git ended with ${String(done.status)}`);
}

/** The entries of `ls-tree` as name → `<mode> <type> <object id>`. @param {Repo} repo @param {string[]} args */
function tree(repo, args) {
  const out = git(repo, ['-C', repo.dir, 'ls-tree', '-z', '--full-tree', ...args]);
  return new Map(
    out
      .split('\0')
      .filter((entry) => entry !== '')
      .map((entry) => {
        const tab = entry.indexOf('\t');
        return [entry.slice(tab + 1), entry.slice(0, tab)];
      }),
  );
}

/** Mode and object id of one path in a commit, or `null`. @param {Repo} repo @param {string} commit @param {string} file */
const entryOf = (repo, commit, file) => tree(repo, [commit, '--', file]).get(file) ?? null;

/** The diff of the paths, visible and without the last newline. @param {Repo} repo @param {string[]} commits @param {string[]} paths */
function diffOf(repo, commits, paths) {
  if (paths.length === 0) return '';
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
  const out = git(repo, ['-C', repo.dir, 'diff', ...flags, ...commits, '--', ...paths]);
  return visible(out.replace(/\n$/, ''));
}

// --- comparing ----------------------------------------------------------------------------------------------------------------

/** @param {Source} source @param {Partial<Result>} [over] @returns {Result} */
function result({ id, repository, commit }, over = {}) {
  const empty = { head: null, note: null, licence: null, skills: [], lines: [], records: [] };
  return { id, repository, pin: commit, ...empty, ...over };
}

/** A finding on the source itself; its text is not compared. The HTTP status is no part of the digest. @param {Source} source @param {{ kind: string, status?: string, note: string, head?: string | null }} finding */
function sourceFinding(source, { kind, status = '', note, head = null }) {
  const records = [[kind, source.id, source.repository, source.commit]];
  return result(source, { head, note, lines: [`${source.id}: ${kind}${status}`], records });
}

/** Adds the licence files in the root that differ. @param {Repo} repo @param {Result} found @param {string} head */
function compareLicence(repo, found, head) {
  const [before, after] = [found.pin, head].map((commit) => tree(repo, [commit]));
  const names = [...new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])])].filter(
    (name) => LICENCE.test(name) && before?.get(name) !== after?.get(name),
  );
  if (names.length === 0) return;
  found.lines.push(`${found.id}: licence changed`);
  for (const name of names) {
    const marks = [before?.get(name) ?? null, after?.get(name) ?? null];
    found.records.push(['licence', found.id, found.repository, found.pin, null, name, ...marks]);
  }
  found.licence = diffOf(repo, [found.pin, head], names);
}

/** Adds the gone and changed paths of one own skill. @param {Repo} repo @param {Result} found @param {{ name: string, paths: string[] }} skill */
function compareSkill(repo, found, { name, paths }) {
  const head = found.head ?? '';
  /** @type {string[]} */
  const gone = [];
  /** @type {string[]} */
  const changed = [];
  for (const file of paths) {
    const before = entryOf(repo, found.pin, file);
    if (before === null) bad(`${found.id}: ${file} is not in the pinned commit`);
    const after = entryOf(repo, head, file);
    if (before === after) continue;
    (after === null ? gone : changed).push(file);
    const kind = after === null ? 'path gone' : 'changed';
    found.records.push([kind, found.id, found.repository, found.pin, name, file, before, after]);
  }
  found.lines.push(...gone.map((file) => `${found.id}: ${name}: path gone: ${visible(file)}`));
  if (changed.length > 0) found.lines.push(`${found.id}: ${name} changed`);
  if (gone.length + changed.length > 0)
    found.skills.push({ name, gone, diff: diffOf(repo, [found.pin, head], changed) });
}

/** @param {Source} source @param {Session} session @returns {Result} */
function compareContent(source, { context, temp }) {
  const repo = {
    dir: path.join(temp, `${source.id}.git`),
    temp,
    env: gitEnv(context, temp),
    spawn: context.spawn ?? spawnGit,
  };
  const url = context.remote?.url(source) ?? `${source.repository}.git`;
  const { head, pin } = fetchBoth(repo, source, url);
  if (!pin) return sourceFinding(source, { kind: 'pinned commit is gone', note: 'The pinned commit is gone.', head });
  const found = result(source, { head });
  compareLicence(repo, found, head);
  for (const skill of source.skills) compareSkill(repo, found, skill);
  return found;
}

/** What `GET /repos/<owner>/<name>` says: still there (`null`), gone or moved. @param {Source} source @param {Session} session */
async function askSource(source, { context, token }) {
  const name = source.repository.slice('https://github.com/'.length);
  const authorization = token === null ? {} : { authorization: `Bearer ${token}` };
  const answer = await context.fetch(`https://api.github.com/repos/${name}`, {
    method: 'GET',
    redirect: 'manual',
    headers: { accept: 'application/vnd.github+json', ...authorization },
  });
  const http = `HTTP ${String(answer.status)}`;
  const status = ` (${http})`;
  if (GONE.includes(answer.status))
    return sourceFinding(source, { kind: 'source is gone', status, note: `The source is gone${status}.` });
  if (MOVED.includes(answer.status))
    return sourceFinding(source, { kind: 'source moved', status, note: `The source moved${status}.` });
  if (!answer.ok) throw new Error(http);
  return null;
}

/** @param {Source} source @param {Session} session @returns {Promise<Result>} */
async function compareSource(source, session) {
  try {
    return (await askSource(source, session)) ?? compareContent(source, session);
  } catch (error) {
    throw error instanceof UpstreamError ? error : new UpstreamError(`Source: ${source.id}: ${oneLine(error)}`);
  }
}

/** All sources in a temporary folder that is removed afterwards. @param {Source[]} sources @param {Context} context @param {string | null} token */
async function compareAll(sources, context, token) {
  const temp = mkdtempSync(path.join(context.scratch, 'upstream-'));
  try {
    /** @type {Result[]} */
    const results = [];
    for (const source of sources) results.push(await compareSource(source, { context, temp, token }));
    return results;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// --- the whole check ----------------------------------------------------------------------------------------------------------

/** The token and repository for `--issue`, else `null`. @param {Context} context */
function options({ args, env }) {
  const unknown = args.find((arg) => arg !== '--issue');
  if (unknown !== undefined) throw new UpstreamError(`unknown value: ${oneLine(unknown)}`);
  if (!args.includes('--issue')) return null;
  for (const name of ['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])
    if ((env[name] ?? '') === '') throw new UpstreamError(`${name} is missing`);
  return { token: env['GITHUB_TOKEN'] ?? '', repo: env['GITHUB_REPOSITORY'] ?? '' };
}

/** @param {Context} context */
function sourcesOf({ read }) {
  let text = '';
  try {
    text = read(FILE);
  } catch (error) {
    bad(`cannot be read (${oneLine(error)})`);
  }
  return readSources(text);
}

/** The finding lines and the closing line. @param {Result[]} results */
function report(results) {
  const lines = results.flatMap((found) => found.lines);
  if (lines.length === 0)
    return {
      code: /** @type {const} */ (0),
      text: `Upstream ok: ${String(results.length)} source(s), no differences.`,
    };
  return {
    code: /** @type {const} */ (1),
    text: [...lines, `Upstream: ${String(lines.length)} finding(s).`].join('\n'),
  };
}

/** @param {Context} context @returns {Promise<{ code: 0 | 1 | 2, text: string }>} */
export async function run(context) {
  if (!context.template) return { code: 0, text: 'Upstream runs only in the template.' };
  try {
    const own = options(context);
    const results = await compareAll(sourcesOf(context), context, own?.token ?? null);
    const outcome = report(results);
    if (own === null) return outcome;
    const line = await keepIssue(results, { ...own, fetch: context.fetch }).catch((/** @type {unknown} */ error) => {
      throw new UpstreamError(`${outcome.text}\n${error instanceof UpstreamError ? error.message : oneLine(error)}`);
    });
    return { code: 0, text: `${outcome.text}\n${line}` };
  } catch (error) {
    // Every error is exit code 2, also an unexpected one: never green and never confused with a finding.
    return { code: 2, text: error instanceof UpstreamError ? error.message : oneLine(error) };
  }
}

async function main() {
  const root = path.join(import.meta.dirname, '..', '..');
  const outcome = await run({
    args: process.argv.slice(2),
    env: process.env,
    fetch: globalThis.fetch,
    read: (file) => readFileSync(path.join(root, file), 'utf8'),
    template: inTemplate(root),
    scratch: tmpdir(),
  });
  if (outcome.code === 0) console.log(outcome.text);
  else console.error(outcome.text);
  process.exitCode = outcome.code;
}

if (import.meta.main) await main();
