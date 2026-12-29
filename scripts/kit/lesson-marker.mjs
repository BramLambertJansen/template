// A workaround in app code for a problem of the kit carries a marker in one fixed form, so that a later kit update can
// list which workarounds may go (spec kit-lesson-marker, "The form"). Part of `lint` in an app; only `node:` modules and
// kit-card.mjs. Every file of the app that git tracks is read from the worktree; the files of the kit are not.
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { CLASSES_FILE, entriesOf, gitBytes, objectIn, shown } from './kit-card.mjs';

/** @typedef {{ line: number, lesson: number | 'to-file' | null, problem: 'form' | 'second' | null }} Marker */

// ---------------------------------------------------------------------------------------------------------------
// The reader. Every pattern but WORD is sticky and the run of spaces after a word is read once, so a line costs time in
// its length only.

// The word on its own: nothing that makes it part of a longer name stands before it.
const WORD = /(?<![\p{L}\p{N}_.])(?<![\p{L}\p{N}_]--?)kit(?:-lesson|[ _]?lesson)s?/giu;
const STRICT_WORD = 'kit-lesson';
const SPACES = / */y;
// The values that both words know; the strict word knows a bare number and `to file` as well.
const COMMON = '#\\d|(?:to-file|to_file|tofile)(?![\\p{L}\\p{N}_-])|https?:|[a-z0-9][a-z0-9-]*/[a-z0-9._-]+#\\d';
const LOOSE_VALUE = new RegExp(COMMON, 'iuy');
const STRICT_VALUE = new RegExp(`${COMMON}|\\d|to file(?![\\p{L}\\p{N}_-])`, 'iuy');
const RIGHT = /kit-lesson: (?:#([1-9]\d{0,9})|to-file)(?=$|\s|\*\/|-->|["'`)])/y;

/** @param {RegExp} sticky @param {string} line @param {number} at */
function matchAt(sticky, line, at) {
  sticky.lastIndex = at;
  return sticky.exec(line);
}

/** The position after the spaces that start at `at`. @param {string} line @param {number} at */
const afterSpaces = (line, at) => at + (matchAt(SPACES, line, at)?.[0].length ?? 0);

/**
 * Whether the word that ends at `end` is followed by a separator and a value that make it an attempt.
 * @param {string} line @param {number} end @param {boolean} strict
 */
function isAttempt(line, end, strict) {
  const at = afterSpaces(line, end);
  const sign = line[at];
  if (sign === ':' && strict) return true;
  const value = strict ? STRICT_VALUE : LOOSE_VALUE;
  if (sign === '=' || sign === ':') return matchAt(value, line, afterSpaces(line, at + 1)) !== null;
  if (!strict || (at === end && sign !== '#')) return false;
  return matchAt(value, line, at) !== null;
}

/** The lesson of the right form at `at`, or null. @param {string} line @param {number} at */
function lessonAt(line, at) {
  const right = matchAt(RIGHT, line, at);
  if (right === null) return null;
  return right[1] === undefined ? 'to-file' : Number(right[1]);
}

/** The attempts of one line. @param {string} text @param {number} line @returns {Marker[]} */
function markersOfLine(text, line) {
  /** @type {Marker[]} */
  const found = [];
  for (const { 0: word, index } of text.matchAll(WORD)) {
    if (!isAttempt(text, index + word.length, word.toLowerCase() === STRICT_WORD)) continue;
    const lesson = lessonAt(text, index);
    const second = found.length > 0 ? 'second' : null;
    found.push({ line, lesson, problem: lesson === null ? 'form' : second });
  }
  return found;
}

/** Every attempt at a marker, in the order of the text. @param {string} text @returns {Marker[]} */
export function markersIn(text) {
  return text.split(/\r\n|\r|\n/).flatMap((line, at) => markersOfLine(line, at + 1));
}

// ---------------------------------------------------------------------------------------------------------------
// The command.

const NAME = 'lesson-marker';
const CLASSES = new Set(['kit', 'seed', 'merged', 'generated']);
const NOT_OF_THE_APP = new Set(['kit', 'generated']);
// A symbolic link and a submodule: neither is followed.
const NOT_FOLLOWED = new Set(['120000', '160000']);
const BINARY_PROBE = 8000;
const PROBLEMS = {
  form: 'not a marker in its fixed form. Write "kit-lesson: #<nr>" with the number of the lesson in the kit, or "kit-lesson: to-file" while there is none: small letters, one space, and a space or the end of the line behind it.',
  second: 'a second marker on one line. Give each lesson a line of its own.',
};
const UNFINISHED =
  'the check could not finish, so nothing is proven: git, .kit/classes.json or a tracked file cannot be read. Run it in the checkout of the app; .kit/classes.json must be as it is on main.';
/** @param {string} file */
const unreadable = (file) =>
  `the check could not finish, so nothing is proven: a tracked file is there but cannot be read here as a regular file. When a sandbox hides it, ask the user to run "pnpm lint" outside that sandbox; when something else took its place, restore it. Never skip the hook. File: ${shown(file)}`;

/** A tracked file that is there but was not read. It holds the tracked path only, never what the system said. */
class UnreadFile extends Error {
  /** @param {string} file */
  constructor(file) {
    super('a tracked file cannot be read');
    this.file = file;
  }
}

/** Git only from an absolute folder outside `node_modules`; with none left `PATH` goes, as an empty one searches here. */
function cleanPath() {
  const kept = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry) && !entry.split(/[/\\]/).includes('node_modules'));
  if (kept.length === 0) delete process.env['PATH'];
  else process.env['PATH'] = kept.join(path.delimiter);
}

