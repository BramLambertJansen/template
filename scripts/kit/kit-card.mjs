// The birth card of an app, `.kit/owned.json` (spec app-knows-its-kit): which kit release it is made from and the hash of every
// file it got. The assembler writes it. Only `node:` modules, so the check in an app can use it too: what check-kit.mjs and
// kit-compare.mjs (spec check-kit) both need, reading git and writing their text, is here as well.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const STARTER = 'BramLambertJansen/app-starter';
export const CARD = '.kit/owned.json';
export const CLASSES_FILE = '.kit/classes.json';
// Class generated, because the kit makes it with a command, but equal in every app: the card holds it as a kit file.
export const CORE_SCHEMA = 'src/core/api/db/schema.ts';
export const TAG = /^template-v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/;
export const SHA = /^[0-9a-f]{40}$/;
const CARD_COMMENT =
  'Birth card of this app: the kit release it is made from. The kit writes it, nobody edits it by hand. kitFiles are the files of the kit, seedFiles what the files of the app were at birth. A value is the SHA-256 of the bytes, with +x for an executable file.';
const CLASSES_COMMENT =
  "Whose each file of this release is, by its path in the app: kit (replaced by an update), seed (the app's from birth), merged (the kit's, except entries that the app adds to the lists in appMayAdd), generated (made again by its own command). The kit writes it, nobody edits it by hand. owned.json has no class.";

/** @typedef {'kit' | 'seed' | 'merged' | 'generated'} FileClass */
/** Who names the release: a tag with its commit, or a trial. @typedef {{ tag: string | null, commit: string | null }} Release */

/**
 * The repository of the kit: `template.repository` in the gates of the code that runs. Read at the call, so an app can
 * import this module without that file.
 * @returns {string}
 */
export function kitRepository() {
  const file = path.join(import.meta.dirname, '../../.claude/gates.json');
  /** @type {unknown} */
  const gates = JSON.parse(readFileSync(file, 'utf8'));
  const template = typeof gates === 'object' && gates !== null && 'template' in gates ? gates.template : null;
  const repository =
    typeof template === 'object' && template !== null && 'repository' in template ? template.repository : null;
  if (typeof repository !== 'string' || repository === '') {
    throw new Error(`${file}: "template.repository" must be a non-empty text`);
  }
  return repository;
}

/** A release that is not named as it should be; the assembler passes its message on. */
export class ReleaseError extends Error {}

/**
 * The release that a caller names, checked; anything else is a ReleaseError. The order of the checks is that of the spec.
 * @param {{ tag?: string | undefined, commit?: string | undefined, trial?: boolean | undefined }} options
 * @returns {Release}
 */
export function namedRelease({ tag, commit, trial }) {
  if (trial === true && tag !== undefined) {
    throw new ReleaseError('a release and a trial exclude each other: give --tag with --commit, or --trial');
  }
  if (trial !== true && tag === undefined) {
    throw new ReleaseError(
      'no release named: give --tag template-v<x.y.z> with --commit <40-character SHA>, or --trial for a test or a trial',
    );
  }
  if (tag !== undefined && !TAG.test(tag)) throw new ReleaseError(`"${tag}" is not a release tag (template-v<x.y.z>)`);
  if (tag !== undefined && commit === undefined) {
    throw new ReleaseError('--tag needs --commit: the kit commit of that tag');
  }
  if (commit !== undefined && !SHA.test(commit)) {
    throw new ReleaseError(`"${commit}" is not a commit SHA of 40 characters`);
  }
  return { tag: tag ?? null, commit: commit ?? null };
}

