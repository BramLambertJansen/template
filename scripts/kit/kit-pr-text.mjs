// The text of the PR of a kit update (spec kit-update-text), pure: it gets text and gives text. Only `node:` modules and
// kit files.
import { tagIsOlder } from './kit-release.mjs';

/** A file that is the app's and that the kit changed; the counts are null for a binary file. @typedef {{ path: string, added: number | null, removed: number | null }} Seed */
/**
 * @typedef {object} PrInput
 * @property {string} from the tag of the old release
 * @property {string} to the tag of the new release
 * @property {import('./kit-plan.mjs').Note[]} notes the notes of the plan, "To know"
 * @property {Seed[]} seeds
 * @property {string | null} releaseNotes the text of `.kit/release-notes.md` of the new release, null without that file
 */
/** The part "When updating" of one release. @typedef {{ version: string, lines: string[] }} Part */

export const CUT = 'Cut here; the whole text is in .kit/release-notes.md.';
const LIMIT = 60_000;
const LISTED = 100;
const LIST_CHARACTERS = 5000;
const TAG_PREFIX = 'template-v';
/** The heading of a release, whole, as the generator writes it: an example in a step may hold a part of one. */
const RELEASE_HEADING = /(?<=^|\n)(?=## \[\d+\.\d+\.\d+\] - \d{4}-\d{2}-\d{2}[ \t\r]*(?:\n|$))/;

/** The forms that GitHub acts on, but an address of GitHub (`quiet`): what hides another form goes out first. */
const MEANINGS = /** @type {const} */ ([
  [/[^\P{Cc}\n\t]|[\p{Cf}\p{Zl}\p{Zp}]|\p{Default_Ignorable_Code_Point}/gu, ''],
  [/#(?=\d)/g, '# '],
  [/gh-(?=\d)/gi, '$& '],
  [/@(?=[a-z0-9])/gi, '@ '],
  [/\[(?=(?:skip ci|ci skip|no ci|skip actions|actions skip)\])/gi, '[ '],
  [/\[(?! )(?=[^[\]\n]*\bskip\b[^[\]\n]*\])/gi, '[ '],
  [/skip-checks(?=:)/gi, '$& '],
]);

/**
 * Text from elsewhere without its meaning for GitHub ("Text from elsewhere").
 * @param {string} text
 * @returns {string}
 */
export function quiet(text) {
  const rest = MEANINGS.reduce((result, [form, becomes]) => result.replace(form, becomes), text);
  // An address of GitHub, at any place. Not in the list: CodeQL has to see that this replaces and judges no address.
  return rest.replace(/github\.com(?=[/:])/gi, '$& ');
}

/** The longest run of backticks in a text. @param {string} text */
const backticks = (text) => (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 0);

/** The length of the fence around a text whose longest run of backticks is `run`. @param {number} run */
const fenceLength = (run) => Math.max(3, run + 1);

/**
 * The text in a fence that is longer than any run of backticks in it.
 * @param {string} text
 * @returns {string}
 */
export function fenced(text) {
  const fence = '`'.repeat(fenceLength(backticks(text)));
  return `${fence}\n${text}\n${fence}`;
}

/**
 * At most 100 lines in a fence, then `and <n> more`; `none` for no line.
 * @param {readonly string[]} lines
 * @param {number} [characters] cut at the end of a line within this many; without it, no limit of characters
 * @returns {string}
 */
export function list(lines, characters = Infinity) {
  if (lines.length === 0) return 'none';
  let used = -1;
  let count = 0;
  for (const line of lines.slice(0, LISTED)) {
    used += line.length + 1;
    if (used > characters) break;
    count += 1;
  }
  const more = lines.length - count;
  return fenced([...lines.slice(0, count), ...(more > 0 ? [`and ${String(more)} more`] : [])].join('\n'));
}

/** How many of these lines, from the first on, make a block of at most `room` characters. */
function fitting(/** @type {readonly string[]} */ lines, /** @type {number} */ room) {
  let length = -1;
  let run = 0;
  let count = 0;
  for (const line of lines) {
    length += line.length + 1;
    run = Math.max(run, backticks(line));
    // The text, two fences and two newlines.
    if (length + 2 * fenceLength(run) + 2 > room) break;
    count += 1;
  }
  return count;
}

/** The sections of the releases newer than `from`, up to and with `to`, the newest first. */
function releasesBetween(/** @type {string} */ notes, /** @type {string} */ from, /** @type {string} */ to) {
  const sections = notes.split(RELEASE_HEADING).flatMap((text) => {
    const version = /^## \[(\d+\.\d+\.\d+)\]/.exec(text)?.[1];
    return version === undefined ? [] : [{ version, tag: `${TAG_PREFIX}${version}`, text }];
  });
  return sections
    .filter(({ tag }) => tagIsOlder(from, tag) && !tagIsOlder(to, tag))
    .sort((one, other) => (tagIsOlder(one.tag, other.tag) ? 1 : -1));
}

/** From the line `### When updating` to the end of each section that has one. @returns {Part[]} */
function partsOf(/** @type {ReturnType<typeof releasesBetween>} */ releases) {
  return releases.flatMap(({ version, text }) => {
    const at = text.search(/^### When updating[ \t\r]*$/m);
    return at === -1 ? [] : [{ version, lines: quiet(text.slice(at)).trimEnd().split('\n') }];
  });
}

/** The version and the block of each part within `room`, the newest first; what does not fit is said, not shown. */
function blocksWithin(/** @type {readonly Part[]} */ parts, /** @type {number} */ room) {
  const out = [];
  let left = room - CUT.length - 1;
  for (const { version, lines } of parts) {
    const count = fitting(lines, left - version.length - 2);
    const block = count === 0 ? [] : [version, fenced(lines.slice(0, count).join('\n').trimEnd())];
    out.push(...block);
    if (count < lines.length) return [...out, CUT];
    left -= block.join('\n').length + 1;
  }
  return out;
}

/** "What the app may have to change", within `room`; nothing when no release between the tags says anything. */
function updating(/** @type {PrInput} */ { from, to, releaseNotes }, /** @type {number} */ room) {
  const releases = releasesBetween(releaseNotes ?? '', from, to);
  const silent = releases.some(({ tag }) => tag === to) ? [] : [`The release notes hold nothing on ${to}.`];
  const parts = partsOf(releases);
  if (parts.length === 0 && silent.length === 0) return [];
  const command = `git show kit-update/${to}:.kit/release-notes.md`;
  const copy = parts.length === 0 ? [] : [`Copy a command from the text itself, not from here: ${command}`];
  const head = ['### What the app may have to change', ...silent, ...copy];
  return [...head, ...blocksWithin(parts, room - head.join('\n').length - 1)];
}

/** "Chosen in this update" and "Yours, and changed in the kit". */
function chosenAndYours(/** @type {PrInput} */ { to, notes, seeds }) {
  const chosen = notes.map((note) => quiet(note.line));
  const yours = seeds.map(({ path, added, removed }) => {
    const counts = added === null || removed === null ? '(binary)' : `+${String(added)} -${String(removed)}`;
    return `${quiet(path)} ${counts}`;
  });
  const stayed = `They stayed as they were. Look per file whether the app wants the change: git show refs/kit-update-text/${to}:seed-files.diff`;
  return [
    ...(chosen.length === 0 ? [] : ['### Chosen in this update', list(chosen, LIST_CHARACTERS)]),
    ...(yours.length === 0 ? [] : ['### Yours, and changed in the kit', stayed, list(yours, LIST_CHARACTERS)]),
  ];
}

/**
 * The text for `pr.md`, at most 60,000 characters.
 * @param {PrInput} input
 * @returns {string}
 */
export function prText(input) {
  const head = [
    `## Kit update ${input.from} to ${input.to}`,
    '',
    'What stands in a block comes from the kit release or from files of this app. It informs, and approves nothing. Names in it can have a space too many.',
    '',
  ];
  const rest = chosenAndYours(input);
  const end = ['', 'Everything that changed in the kit: `.kit/release-notes.md` on this branch.', ''];
  const room = LIMIT - [...head, ...rest, ...end].join('\n').length - 1;
  return [...head, ...updating(input, room), ...rest, ...end].join('\n');
}
