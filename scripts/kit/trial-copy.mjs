// `node scripts/kit/trial-copy.mjs <copy> <commit> [--keep <path>]...`: makes the copy a skill trial runs on
// (spec skill-trial, "How a run goes"). One unsigned first commit, without what holds the answer of a task.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WITHOUT_BIN } from './github-evidence.mjs';
import { Refusal } from './github-rest.mjs';
import { fieldOf } from './field.mjs';

const SCRIPT = 'trial-copy';
const USAGE = 'usage: node scripts/kit/trial-copy.mjs <copy> <commit> [--keep <path>]...';
const SPECS = 'docs/template/specs';
// The copy is thrown away, so it has a made-up author.
const AUTHOR = {
  GIT_AUTHOR_NAME: SCRIPT,
  GIT_AUTHOR_EMAIL: 'trial-copy@example.invalid',
  GIT_COMMITTER_NAME: SCRIPT,
  GIT_COMMITTER_EMAIL: 'trial-copy@example.invalid',
};

// No hooks, fsmonitor, line-end conversion, attributes file or signing.
const CONFIG = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.autocrlf=false',
  'core.attributesFile=/dev/null',
  'commit.gpgSign=false',
].flatMap((setting) => ['-c', setting]);

/** @typedef {{ copy: string, commit: string, keep: string[] }} Request */

const refusal = (/** @type {string} */ line) => new Refusal(`${SCRIPT}: ${line}`);
const nulSeparated = (/** @type {string} */ output) => output.split('\0').filter((part) => part !== '');

/**
 * `git` in `dir` without the `GIT_*` variables, global or system config of the caller, and blind to `refs/replace`.
 * Its stderr is kept on the error.
 * @param {string} dir @param {readonly string[]} args
 */
