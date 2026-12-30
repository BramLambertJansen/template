// template:release (spec template-release, ADR 0094): joins the changelog fragments in docs/template-changelog.d/ into
// a release section directly under the [Unreleased] block of docs/template-changelog.md, sets TEMPLATE_VERSION to the new
// version and removes the processed fragments. Only in the template (`maintenance` in .claude/gates.json). The script
// does not commit, push or tag: the main session makes the release PR, the owner tags the squash commit as `template-vx.y.z`.
// Usage: `pnpm template:release <x.y.z> [--date YYYY-MM-DD]`. On an error: exit 1 and no file changed.
//
// This file is also the one parser of release headings (`releasesFrom`) and of fragments (`fragmentError`, `readFragment`)
// for check-docs and check:docs-drift. Importing does nothing; the CLI runs only when the script itself
// is called.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fieldOf } from './field.mjs';
import { knownFlags } from './flags.mjs';
import { gatesFrom, maintenanceOf } from '../../rails/hooks/lib/path-table.mjs';

export const CHANGELOG = 'docs/template-changelog.md';
export const FRAGMENT_MAP = 'docs/template-changelog.d';
export const VERSION_FILE = 'src/core/shared/template-version.ts';
export const UPDATE_HEADING = '### When updating';
const GATES = '.claude/gates.json';
const README = 'README.md';
export const FRAGMENT_NAME = /^[a-z0-9][a-z0-9-]*\.md$/;
const RELEASE_HEADING = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const VERSION_LINE = /(export const TEMPLATE_VERSION = ')([^']*)(')/;
const PREPARATION = new RegExp(`^---\\nkind:[ \\t]*([^\\n]*)\\n---(?:\\n|$)`);
/** The kinds of a fragment with their subheading in a release, in the fixed order. */
const KINDS = new Map([
  ['added', '### Added'],
  ['changed', '### Changed'],
  ['fixed', '### Fixed'],
  ['removed', '### Removed'],
  ['documentation', '### Documentation'],
]);
/** @typedef {{ version: string, date: string, notes: string[] }} Release */
/** @typedef {{ kind: string, items: string[], notes: string[] }} Fragment `items` and `notes`: the lines of each list item. */
/** @typedef {{ name: string, fragment: Fragment }} NamedFragment */

/**
 * The list items in a block of lines, each as text without `- `; an indented continuation line belongs to the same item.
 * @param {readonly string[]} lines
 * @returns {string[]}
 */
function listItems(lines) {
  /** @type {string[]} */
  const items = [];
  for (const line of lines) {
    if (line.startsWith('- ')) items.push(line.slice(2).trim());
    else if (/^\s+\S/.test(line) && items.length > 0) items[items.length - 1] += ` ${line.trim()}`;
  }
  return items;
}

/**
 * The list items under `### When updating` in the lines of one release.
 * @param {readonly string[]} section
 */
function notesOf(section) {
  const begin = section.indexOf(UPDATE_HEADING);
  if (begin === -1) return [];
  const rest = section.slice(begin + 1);
  const end = rest.findIndex((line) => line.startsWith('#'));
  return listItems(end === -1 ? rest : rest.slice(0, end));
}

/**
 * The releases under `## [Unreleased]` in the order of the list (newest first). Throws when the headings do not have the
 * agreed shape (release-versie/AC-1).
 * @param {string} changelog the text of docs/template-changelog.md
 * @returns {Release[]}
 */
export function releasesFrom(changelog) {
  const lines = changelog.split('\n');
  const headings = lines.flatMap((line, index) => (line.startsWith('## ') ? [{ line, index }] : []));
  if (headings[0]?.line !== '## [Unreleased]') throw new Error('the first heading is not "## [Unreleased]"');
  const releases = headings.slice(1);
  if (releases.length === 0) throw new Error('no release heading under "## [Unreleased]"');
  return releases.map(({ line, index }, number) => {
    const [, version, date] = RELEASE_HEADING.exec(line) ?? [];
    if (version === undefined || date === undefined)
      throw new Error(`release heading without the form "## [x.y.z] - YYYY-MM-DD": ${line}`);
    const section = lines.slice(index + 1, releases[number + 1]?.index);
    return { version, date, notes: notesOf(section) };
  });
}

/**
 * The text per released section: every `## [x.y.z]` heading with its content up to the next `## ` heading, without blank
 * lines at the end; `## [Unreleased]` does not count. Does not throw, unlike `releasesFrom`: check-docs rule 19 compares the
 * worktree with the merge-base with it (lesson #837).
 * @param {string} changelog the text of docs/template-changelog.md
 * @returns {Map<string, string>} version → section
 */
export function releaseTexts(changelog) {
  /** @type {Map<string, string>} */
  const sections = new Map();
  for (const part of changelog.split(/^(?=## )/m)) {
    const version = /^## \[(\d+\.\d+\.\d+)\]/.exec(part)?.[1];
    if (version !== undefined) sections.set(version, part.trimEnd());
  }
  return sections;
}

/**
 * @param {string} version `x.y.z`
 * @returns {number[]}
 */
function parts(version) {
  return version.split('.').map(Number);
}

/**
 * Compares two versions `x.y.z`: negative when `a` is lower than `b`, 0 when equal, positive when `a` is higher.
 * @param {string} a
 * @param {string} b
 */
export function compareVersions(a, b) {
  const links = parts(a);
  const right = parts(b);
  const difference = [0, 1, 2].map((i) => (links[i] ?? 0) - (right[i] ?? 0)).find((v) => v !== 0);
  return difference ?? 0;
}

/**
 * The template itself has `maintenance.repository` in `.claude/gates.json`; an app does not. Throws when
 * the file cannot be read or is no JSON, when a key in it is unknown, or when `maintenance` has an invalid
 * shape (the notice of `maintenanceOf`).
 * @param {string} root
 * @returns {boolean}
 */
export function isTemplate(root) {
  /** @type {unknown} */
  let raw;
  try {
    raw = JSON.parse(readFileSync(path.join(root, GATES), 'utf8'));
  } catch (error) {
    throw new Error(`${GATES} cannot be read: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  return maintenanceOf(fieldOf(gatesFrom(raw), 'maintenance')) !== undefined;
}

/**
 * The template: gates.json with `maintenance`; without gates.json no template (an app or a bare directory), unreadable or invalid
 * throws (`isTemplate`). For channels that report something only in the template.
 * @param {string} root
 */
export function inTemplate(root) {
  return existsSync(path.join(root, GATES)) && isTemplate(root);
}

/**
 * The version in the line `export const TEMPLATE_VERSION = '…'`.
 * @param {string} text the text of src/core/shared/template-version.ts
 * @returns {string}
 */
export function versionFrom(text) {
  const version = VERSION_LINE.exec(text)?.[2];
  if (version === undefined || !SEMVER.test(version))
    throw new Error(`${VERSION_FILE}: no line "export const TEMPLATE_VERSION = '<x.y.z>'"`);
  return version;
}

/**
 * The file names of the fragments in docs/template-changelog.d/, in order of name; README.md is no fragment.
 * @param {string} root
 * @returns {string[]}
 */
function fragmentNames(root) {
  const map = path.join(root, FRAGMENT_MAP);
  if (!existsSync(map)) return [];
  return readdirSync(map)
    .filter((name) => name !== README)
    .toSorted();
}

/**
 * Splits the lines after the front matter into the part before and the part under `### When updating`.
 * @param {string} text
 * @returns {{ kind: string, before: string[], under: string[] | null, updateHeading: string }}
 */
function splits(text) {
  const preparation = PREPARATION.exec(text);
  const lines = (preparation === null ? text : text.slice(preparation[0].length)).split('\n');
  const heading = lines.indexOf(UPDATE_HEADING);
  const kind = preparation?.[1]?.trim() ?? '';
  return {
    kind,
    updateHeading: lines[heading] ?? UPDATE_HEADING,
    before: heading === -1 ? lines : lines.slice(0, heading),
    under: heading === -1 ? null : lines.slice(heading + 1),
  };
}

/**
 * The lines of each list item in a block, with the continuation lines as they stand.
 * @param {readonly string[]} lines
 * @returns {string[]}
 */
function itemBlocks(lines) {
  /** @type {string[]} */
  const items = [];
  for (const line of lines) {
    if (line.startsWith('- ')) items.push(line.trimEnd());
    else if (line.trim() !== '' && items.length > 0) items[items.length - 1] += `\n${line.trimEnd()}`;
  }
  return items;
}

/**
 * The first line in a block that is no list item, continuation line or empty line.
 * @param {readonly string[]} lines
 */
function looseLine(lines) {
  let inItem = false;
  for (const line of lines) {
    if (line.startsWith('- ')) inItem = true;
    else if (line.trim() === '') continue;
    else if (!inItem || !/^\s/.test(line)) return line.trim();
  }
  return undefined;
}

/**
 * Why a fragment is invalid (spec template-release AC-1), or null when it is valid. One reason per fragment: the first.
 * @param {string} name the file name inside docs/template-changelog.d/
 * @param {string} text
 * @returns {string | null}
 */
export function fragmentError(name, text) {
  if (!FRAGMENT_NAME.test(name))
    return `the name does not match ${FRAGMENT_NAME.source}: the branch name in lower case, every other character a "-"`;
  const { kind, before, under, updateHeading } = splits(text);
  if (!KINDS.has(kind))
    return `the front matter has no valid kind (${kind === '' ? 'missing' : `"${kind}"`}); choose from ${[...KINDS.keys()].join(', ')}`;
  const heading = [...before, ...(under ?? [])].find((line) => /^#{1,6}(\s|$)/.test(line));
  if (heading !== undefined)
    return `the heading "${heading.trim()}" is not allowed; the only allowed heading is "${UPDATE_HEADING}", once`;
  const looseLines = looseLine(before);
  if (looseLines !== undefined) return `"${looseLines}" is no list item; a fragment consists of list items ("- …")`;
  if (itemBlocks(before).length === 0) return `no list item ("- …") after the front matter`;
  if (under === null) return null;
  const looseUnder = looseLine(under);
  if (looseUnder !== undefined || itemBlocks(under).length === 0)
    return `"${updateHeading}" without a list item ("- …") below it`;
  return null;
}

/**
 * A valid fragment parsed; check first with `fragmentError`.
 * @param {string} text
 * @returns {Fragment}
 */
export function readFragment(text) {
  const { kind, before, under } = splits(text);
  return { kind, items: itemBlocks(before), notes: itemBlocks(under ?? []) };
}

/**
 * The release section from the fragments: subheadings in the fixed order, empty ones left out, items in order of file name.
 * @param {{ version: string, date: string }} release
 * @param {readonly NamedFragment[]} fragments in order of file name
 * @returns {string}
 */
export function releaseSection({ version, date }, fragments) {
  const blocks = [...KINDS].map(([kind, heading]) => ({
    heading,
    items: fragments.filter(({ fragment }) => fragment.kind === kind).flatMap(({ fragment }) => fragment.items),
  }));
  blocks.push({ heading: UPDATE_HEADING, items: fragments.flatMap(({ fragment }) => fragment.notes) });
  const text = blocks
    .filter(({ items }) => items.length > 0)
    .map(({ heading, items }) => `${heading}\n\n${items.join('\n')}\n`);
  return [`## [${version}] - ${date}\n`, ...text].join('\n');
}

/**
 * @param {readonly string[]} argv the arguments after the script name
 * @returns {{ version: string, date: string }}
 */
function args(argv) {
  const [version, option, value, ...rest] = argv;
  if (version === undefined || !SEMVER.test(version))
    throw new Error(
      `the version "${version ?? ''}" is no semver x.y.z; usage: pnpm template:release <x.y.z> [--date YYYY-MM-DD]`,
    );
  if (option === undefined) return { version, date: today() };
  if (option !== '--date' || rest.length > 0)
    throw new Error(`unknown argument "${rest[0] ?? option}"; the only option is --date`);
  if (value === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)))
    throw new Error(`the date "${value ?? ''}" does not have the form YYYY-MM-DD`);
  return { version, date: value };
}

/** Today's date as YYYY-MM-DD, in the local time zone. */
function today() {
  const now = new Date();
  const two = (/** @type {number} */ number) => String(number).padStart(2, '0');
  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * The valid fragments in the directory; throws on no fragments or on the first invalid fragment.
 * @param {string} root
 * @returns {NamedFragment[]}
 */
function readFragments(root) {
  const names = fragmentNames(root);
  if (names.length === 0) throw new Error(`no fragments in ${FRAGMENT_MAP}/; there is nothing to release`);
  return names.map((name) => {
    const text = readFileSync(path.join(root, FRAGMENT_MAP, name), 'utf8');
    const error = fragmentError(name, text);
    if (error !== null) throw new Error(`${FRAGMENT_MAP}/${name}: ${error}`);
    return { name, fragment: readFragment(text) };
  });
}

/**
 * The version rule of OV-1: higher than the current version, and no patch for a release with a "Bij een update" note.
 * @param {string} version
 * @param {string} current
 * @param {readonly NamedFragment[]} fragments
 */
function checkVersion(version, current, fragments) {
  if (compareVersions(version, current) <= 0)
    throw new Error(`the version ${version} is not higher than TEMPLATE_VERSION ${current}`);
  const withNote = fragments.filter(({ fragment }) => fragment.notes.length > 0).map(({ name }) => name);
  const [major, minor] = parts(version);
  const [currentMajor, currentMinor] = parts(current);
  if (withNote.length > 0 && major === currentMajor && minor === currentMinor)
    throw new Error(
      `${version} raises only the patch number, but ${withNote.join(', ')} has a "When updating" note; raise the minor number (ADR 0094 point 3)`,
    );
}

/**
 * Assembles the release and writes only when everything holds: the changelog, TEMPLATE_VERSION and the removal of the fragments.
 * @param {string} root
 * @param {readonly string[]} argv
 * @returns {string} the line for the output
 */
export function bringOut(root, argv) {
  const { version, date } = args(knownFlags('template-release.mjs', argv, ['--date']));
  if (!isTemplate(root)) throw new Error(`only in the template: ${GATES} has no maintenance (this is an app)`);
  const versionText = readFileSync(path.join(root, VERSION_FILE), 'utf8');
  const fragments = readFragments(root);
  checkVersion(version, versionFrom(versionText), fragments);
  const changelog = readFileSync(path.join(root, CHANGELOG), 'utf8');
  releasesFrom(changelog);
  const lines = changelog.split('\n');
  const first = lines.findIndex((line) => RELEASE_HEADING.test(line));
  const before = lines.slice(0, first).join('\n');
  const fresh = `${before}\n${releaseSection({ version, date }, fragments)}\n${lines.slice(first).join('\n')}`;
  writeFileSync(path.join(root, CHANGELOG), fresh);
  writeFileSync(path.join(root, VERSION_FILE), versionText.replace(VERSION_LINE, `$1${version}$3`));
  for (const { name } of fragments) rmSync(path.join(root, FRAGMENT_MAP, name));
  return `✓ template:release: ${version} (${date}) from ${String(fragments.length)} fragment${fragments.length === 1 ? '' : 's'}; check the diff, make the release PR and have the owner tag template-v${version} after the merge`;
}

if (import.meta.main) {
  try {
    console.info(bringOut('.', process.argv.slice(2)));
  } catch (error) {
    console.error(`✗ template:release: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