/** @param {string | Uint8Array} data */
const sha256 = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`;

/** The value of a file: `sha256:<hex>`, with `+x` when it is executable. @param {Uint8Array} bytes @param {boolean} executable @returns {string} */
export function fileValue(bytes, executable) {
  return `${sha256(bytes)}${executable ? '+x' : ''}`;
}

/** The entries of a map in the order of `.sort()`, never by locale. @template T @param {ReadonlyMap<string, T>} map */
function byPath(map) {
  return [...map.keys()].sort().flatMap((key) => {
    const value = map.get(key);
    return value === undefined ? [] : [/** @type {const} */ ([key, value])];
  });
}

/** The hash over every released file but the card. @param {ReadonlyMap<string, string>} values path to value @returns {string} */
export function releaseHash(values) {
  return sha256(
    byPath(values)
      .map(([file, value]) => `${file}\0${value}\n`)
      .join(''),
  );
}

/** @param {unknown} data */
const jsonText = (data) => `${JSON.stringify(data, null, 2)}\n`;

/**
 * The text of `.kit/classes.json`.
 * @param {ReadonlyMap<string, FileClass>} classes @param {ReadonlyMap<string, readonly string[]>} appMayAdd
 * @returns {string}
 */
export function classesText(classes, appMayAdd) {
  // Objects, not arrays: Prettier rewrites a short array that JSON.stringify puts on more lines.
  const lists = byPath(appMayAdd).map(([file, names]) => [file, Object.fromEntries(names.map((name) => [name, true]))]);
  return jsonText({
    $comment: CLASSES_COMMENT,
    classes: Object.fromEntries(byPath(classes)),
    appMayAdd: Object.fromEntries(lists),
  });
}

/**
 * The text of the card. The caller names the starter and the kit: an app has no gates to read them from.
 * @param {Release & { starter: string, kit: string }} release
 * @param {ReadonlyMap<string, string>} values @param {ReadonlyMap<string, FileClass>} classes
 * @returns {string}
 */
export function cardText(release, values, classes) {
  const files = byPath(values);
  const kit = files.filter(([file]) => classes.get(file) === 'kit' || file === CORE_SCHEMA);
  const seed = files.filter(([file]) => classes.get(file) === 'seed');
  return jsonText({
    $comment: CARD_COMMENT,
    starter: release.starter,
    kit: release.kit,
    tag: release.tag,
    commit: release.commit,
    releaseHash: releaseHash(values),
    kitFiles: Object.fromEntries(kit),
    seedFiles: Object.fromEntries(seed),
  });
}

/** The entries of a JSON object, or null for any other value. @param {unknown} value @returns {Map<string, unknown> | null} */
export function entriesOf(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return new Map(Object.entries(value));
}

/** The entries of the JSON object that a text holds, or null. @param {string} text */
export function objectIn(text) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(text);
    return entriesOf(value);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

// Git that only reads and writes objects: no hook, configuration or `GIT_*` variable of the caller, and no attribute file of
// the machine. merge-tree still reads `.gitattributes` of the working directory, which in the check is the checkout of `main`.
const LOCAL_CONFIG = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.attributesFile=/dev/null'].flatMap(
  (setting) => ['-c', setting],
);
const GIT_BUFFER = 512 * 1024 * 1024;

/**
 * The output of one local git call; a failure throws and what git said is dropped.
 * @param {readonly string[]} args @param {string | Buffer} [input]
 * @param {NodeJS.ProcessEnv} [more] variables for this call beside those of every call
 */
export function gitBytes(args, input = '', more = {}) {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  return execFileSync('git', [...LOCAL_CONFIG, ...args], {
    env: {
      ...Object.fromEntries(inherited),
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_GRAFT_FILE: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      // No protocol: in a partial clone git would fetch a missing object with the settings of the app.
      GIT_ALLOW_PROTOCOL: '',
      ...more,
    },
    input,
    stdio: ['pipe', 'pipe', 'ignore'],
    maxBuffer: GIT_BUFFER,
  });
}

/** @typedef {{ mode: string, oid: string }} TreeEntry */

/**
 * The entries of a commit or tree by path: every file, symlink and submodule, or only what stands at `only`.
 * @param {string} gitDir @param {string} treeish @param {string} [only]
 * @returns {Map<string, TreeEntry>}
 */
export function treeEntries(gitDir, treeish, only) {
  const what = only === undefined ? ['-r', treeish] : [treeish, '--', only];
  const output = gitBytes(['--git-dir', gitDir, 'ls-tree', '-z', '--full-tree', ...what]).toString('utf8');
  return new Map(
    output
      .split('\0')
      .filter((line) => line !== '')
      .map((line) => {
        const tab = line.indexOf('\t');
        const [mode = '', , oid = ''] = line.slice(0, tab).split(' ');
        return [line.slice(tab + 1), { mode, oid }];
      }),
  );
}

/** Whether an entry is a file, not a symlink, submodule or folder. @param {TreeEntry} entry */
export const isFile = ({ mode }) => mode === '100644' || mode === '100755';

/** The bytes of blobs, in the order of `oids`. @param {string} gitDir @param {readonly string[]} oids @returns {Buffer[]} */
export function blobs(gitDir, oids) {
  const output = gitBytes(['--git-dir', gitDir, 'cat-file', '--batch'], oids.map((oid) => `${oid}\n`).join(''));
  let offset = 0;
  return oids.map((oid) => {
    const end = output.indexOf('\n', offset);
    const [, type, size] = output.subarray(offset, end).toString().split(' ');
    if (type !== 'blob') throw new Error(`${oid} is no blob`);
    offset = end + Number(size) + 2;
    return output.subarray(end + 1, end + 1 + Number(size));
  });
}

/**
 * The value of every file of a commit but the card, from git. Every entry must be a file.
 * @param {string} gitDir @param {ReadonlyMap<string, TreeEntry>} entries @returns {Map<string, string>}
 */
export function releasedValues(gitDir, entries) {
  const released = [...entries].filter(([file]) => file !== CARD);
  const bytes = blobs(
    gitDir,
    released.map(([, entry]) => entry.oid),
  );
  return new Map(
    released.map(([file, { mode }], at) => [file, fileValue(bytes[at] ?? Buffer.alloc(0), mode === '100755')]),
  );
}

/** The text of one blob. @param {string} gitDir @param {string} oid */
export const blobText = (gitDir, oid) => blobs(gitDir, [oid]).join('');

const PATH_LIMIT = 200;

/** A character as `\u{…}`. @param {string} one */
const codePoint = (one) => `\\u{${(one.codePointAt(0) ?? 0).toString(16)}}`;

/** The runner reads `##[` anywhere in a line. @param {string} text */
const noCommand = (text) => text.replaceAll('##[', '#\\u{23}[');

