// `pnpm starter:release <tag>` and `pnpm starter:release --trial <sha>` (spec starter-release, ADR 0130): puts a kit release as one
// branch and one PR in the starter repository. The owner lands and tags. Nothing of the released commit is executed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { nederlandseGates, onderhoudVan } from '../../rails/hooks/lib/padtabel.mjs';
import { ZONDER_BIN } from './github-evidence.mjs';
import { call, git as ask, GitHubError, Refusal, run } from './github-rest.mjs';
import { AssembleError, assemble } from './starter-assemble.mjs';
import { releaseTeksten, vergelijkVersies, VERSIE_BESTAND, versieUit } from './template-release.mjs';
import { veld } from './veld.mjs';

const SCRIPT = 'starter:release';
const STARTER = 'BramLambertJansen/app-starter';
const USAGE = 'usage: pnpm starter:release template-v<x.y.z> | --trial <40-character SHA>';
const TAG = /^template-v((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})$/;
const SHA = /^[0-9a-f]{40}$/;
const GIT_TIMEOUT_MS = 120_000;
const BUFFER = 64 * 1024 * 1024;
const PR_LIMIT = 60_000;
const LISTED = 100;
const CUT = 'Cut here; the whole text is in .kit/release-notes.md.';
const CODE = path.join(import.meta.dirname, '../..');
// The kit: `template.repository` of the code that runs.
const gatesOfTheCode = JSON.parse(readFileSync(path.join(CODE, '.claude/gates.json'), 'utf8'));
const KIT = String(veld(veld(gatesOfTheCode, 'template'), 'repository'));

/** The files that make the assembly: `starter-assemble.mjs` and everything it imports, repo-relative. @type {readonly string[]} */
export const ASSEMBLER_FILES = [
  'scripts/kit/kit-card.mjs',
  'scripts/kit/starter-assemble.mjs',
  'scripts/kit/starter-error.mjs',
  'scripts/kit/starter-extensions.mjs',
  'scripts/kit/starter-release-notes.mjs',
  'scripts/kit/starter-versions.mjs',
];

// Git that makes or reads trees: no configuration, hook, filter or `GIT_*` variable of the caller.
const LOCAL_CONFIG = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.autocrlf=false',
  'core.attributesFile=/dev/null',
  'commit.gpgSign=false',
].flatMap((setting) => ['-c', setting]);
// Git over the network keeps credentials, URL rewriting and certificates of the caller.
const NETWORK_CONFIG = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'push.gpgSign=false'].flatMap((setting) => [
  '-c',
  setting,
]);
const REPOSITORY_VARIABLES = new Set(
  [
    'DIR',
    'WORK_TREE',
    'INDEX_FILE',
    'OBJECT_DIRECTORY',
    'ALTERNATE_OBJECT_DIRECTORIES',
    'COMMON_DIR',
    'NAMESPACE',
    'SHALLOW_FILE',
    'GRAFT_FILE',
    'REPLACE_REF_BASE',
  ].map((name) => `GIT_${name}`),
);

/** @typedef {{ dir: string, source: string, tree: string, origin: string, timeoutMs: number }} Box */

const refusal = (/** @type {string} */ line) => new Refusal(`${SCRIPT}: ${line}`);