/**
 * Every tracked path once, also during a merge, in the order of git, with whether it is one that is not followed.
 * @param {string} root @returns {Map<string, boolean>}
 */
function trackedFiles(root) {
  const bytes = gitBytes(['-C', root, 'ls-files', '--stage', '-z']);
  const files = new Map();
  for (const entry of new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\0')) {
    if (entry === '') continue;
    const file = entry.slice(entry.indexOf('\t') + 1);
    files.set(file, files.get(file) === true || NOT_FOLLOWED.has(entry.slice(0, entry.indexOf(' '))));
  }
  return files;
}

/** A link is not followed, and a pipe in the place of a file does not keep the open waiting for a writer. */
const OPEN = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
// The path is gone, or it is a link.
const PASSED_OVER = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

/** The descriptor of a tracked file; null when it is gone or a link. @param {string} full */
function opened(full) {
  try {
    return openSync(full, OPEN);
  } catch (error) {
    if (error instanceof Error && 'code' in error && PASSED_OVER.has(String(error.code))) return null;
    throw error;
  }
}

/** The bytes of a file, judged and read through one descriptor; null when it is gone or a link. @param {string} full */
function bytesOf(full) {
  const file = opened(full);
  if (file === null) return null;
  try {
    if (!fstatSync(file).isFile()) throw new Error('not a regular file');
    return readFileSync(file);
  } finally {
    closeSync(file);
  }
}

/** The bytes of a tracked file; a failure names that file. @param {string} root @param {string} file */
function contentOf(root, file) {
  try {
    return bytesOf(path.join(root, file));
  } catch {
    throw new UnreadFile(file);
  }
}

/** The classes of the files of the release. @param {string} root @param {ReadonlyMap<string, boolean>} files */
function classesOf(root, files) {
  const bytes = files.get(CLASSES_FILE) === false ? contentOf(root, CLASSES_FILE) : null;
  const classes = entriesOf(objectIn(bytes?.toString('utf8') ?? '')?.get('classes'));
  if (classes === null || ![...classes.values()].every((one) => typeof one === 'string' && CLASSES.has(one))) {
    throw new Error('no class file');
  }
  return classes;
}

/** The number of files read and of markers in them, and a line per marker that is wrong. @param {string} root */
function judge(root) {
  const files = trackedFiles(root);
  const classes = classesOf(root, files);
  const result = { files: 0, markers: 0, wrong: /** @type {string[]} */ ([]) };
  for (const [file, notFollowed] of files) {
    if (notFollowed || NOT_OF_THE_APP.has(String(classes.get(file))) || /\.md$/i.test(file)) continue;
    const bytes = contentOf(root, file);
    if (bytes === null || bytes.subarray(0, BINARY_PROBE).includes(0)) continue;
    result.files += 1;
    for (const { line, problem } of markersIn(bytes.toString('utf8'))) {
      result.markers += 1;
      if (problem !== null) result.wrong.push(`${shown(file)}:${String(line)}: ${PROBLEMS[problem]}`);
    }
  }
  return result;
}

/** Red: the lines on stderr and exit 1. @param {readonly string[]} lines */
function refuse(lines) {
  process.stderr.write(lines.map((line) => `${NAME}: ${line}\n`).join(''));
  process.exitCode = 1;
}

function main() {
  try {
    cleanPath();
    const { files, markers, wrong } = judge(path.join(import.meta.dirname, '../..'));
    if (wrong.length > 0) refuse(wrong);
    else process.stdout.write(`${NAME}: ${String(markers)} markers in ${String(files)} files, each in its form.\n`);
  } catch (error) {
    // Whatever failed, nothing is proven; what it said may name text of the PR.
    refuse([error instanceof UnreadFile ? unreadable(error.file) : UNFINISHED]);
  }
}

if (import.meta.main) main();