/** A path or key from the PR, made safe for a line of the log. @param {string} raw */
export function shown(raw) {
  const characters = [...raw];
  const escaped = noCommand(
    characters
      .slice(0, PATH_LIMIT)
      .join('')
      .replace(/[^ -~]/gu, codePoint),
  );
  return characters.length > PATH_LIMIT ? `${escaped}…` : escaped;
}

/** A text that may hold more than a path, on one line of the log and never cut (spec kit-script-input). @param {string} text */
export function oneLine(text) {
  return noCommand(text.replace(/[\p{Cc}\u2028\u2029]/gu, codePoint));
}

/**
 * What check:kit prints: the lines for the log, then the same text once as an annotation, which may be shorter.
 * @param {'notice' | 'error'} level @param {readonly string[]} lines @param {readonly string[]} [annotated]
 */
export function checkText(level, lines, annotated = lines) {
  const message = annotated.join('\n').replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  return `${lines.join('\n')}\n::${level} title=check%3Akit::${message}\n`;
}

/**
 * What is wrong with the entry at the place of a file of the kit, in the words of both checks, or null.
 * @param {TreeEntry | undefined} wanted @param {TreeEntry | undefined} found
 * @returns {string | null}
 */
export function entryProblem(wanted, found) {
  if (found === undefined) return 'missing';
  if (found.mode === '120000') return 'is a symlink';
  if (found.mode === '160000') return 'is a submodule';
  if (found.oid !== wanted?.oid) return 'edited';
  return found.mode === wanted.mode ? null : 'the executable bit changed';
}

/**
 * The lines per difference between the tree that a repository must have and the one it has, in the order of their paths,
 * each path made safe for the log (spec check-kit-starter, "Edge cases").
 * @param {ReadonlyMap<string, TreeEntry>} wanted the entries of treeEntries() of the assembly
 * @param {ReadonlyMap<string, TreeEntry>} found those of the result of the PR
 * @returns {string[]} empty when the two are equal
 */
export function treeLines(wanted, found) {
  return [...new Set([...wanted.keys(), ...found.keys()])].sort().flatMap((file) => {
    const [want, have] = [wanted.get(file), found.get(file)];
    if (want?.mode === have?.mode && want?.oid === have?.oid) return [];
    const problem = want === undefined ? 'is not from the kit' : entryProblem(want, have);
    return problem === null ? [] : [`${shown(file)}: ${problem}`];
  });
}

const ANNOTATED = 20;

/**
 * The output of a red check. The annotation names only the first differences.
 * @param {readonly string[]} differences @param {string} tag the kit release compared with
 * @param {readonly string[]} after the lines below the list
 */
export function redText(differences, tag, after) {
  const head = `check:kit: ${String(differences.length)} differences from kit release ${tag}`;
  const lines = differences.map((difference) => `- ${difference}`);
  const more = lines.length - ANNOTATED;
  const short = more > 0 ? [...lines.slice(0, ANNOTATED), `and ${String(more)} more, see the log`] : lines;
  return checkText('error', [head, ...lines, ...after], [head, ...short, ...after]);
}
