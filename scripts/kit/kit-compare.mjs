// The comparison of check:kit (spec check-kit): an app against the kit release that its birth card names. check-kit.mjs starts it
// from that release, never from the app. Only `node:` modules and kit-card.mjs. The lines are the table "Edge cases" of the spec.
import { parseArgs } from 'node:util';
import { blobText, CARD, cardText, checkText, CLASSES_FILE, CORE_SCHEMA, entriesOf } from './kit-card.mjs';
import { isFile, objectIn, releasedValues, treeEntries } from './kit-card.mjs';

// Every file that ships in these folders is the kit's, so another one in them is not from the kit.
const KIT_FOLDERS = ['src/core/', 'scripts/kit/', 'rails/', '.claude/hooks/'];
// The places in the root where mise reads its configuration: an own file there can change the tools that this check runs
// with. The same places as MISE_FILES in rails/hooks/lib/runner-authority.mjs, which does not ship.
const MISE_PLACES =
  /^(?:\.?mise[^/]*\.toml|\.tool-versions|\.config\/mise[^/]*\.toml|(?:mise|\.mise|\.config\/mise)(?:\/.*)?|\.config)$/s;
const PATH_LIMIT = 200;
const ANNOTATED = 20;
const PUT_BACK =
  'What to do: put a kit file back as the release has it. Your own change goes beside it, in a file of the app or in an extension (docs/app-skills/). Does the kit itself lack something: stop and report it as a kit lesson, do not patch it here.';

/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** @typedef {import('./kit-card.mjs').FileClass} FileClass */

/** A path or key from the PR, made safe for a line of the log. @param {string} raw */
function shown(raw) {
  const characters = [...raw];
  const escaped = characters
    .slice(0, PATH_LIMIT)
    .join('')
    .replace(/[^ -~]/gu, (one) => `\\u{${(one.codePointAt(0) ?? 0).toString(16)}}`)
    // The runner reads `##[` anywhere in a line.
    .replaceAll('##[', '#\\u{23}[');
  return characters.length > PATH_LIMIT ? `${escaped}…` : escaped;
}

/** @param {string} text */
function cardEntries(text) {
  const card = objectIn(text);
  if (card === null) throw new Error('a birth card is no JSON object');
  return card;
}

/** The seed files of a card. @param {Map<string, unknown>} card */
function seedFiles(card) {
  const seed = entriesOf(card.get('seedFiles'));
  if (seed === null) throw new Error('a birth card has no map of seed files');
  return seed;
}

/**
 * The card that an app on a release must have: the card of the release, where a seed file that the app already had keeps
 * its birth hash.
 * @param {string} releaseCard the text of the card in the release @param {string} mainCard the text of the card on `main`
 * @returns {string}
 */
export function expectedCard(releaseCard, mainCard) {
  const born = seedFiles(cardEntries(mainCard));
  const release = cardEntries(releaseCard);
  const seed = [...seedFiles(release)].map(([file, hash]) => [file, born.get(file) ?? hash]);
  // Set keeps the place of the field, so the text stays that of the release.
  release.set('seedFiles', Object.fromEntries(seed));
  return `${JSON.stringify(Object.fromEntries(release), null, 2)}\n`;
}

/** The lines for one field of the card. @param {string} field @param {unknown} wanted @param {unknown} found */
function fieldLines(field, wanted, found) {
  const [want, have] = [entriesOf(wanted), entriesOf(found)];
  if (want !== null && have !== null) {
    return [...new Set([...want.keys(), ...have.keys()])]
      .sort()
      .filter((file) => want.get(file) !== have.get(file))
      .map((file) => `${CARD}: ${shown(field)} is wrong for ${shown(file)}`);
  }
  if (JSON.stringify(wanted) === JSON.stringify(found)) return [];
  return [`${CARD}: ${shown(field)} is not what the release gives`];
}

/** The differences of the card in the result, byte for byte. @param {string} wanted @param {string} found */
function cardLines(wanted, found) {
  if (wanted === found) return [];
  const [want, have] = [cardEntries(wanted), cardEntries(found)];
  const fields = [...want].flatMap(([field, value]) => fieldLines(field, value, have.get(field)));
  const extra = [...have.keys()]
    .filter((key) => !want.has(key))
    .map((key) => `${CARD}: ${shown(key)} does not belong there`);
  const lines = [...fields, ...extra];
  return lines.length > 0 ? lines : [`${CARD}: the text differs, only the kit writes this file`];
}

/** What is wrong with a kit file in the result, or null. @param {string} file @param {TreeEntry | undefined} released @param {TreeEntry | undefined} found */
function kitFileProblem(file, released, found) {
  if (found === undefined) return 'missing';
  if (found.mode === '120000') return 'is a symlink';
  if (found.mode === '160000') return 'is a submodule';
  if (found.oid !== released?.oid) {
    if (file !== CORE_SCHEMA) return 'edited';
    return 'edited. It is generated, but the same in every app: a migration of this app changed a table of the kit. Undo that with a new migration and put this file back.';
  }
  return found.mode === released.mode ? null : 'the executable bit changed';
}

/**
 * The lines of the files, in the order of their paths: kit files that differ, and extra files in a folder of the kit or
 * where mise reads.
 * @param {{ kit: string[], named: ReadonlyMap<string, unknown> }} lists
 * @param {Map<string, TreeEntry>} released @param {Map<string, TreeEntry>} found
 */
