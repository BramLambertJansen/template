// The birth card of an app, `.kit/owned.json` (spec app-knows-its-kit): which kit release it is made from and the hash of every
// file it got. The assembler writes it. Only `node:` modules, so the check in an app can use it too.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const STARTER = 'BramLambertJansen/app-starter';
export const CARD = '.kit/owned.json';
export const CLASSES_FILE = '.kit/classes.json';
// Class generated, because the kit makes it with a command, but equal in every app: the card holds it as a kit file.
const CORE_SCHEMA = 'src/core/api/db/schema.ts';
const TAG = /^template-v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/;
const SHA = /^[0-9a-f]{40}$/;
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
 * The text of the card.
 * @param {Release} release @param {ReadonlyMap<string, string>} values @param {ReadonlyMap<string, FileClass>} classes
 * @returns {string}
 */
export function cardText(release, values, classes) {
  const files = byPath(values);
  const kit = files.filter(([file]) => classes.get(file) === 'kit' || file === CORE_SCHEMA);
  const seed = files.filter(([file]) => classes.get(file) === 'seed');
  return jsonText({
    $comment: CARD_COMMENT,
    starter: STARTER,
    kit: kitRepository(),
    tag: release.tag,
    commit: release.commit,
    releaseHash: releaseHash(values),
    kitFiles: Object.fromEntries(kit),
    seedFiles: Object.fromEntries(seed),
  });
}