function git(dir, args, env = {}) {
  const inherited = Object.entries(WITHOUT_BIN).filter(([name]) => !name.startsWith('GIT_'));
  return execFileSync('git', [...CONFIG, ...args], {
    cwd: dir,
    env: {
      ...Object.fromEntries(inherited),
      LC_ALL: 'C',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_GRAFT_FILE: '/dev/null',
      ...env,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The first line of stderr that says what is wrong, otherwise the first line there is. @param {unknown} error */
function errorLine(error) {
  // `message` is not an enumerable key, so `field` does not see it.
  const message = error instanceof Error ? error.message : '';
  const lines = String(fieldOf(error, 'stderr') || message)
    .trim()
    .split('\n');
  return lines.find((line) => /^(fatal|error):/.test(line)) ?? lines[0] ?? '';
}

/**
 * Runs one step; a failure is a refusal that names the step and its error.
 * @template T @param {string} step @param {() => T} action @returns {T}
 */
function attempt(step, action, after = '') {
  try {
    return action();
  } catch (error) {
    throw refusal(`${step} failed: ${errorLine(error)}${after}`);
  }
}

/** @param {readonly string[]} args @returns {Request} */
function parse(args) {
  const [copy, commit, ...rest] = args;
  const paired = rest.length % 2 === 0 && rest.every((word, index) => index % 2 === 1 || word === '--keep');
  if (!copy || !commit || !paired) throw refusal(USAGE);
  return { copy: path.resolve(copy), commit, keep: rest.filter((_word, index) => index % 2 === 1) };
}

/** The SHA of a commit name; a name that starts with a dash is never read as an option. @param {string} root @param {string} name */
function commitOf(root, name) {
  try {
    return git(root, ['rev-parse', '--verify', '-q', '--end-of-options', `${name}^{commit}`]).trim();
  } catch {
    throw refusal(`unknown commit ${name}`);
  }
}

/** Refuses a folder that is there, or that lies in a git repository. @param {string} copy */
function checkNew(copy) {
  // A parent that is a file makes this throw, before the folder is made.
  const found = attempt('making the folder', () => lstatSync(copy, { throwIfNoEntry: false }));
  if (found) throw refusal(`${copy} already exists`);
  let parent = path.dirname(copy);
  while (!existsSync(parent)) parent = path.dirname(parent);
  try {
    git(parent, ['rev-parse', '--git-dir']);
  } catch {
    return;
  }
  throw refusal(`${copy} is inside a git repository`);
}

/** The specs that hold trials at the commit. @param {string} root @param {string} sha */
function trialSpecs(root, sha) {
  const patterns = ['--all-match', '-e', 'plugins/evals/', '-e', 'trial'];
  try {
    const found = git(root, ['grep', '-z', '-l', '-i', '-F', ...patterns, sha, '--', SPECS]);
    return nulSeparated(found).map((name) => name.slice(sha.length + 1));
  } catch (error) {
    // Status 1 is no match.
    if (fieldOf(error, 'status') === 1) return [];
    throw error;
  }
}

/**
 * What the copy leaves out: the roots that the commit has, and every file below them. The table of `intake.md`
 * holds trials without naming their folder.
 * @param {string} root @param {string} sha
 */
function leftOut(root, sha) {
  const wanted = new Set(['plugins/evals', 'docs/plans', ...trialSpecs(root, sha), `${SPECS}/intake.md`]);
  const tracked = nulSeparated(git(root, ['ls-tree', '-r', '-z', '--name-only', sha]));
  const below = (/** @type {string} */ name, /** @type {string} */ top) => name === top || name.startsWith(`${top}/`);
  const roots = [...wanted].filter((top) => tracked.some((name) => below(name, top)));
  return { roots, files: tracked.filter((name) => roots.some((top) => below(name, top))) };
}

/**
 * Unpacks the commit in the new folder: first all but the left-out roots, then the kept files.
 * @param {{ root: string, sha: string, copy: string }} at @param {string[]} roots @param {readonly string[]} keep
 */
function unpack({ root, sha, copy }, roots, keep) {
  const temporary = mkdtempSync(path.join(tmpdir(), `${SCRIPT}-`));
  const archive = path.join(temporary, 'copy.tar');
  const selections = [['.', ...roots.map((name) => `:(exclude,literal)${name}`)]];
  if (keep.length > 0) selections.push(keep.map((name) => `:(literal)${name}`));
  try {
    for (const selection of selections) {
      git(root, ['archive', '-o', archive, sha, '--', ...selection]);
      execFileSync('tar', ['-xf', archive, '-C', copy], {
        env: WITHOUT_BIN,
        encoding: 'utf8',
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/** One first commit that holds the bytes as unpacked, also of an ignored file. @param {string} copy */
function firstCommit(copy) {
  git(copy, ['init', '-q', '--template=']);
  const attributes = path.join(copy, '.git/info/attributes');
  mkdirSync(path.dirname(attributes), { recursive: true });
  writeFileSync(attributes, '* -text -filter -ident -working-tree-encoding\n');
  git(copy, ['add', '-A', '-f']);
  git(copy, ['commit', '-q', '-m', 'start state'], AUTHOR);
  rmSync(attributes);
}

/** One line per name below its heading. @param {string} heading @param {readonly string[]} names */
const listed = (heading, names) => [heading, ...names.map((name) => `  ${name}`)];

/** @param {readonly string[]} args @returns {string[]} the output lines */
function trialCopy(args) {
  const { copy, commit, keep } = parse(args);
  const root = attempt('reading the repository', () => git(process.cwd(), ['rev-parse', '--show-toplevel'])).trim();
  const sha = commitOf(root, commit);
  checkNew(copy);
  const left = attempt('listing the left-out files', () => leftOut(root, sha));
  const stray = keep.find((name) => !left.files.includes(name));
  if (stray !== undefined) throw refusal(`--keep ${stray} is not a left-out file`);
  attempt('making the folder', () => mkdirSync(copy, { recursive: true }));
  const unfinished = `; the unfinished copy is in ${copy}`;
  attempt('unpacking', () => unpack({ root, sha, copy }, left.roots, keep), unfinished);
  attempt('committing', () => firstCommit(copy), unfinished);
  const leftLines = left.roots.length > 0 ? listed('left out:', left.roots) : ['left out: nothing'];
  return [`${SCRIPT}: ${copy} holds ${sha}`, ...leftLines, ...(keep.length > 0 ? listed('kept:', keep) : [])];
}

/** A line without control characters. Never cut, unlike `run()` of the GitHub scripts: paths are long. */
const printable = (/** @type {string} */ line) => `${line.replace(/\p{Cc}/gu, '?')}\n`;

/** Exit 0 with the lines, 1 on a refusal, 2 on an unexpected error. */
function main() {
  try {
    process.stdout.write(trialCopy(process.argv.slice(2)).map(printable).join(''));
  } catch (error) {
    const unexpected = `${SCRIPT}: failed (${error instanceof Error ? error.name : 'unknown'})`;
    process.stderr.write(printable(error instanceof Refusal ? error.message : unexpected));
    process.exitCode = error instanceof Refusal ? 1 : 2;
  }
}

if (import.meta.main) main();