function fileLines({ kit, named }, released, found) {
  /** @type {Map<string, string>} */
  const problems = new Map();
  for (const file of kit) {
    const problem = kitFileProblem(file, released.get(file), found.get(file));
    if (problem !== null) problems.set(file, problem);
  }
  for (const file of found.keys()) {
    const folder = KIT_FOLDERS.find((one) => file.startsWith(one));
    if (named.has(file)) continue;
    if (folder !== undefined) problems.set(file, `is not from the kit, and ${folder} holds only kit files`);
    else if (MISE_PLACES.test(file)) {
      problems.set(file, 'is not from the kit, and mise reads it: it can change the tools that this check runs with');
    }
  }
  return [...problems.keys()].sort().map((file) => `${shown(file)}: ${problems.get(file) ?? ''}`);
}

/** @param {string} gitDir @param {Map<string, TreeEntry>} entries @param {string} file */
function textOf(gitDir, entries, file) {
  const entry = entries.get(file);
  if (entry === undefined || !isFile(entry)) throw new Error(`${file} is no file`);
  return blobText(gitDir, entry.oid);
}

/** @param {unknown} value @returns {value is FileClass} */
const isClass = (value) => value === 'kit' || value === 'seed' || value === 'merged' || value === 'generated';

/** The class of every path, as `.kit/classes.json` gives it. @param {string} text @returns {Map<string, FileClass>} */
function classesIn(text) {
  const entries = entriesOf(cardEntries(text).get('classes'));
  if (entries === null) throw new Error(`${CLASSES_FILE} has no classes`);
  return new Map(
    [...entries].map(([file, cls]) => {
      if (!isClass(cls)) throw new Error(`${CLASSES_FILE} has an unknown class`);
      return [file, cls];
    }),
  );
}

/**
 * The files, classes and card of the release; `fits` says that its card is the one its own files give.
 * @param {string} gitDir @param {string} commit
 */
function readRelease(gitDir, commit) {
  const files = treeEntries(gitDir, commit);
  const card = textOf(gitDir, files, CARD);
  const classes = classesIn(textOf(gitDir, files, CLASSES_FILE));
  // A file without a class could be one that nothing here compares.
  if ([...files.keys()].some((file) => file !== CARD && !classes.has(file))) {
    throw new Error(`${CLASSES_FILE} does not name every file of the release`);
  }
  const values = releasedValues(gitDir, files);
  const fields = cardEntries(card);
  const word = (/** @type {string} */ field) => String(fields.get(field));
  const named = { tag: word('tag'), commit: word('commit'), starter: word('starter'), kit: word('kit') };
  return { files, card, classes, tag: named.tag, fits: cardText(named, values, classes) === card };
}

/** What piece 2 leaves alone: the merged files and the generated files but the core schema. @param {Map<string, FileClass>} classes */
function notCompared(classes) {
  const names = ['merged', 'generated'].flatMap((cls) =>
    [...classes.keys()].filter((file) => classes.get(file) === cls && file !== CORE_SCHEMA).sort(),
  );
  return `Not compared yet: ${names.map(shown).join(', ')}, and own tool configs that hide one of the kit.`;
}

/**
 * The output for these differences. The annotation names only the first ones.
 * @param {string[]} differences @param {{ tag: string, newer: boolean, rest: string }} release
 */
function redText(differences, { tag, newer, rest }) {
  const head = `check:kit: ${String(differences.length)} differences from kit release ${tag}`;
  const whatToDo = newer
    ? `What to do: this PR goes to a newer kit release, which is only right as a whole: every kit file and the card as ${tag} has them, with the birth hashes of main. Not meant as an update: put the card back as it is on main.`
    : PUT_BACK;
  const lines = differences.map((difference) => `- ${difference}`);
  const more = lines.length - ANNOTATED;
  const short = more > 0 ? [...lines.slice(0, ANNOTATED), `and ${String(more)} more, see the log`] : lines;
  return checkText('error', [head, ...lines, whatToDo, rest], [head, ...short, whatToDo, rest]);
}

/** @param {{ app: string, main: string, result: string, release: string, commit: string }} call */
function compare(call) {
  const release = readRelease(call.release, call.commit);
  const { tag } = release;
  if (!release.fits) {
    const line = `check:kit: kit release ${shown(tag)} does not fit its own birth card. Do not use it; report it as a kit lesson.`;
    return { status: 1, text: checkText('error', [line]) };
  }
  const found = treeEntries(call.app, call.result);
  const mainCard = textOf(call.app, treeEntries(call.app, call.main, CARD), CARD);
  const kit = [...(entriesOf(cardEntries(release.card).get('kitFiles'))?.keys() ?? [])];
  const differences = [
    ...cardLines(expectedCard(release.card, mainCard), textOf(call.app, found, CARD)),
    ...fileLines({ kit, named: release.classes }, release.files, found),
  ];
  const rest = notCompared(release.classes);
  if (differences.length === 0) {
    const same = `check:kit: every kit file is the same as in kit release ${tag} (${String(kit.length)} files).`;
    return { status: 0, text: checkText('notice', [same, rest]) };
  }
  const newer = cardEntries(mainCard).get('tag') !== tag;
  return { status: 1, text: redText(differences, { tag, newer, rest }) };
}

/** The call of the contract between releases: it never changes. */
function main() {
  const option = /** @type {const} */ ({ type: 'string' });
  const { values } = parseArgs({
    options: { app: option, main: option, result: option, release: option, commit: option },
  });
  const { app, main: of, result, release, commit } = values;
  if (!app || !of || !result || !release || !commit) throw new Error('an argument is missing');
  return compare({ app, main: of, result, release, commit });
}

if (import.meta.main) {
  try {
    // The whole text first, then one write: a crash on the way never looks like a verdict.
    const { status, text } = main();
    process.stdout.write(text);
    process.exitCode = status;
  } catch {
    process.exitCode = 2;
  }
}