/** The URL of the starter in the form of `origin`. @param {string} origin @returns {string} */
export function starterUrl(origin) {
  const git = origin.endsWith('.git') || /\.git[?#]/.test(origin) ? '.git' : '';
  if (origin.startsWith('git@github.com:')) return `git@github.com:${STARTER}${git}`;
  const url = new URL(origin);
  url.pathname = `/${STARTER}${git}`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** A fence longer than any run of backticks inside: GitHub links and notifies nothing in it. @param {string} text */
function fenced(text) {
  const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
  const fence = '`'.repeat(Math.max(3, ...runs.map((length) => length + 1)));
  return `${fence}\n${text}\n${fence}`;
}

/** @param {readonly string[]} paths */
function list(paths) {
  if (paths.length === 0) return 'none';
  const more = paths.length - LISTED;
  return fenced([...paths.slice(0, LISTED), ...(more > 0 ? [`and ${String(more)} more`] : [])].join('\n'));
}

/** The notes in a fence within `room` characters, cut at the end of a line. @param {string} notes @param {number} room */
function fitted(notes, room) {
  const whole = fenced(notes);
  if (whole.length <= room) return whole;
  const spare = room - (whole.length - notes.length) - CUT.length - 1;
  const end = notes.lastIndexOf('\n', Math.max(0, spare));
  return `${fenced(notes.slice(0, Math.max(0, end)))}\n${CUT}`;
}

/**
 * The text of the PR in the starter.
 * @param {{ tag: string, sha: string, added: readonly string[], changed: readonly string[], deleted: readonly string[], notes: string }} release
 * @returns {string}
 */
export function prText({ tag, sha, added, changed, deleted, notes }) {
  const head = `Assembled from ${KIT} ${tag} (commit ${sha}). It replaces the whole content. Nobody edits this repository by hand: a repair goes into the kit.

## After landing

1. The owner squashes and merges when the checks are green.
2. The main session runs \`pnpm starter:release ${tag}\` again in the kit. It compares the landed commit with the assembly and only when they are equal gives the link that puts the tag \`${tag}\` on it.

## Files

${String(added.length)} added, ${String(changed.length)} changed, ${String(deleted.length)} deleted.

Added:
${list(added)}

Deleted:
${list(deleted)}

## Release notes

`;
  return `${head}${fitted(notes, PR_LIMIT - head.length - 1)}\n`;
}

/** @param {readonly string[]} args @returns {{ tag: string } | { trial: string }} */
function parse(args) {
  const [first = '', second = ''] = args;
  if (args.length === 1 && TAG.test(first)) return { tag: first };
  if (args.length === 2 && first === '--trial' && SHA.test(second)) return { trial: second };
  throw refusal(USAGE);
}

/** The URL of `origin`, only in the kit: the anchor names the kit and `origin` is that repository. */
function kitOrigin() {
  const root = ask(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const authority = readAuthority({ root, base: 'refs/remotes/origin/main' });
  const gates = nederlandseGates(JSON.parse(authority?.trusted('.claude/gates.json') ?? '{}'));
  const { onderhoud } = Object(gates);
  const named = onderhoudVan(onderhoud)?.repository;
  const kit = KIT.toLowerCase();
  if (named?.toLowerCase() !== kit || authority?.repository.toLowerCase() !== kit)
    throw refusal('only in the kit, with its own origin');
  return ask(root, ['config', '--get', 'remote.origin.url']).trim();
}

/** `git` on the temporary repository, without anything of the caller. @param {string} dir @param {readonly string[]} args */
function git(dir, args, env = {}) {
  const inherited = Object.entries(ZONDER_BIN).filter(([name]) => !name.startsWith('GIT_'));
  return execFileSync('git', [...LOCAL_CONFIG, ...args], {
    cwd: dir,
    env: {
      ...Object.fromEntries(inherited),
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_GRAFT_FILE: '/dev/null',
      ...env,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: BUFFER,
  });
}

/**
 * One network call of git. Its output is dropped, it can hold a URL with credentials; `stderr` is `pipe` for a
 * caller that reads it from the error and never prints it.
 * @param {Box} box @param {readonly string[]} args @param {'pipe' | 'ignore'} stderr
 */
function network(box, args, stderr = 'ignore') {
  const inherited = Object.entries(ZONDER_BIN).filter(([name]) => !REPOSITORY_VARIABLES.has(name));
  execFileSync('git', [...NETWORK_CONFIG, ...args], {
    cwd: box.source,
    env: { ...Object.fromEntries(inherited), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    stdio: ['ignore', 'ignore', stderr],
    timeout: box.timeoutMs,
    killSignal: 'SIGKILL',
  });
}

/** @param {Box} box @param {{ url: string, repository: string }} from @param {readonly string[]} refspecs */
function fetch(box, { url, repository }, refspecs) {
  try {
    network(box, ['fetch', '-q', '--no-tags', '--no-recurse-submodules', url, ...refspecs]);
  } catch {
    throw refusal(`cannot read ${repository}`);
  }
}

/** The commit of a name, or undefined when there is none. @param {Box} box @param {string} name */
function commitOf(box, name) {
  try {
    return git(box.source, ['rev-parse', '--verify', '-q', `${name}^{commit}`]).trim();
  } catch {
    return undefined;
  }
}

/** Whether the ref is there, whatever it points at. @param {Box} box @param {string} ref */
function hasRef(box, ref) {
  try {
    git(box.source, ['rev-parse', '--verify', '-q', ref]);
    return true;
  } catch {
    return false;
  }
}

/** @param {Box} box @param {string} commit @param {string} of */
function inHistory(box, commit, of) {
  try {
    git(box.source, ['merge-base', '--is-ancestor', commit, of]);
    return true;
  } catch (error) {
    // Only status 1 means no; anything else could not tell.
    if (veld(error, 'status') === 1) return false;
    throw error;
  }
}

/** The content of a file in a commit, or undefined when it has none. @param {Box} box @param {string} commit @param {string} file */
function content(box, commit, file) {
  try {
    return git(box.source, ['show', `${commit}:${file}`]);
  } catch {
    return undefined;
  }
}

const treeOf = (/** @type {Box} */ box, /** @type {string} */ commit) =>
  git(box.source, ['rev-parse', '--verify', `${commit}^{tree}`]).trim();

/** The version in the version file of a commit, or undefined. @param {Box} box @param {string} commit */
function versionAt(box, commit) {
  try {
    return versieUit(content(box, commit, VERSIE_BESTAND) ?? '');
  } catch {
    return undefined;
  }
}

/** @param {string} dir @param {string} origin @param {number} timeoutMs @returns {Box} */
function createBox(dir, origin, timeoutMs) {
  const source = path.join(dir, 'source');
  git(dir, ['init', '-q', '--template=', source]);
  mkdirSync(path.join(source, '.git/info'), { recursive: true });
  // Above every `.gitattributes`: the bytes of the assembly go in as they are.
  writeFileSync(path.join(source, '.git/info/attributes'), '* -text -filter -ident -working-tree-encoding\n');
  return { dir, source, tree: path.join(dir, 'tree'), origin, timeoutMs };
}

const kitRemote = (/** @type {Box} */ box) => ({ url: box.origin, repository: KIT });
const MAIN_OF_KIT = '+refs/heads/main:refs/kit/main';

/** The commit of the released tag as GitHub has it, judged. @param {Box} box @param {string} tag */
function taggedCommit(box, tag) {
  fetch(box, kitRemote(box), [MAIN_OF_KIT, `+refs/tags/${tag}*:refs/kit/tags/${tag}*`]);
  const commit = commitOf(box, `refs/kit/tags/${tag}`);
  if (commit === undefined) throw refusal(`${tag} is not a tag of ${KIT} on GitHub`);
  if (!inHistory(box, commit, 'refs/kit/main')) throw refusal(`${tag} is not in the history of main`);
  return commit;
}

/** What git says for a SHA that the server does not give. */
const NOT_THERE = /not our ref|unadvertised object|no matching remote head/;

/** Fetches one commit of the kit; a SHA that GitHub does not have is left for the caller. @param {Box} box @param {string} sha */
function fetchCommit(box, sha) {
  try {
    network(box, ['fetch', '-q', '--no-tags', '--no-recurse-submodules', box.origin, sha], 'pipe');
  } catch (error) {
    // git gives one exit code for both, so its text tells them apart. It can hold credentials: never printed or kept.
    if (!NOT_THERE.test(String(veld(error, 'stderr')))) throw refusal(`cannot read ${KIT}`);
  }
}

/** Any commit of the kit on GitHub. @param {Box} box @param {string} sha */
function trialCommit(box, sha) {
  fetch(box, kitRemote(box), [MAIN_OF_KIT]);
  fetchCommit(box, sha);
  if (commitOf(box, sha) !== sha) throw refusal(`${sha} is not a commit of ${KIT} on GitHub`);
  return sha;
}

/** @param {Box} box @param {string} commit @param {string} tag */
function requireRelease(box, commit, tag) {
  const version = TAG.exec(tag)?.[1];
  const file = versionAt(box, commit) ?? 'unreadable';
  const changelog = releaseTeksten(content(box, commit, 'docs/template-changelog.md') ?? '');
  const newest = changelog.keys().next().value ?? 'unreadable';
  if (file !== version || newest !== version)
    throw refusal(
      `${tag} is not a release: TEMPLATE_VERSION is ${file}, the newest release in the changelog ${newest}`,
    );
}

/** @param {Box} box @param {string} commit @param {string} name the tag or SHA */
function requireStarter(box, commit, name) {
  if (content(box, commit, '.kit/starter.json') === undefined)
    throw refusal(`${name} has no starter; the first release with one comes after template-v0.4.0`);
}

/**
 * The assembly of `commit` by the code that runs, which must be the assembler of that commit. Its card names the tag, or
 * no tag for a trial.
 * @param {Box} box @param {string} commit @param {string} name the tag or SHA
 */
function assembleCommit(box, commit, name) {
  const file = ASSEMBLER_FILES.find((rel) => content(box, commit, rel) !== readFileSync(path.join(CODE, rel), 'utf8'));
  if (file !== undefined) {
    if (!inHistory(box, commit, 'refs/kit/main'))
      throw refusal(
        `${file} differs from ${name}, which is not on main: a trial is possible after landing; its tree alone: node scripts/kit/starter-assemble.mjs <dir> --trial in a checkout of it`,
      );
    throw refusal(
      `${file} differs from ${name}; run it in a worktree there: git fetch origin main, then git worktree add --detach <dir> ${commit}`,
    );
  }
  git(box.source, ['checkout', '-q', '--detach', commit]);
  try {
    const named = TAG.test(name) ? { tag: name } : { trial: true };
    assemble(box.tree, { repo: box.source, commit, ...named });
  } catch (error) {
    if (error instanceof AssembleError) throw refusal(`the assembly refuses: ${error.message}`);
    throw error;
  }
}

/**
 * The commit on `main` of the starter with exactly the assembly; equal input gives an equal SHA.
 * @param {Box} box @param {string} commit the kit commit @param {string} name the tag or SHA
 */
function releaseCommit(box, commit, name) {
  const env = { GIT_INDEX_FILE: path.join(box.dir, 'index') };
  const inTree = ['--git-dir', path.join(box.source, '.git'), '--work-tree', box.tree];
  git(box.tree, [...inTree, 'add', '-A', '-f', '.'], env);
  const tree = git(box.tree, [...inTree, 'write-tree'], env).trim();
  const date = git(box.source, ['show', '-s', '--format=%cI', commit]).trim();
  const who = Object.fromEntries(
    ['AUTHOR', 'COMMITTER'].flatMap((role) => [
      [`GIT_${role}_NAME`, 'kit release'],
      [`GIT_${role}_EMAIL`, 'kit-release@example.invalid'],
      [`GIT_${role}_DATE`, date],
    ]),
  );
  const args = ['commit-tree', tree, '-p', 'refs/starter/main', '-m', `chore: release ${name}`];
  return git(box.source, args, who).trim();
}

/** `main` of the starter and, when it is there, the tag. @param {Box} box @param {string} [tag] */
function fetchStarter(box, tag) {
  const tags = tag === undefined ? [] : [`+refs/tags/${tag}*:refs/starter/tags/${tag}*`];
  const remote = { url: starterUrl(box.origin), repository: STARTER };
  fetch(box, remote, ['+refs/heads/main:refs/starter/main', ...tags]);
  const main = commitOf(box, 'refs/starter/main');
  if (main === undefined) throw refusal(`cannot read ${STARTER}`);
  return main;
}

/** The paths that differ, by kind. @param {Box} box @param {string} from @param {string} to */
function changes(box, from, to) {
  const words = git(box.source, ['diff', '--no-renames', '--name-status', '-z', from, to]).split('\0');
  /** @type {{ added: string[], changed: string[], deleted: string[] }} */
  const found = { added: [], changed: [], deleted: [] };
  for (let index = 0; index + 1 < words.length; index += 2) {
    const kind = words[index] === 'A' ? found.added : words[index] === 'D' ? found.deleted : found.changed;
    kind.push(words[index + 1] ?? '');
  }
  return found;
}

/**
 * The outcome for a tag that the starter has; `at` is undefined when it is on no commit.
 * @param {Box} box @param {{ tag: string, at: string | undefined, release: string }} found
 */
function tagOutcome(box, { tag, at, release }) {
  if (at === undefined || treeOf(box, at) !== treeOf(box, release))
    throw refusal(
      `${tag} in the starter holds another tree than the assembly; a release tag never moves: make a new release`,
    );
  if (!inHistory(box, at, 'refs/starter/main'))
    throw refusal(
      `${tag} in the starter is on ${at}, which is not in the history of its main; a release tag never moves: make a new release`,
    );
  return `${tag} is released: the tag in the starter is on main (${at}) and equal to the assembly`;
}

/**
 * The outcome when nothing is left to write, undefined when the release goes to its branch.
 * @param {Box} box @param {string} tag @param {string} release the release commit
 */
function standing(box, tag, release) {
  const ref = `refs/starter/tags/${tag}`;
  if (hasRef(box, ref)) return tagOutcome(box, { tag, at: commitOf(box, ref), release });
  const main = commitOf(box, 'refs/starter/main') ?? '';
  if (treeOf(box, main) === treeOf(box, release)) {
    const link = `https://github.com/${STARTER}/releases/new?tag=${tag}&target=${main}&title=${tag}`;
    return `${tag} landed as ${main}, equal to the assembly. The owner tags it: ${link}`;
  }
  const found = versionAt(box, main);
  const wanted = TAG.exec(tag)?.[1] ?? '';
  const order = found === undefined ? 1 : vergelijkVersies(found, wanted);
  if (order > 0)
    throw refusal(`main of the starter has version ${found ?? 'unreadable'}; an older release does not go over it`);
  if (order === 0) {
    const count = Object.values(changes(box, main, release)).flat().length;
    throw refusal(
      `main of the starter has ${wanted} with another tree than the assembly (${String(count)} files); do not tag it: make a new release`,
    );
  }
  return undefined;
}

/** The commit of a branch of the starter, or undefined when it is not there. @param {string} branch */
function branchSha(branch) {
  try {
    const template = 'repos/{repo}/git/ref/heads/{branch}';
    return veld(call({ method: 'GET', template, params: { repo: STARTER, branch }, jq: '{sha: .object.sha}' }), 'sha');
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return undefined;
    throw error;
  }
}

/** Puts the release on its branch, without force, and reads it back. @param {Box} box @param {string} commit @param {string} branch */
function pushBranch(box, commit, branch) {
  const another = `${branch} in the starter is another commit; the owner closes its PR and deletes the branch, then run this again`;
  const found = branchSha(branch);
  if (found === commit) return;
  if (found !== undefined) throw refusal(another);
  try {
    const flags = ['-q', '--no-follow-tags', '--no-recurse-submodules'];
    network(box, ['push', ...flags, starterUrl(box.origin), `${commit}:refs/heads/${branch}`]);
  } catch {
    throw refusal(`the push of ${branch} failed`);
  }
  const pushed = branchSha(branch);
  if (pushed === undefined) throw refusal(`${branch} is pushed but cannot be read back yet; run this again`);
  if (pushed !== commit) throw refusal(another);
}

/** @param {unknown} pull @returns {string} the output line */
function prLine(pull) {
  const [number, url] = [veld(pull, 'number'), veld(pull, 'html_url')];
  if (typeof number !== 'number' || typeof url !== 'string') throw new TypeError('no PR in the answer');
  return `PR #${String(number)} ${url}`;
}

/** The open PR of the branch, else a new one. @param {string} tag @param {() => string} text the PR text */
function pullRequest(tag, text) {
  const branch = `release/${tag}`;
  const template = 'repos/{repo}/pulls';
  const params = { repo: STARTER };
  const query = { head: `${STARTER.split('/')[0] ?? ''}:${branch}`, base: 'main', state: 'open' };
  const open = call({ method: 'GET', template, params, query, jq: '[.[] | {number, html_url}]' });
  if (!Array.isArray(open)) throw new TypeError('no list of PRs');
  if (open.length > 0) return prLine(open[0]);
  const body = { title: `chore: release ${tag}`, body: text(), head: branch, base: 'main' };
  return prLine(call({ method: 'POST', template, params, body, jq: '{number, html_url}' }));
}

/** @param {Box} box @param {string} tag */
function releaseTag(box, tag) {
  const commit = taggedCommit(box, tag);
  requireStarter(box, commit, tag);
  requireRelease(box, commit, tag);
  assembleCommit(box, commit, tag);
  const main = fetchStarter(box, tag);
  const release = releaseCommit(box, commit, tag);
  const done = standing(box, tag, release);
  if (done !== undefined) return done;
  pushBranch(box, release, `release/${tag}`);
  const changelog = releaseTeksten(content(box, commit, 'docs/template-changelog.md') ?? '');
  const notes = changelog.get(TAG.exec(tag)?.[1] ?? '') ?? '';
  return pullRequest(tag, () => prText({ tag, sha: commit, notes, ...changes(box, main, release) }));
}

/** @param {Box} box @param {string} sha */
function trial(box, sha) {
  const commit = trialCommit(box, sha);
  requireStarter(box, commit, sha);
  assembleCommit(box, commit, sha);
  const main = fetchStarter(box);
  const release = releaseCommit(box, sha, sha);
  const { added, changed, deleted } = changes(box, main, release);
  const diff = path.join(box.dir, 'release.diff');
  git(box.source, ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', `--output=${diff}`, main, release]);
  const counts = `${String(added.length)} added, ${String(changed.length)} changed, ${String(deleted.length)} deleted`;
  return `trial of ${sha}: ${counts} against the starter; tree ${box.tree}, diff ${diff}`;
}

/** Removes the temporary directory. A failure here never replaces the result. @param {string} dir */
function drop(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // It stays in the temporary directory of the system.
  }
}

/** @param {readonly string[]} args @param {{ timeoutMs?: number }} [options] per network call @returns {string} the output line */
export function release(args, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const request = parse(args);
  const origin = kitOrigin();
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-release-'));
  let keep = false;
  try {
    const box = createBox(dir, origin, timeoutMs);
    if ('tag' in request) return releaseTag(box, request.tag);
    const line = trial(box, request.trial);
    keep = true;
    return line;
  } finally {
    if (!keep) drop(dir);
  }
}

if (import.meta.main) run(SCRIPT, () => release(process.argv.slice(2)));
