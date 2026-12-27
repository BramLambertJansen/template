// The comparison of check:kit (spec check-kit): an app against the kit release that its birth card names. check-kit.mjs starts it
// from that release, never from the app. Only `node:` modules, kit-card.mjs and kit-merged.mjs. The lines are the table "Edge
// cases" of the spec. The plan of an update (spec kit-update) asks the same judgment through differencesOf().
import { parseArgs } from 'node:util';
import { blobText, CARD, cardText, checkText, CLASSES_FILE, CORE_SCHEMA, entriesOf } from './kit-card.mjs';
import { entryProblem, isFile, objectIn, redText, releasedValues, shown, treeEntries } from './kit-card.mjs';
import { mergedLines } from './kit-merged.mjs';

// Every file that ships in these folders is the kit's, so another one in them is not from the kit.
const KIT_FOLDERS = ['src/core/', 'scripts/kit/', 'rails/', '.claude/hooks/'];
// The places in the root where mise reads its configuration and lock files: an own file there can change the tools that this
// check runs with. Wider than MISE_FILES in rails/hooks/lib/runner-authority.mjs, which does not ship.
const MISE_PLACES =
  /^(?:\.?mise[^/]*|\.tool-versions|\.config\/mise[^/]*|(?:mise|\.mise|\.config\/mise)\/.*|\.config)$/s;
// The places where a tool of the kit takes an own file instead of the kit's, with the word for the tool. Proven with the
// tools themselves (spec check-kit-shared, "Own configs that hide one of the kit"). Betterleaks 2 no longer loads its ignore
// files by itself; the refusal stays (spec ci-bewijs, OV-5).
const OWN_CONFIGS = /** @type {const} */ ([
  [/(?:^|\/)eslint\.config\.(?:js|mjs|cjs|ts|mts|cts)$/, 'ESLint'],
  [/(?:^|\/)(?:\.prettierrc(?:\.[^/]*)?|prettier\.config\.[^/]*|package\.yaml|\.editorconfig)$/, 'Prettier'],
  [/\/package\.json$/, 'Prettier and Node'],
  [/\/(?:tsconfig|jsconfig)\.json$/, 'the lint rules that need types'],
  [/^vite\.config\.(?:js|mjs)$/, 'Vite'],
  [/^(?:src\/web\/)?tsr\.config\.json$/, 'the router plugin of Vite'],
  [/^(?:\.|\.config\/)?lefthook-local\.[^/]*$/, 'Lefthook'],
  [/^\.pnpmfile\.(?:cjs|mjs)$/, 'pnpm'],
  [/^\.(?:gitleaks|betterleaks)ignore$/, 'Betterleaks'],
  [/^Dockerfile\.dockerignore$/, 'the build of the image'],
  [/(?:^|\/)node_modules(?:\/|$)/, 'every import'],
  [/^\.claude\/settings\.local\.json$/, 'Claude Code'],
]);
const PUT_BACK =
  "What to do: put back what is the kit's: a file, or a key, line or entry in a shared file. Your own change goes beside it, in a file of the app, under a name of its own, or in an extension (docs/app-skills/). Does the kit itself lack something: stop and report it as a kit lesson, do not patch it here.";

/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** @typedef {import('./kit-card.mjs').FileClass} FileClass */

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

/** The kit files that a card lists. @param {string} card */
const kitFilesOf = (card) => [...(entriesOf(cardEntries(card).get('kitFiles'))?.keys() ?? [])];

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
  const problem = entryProblem(released, found);
  if (problem !== 'edited' || file !== CORE_SCHEMA) return problem;
  return 'edited. It is generated, but the same in every app: a migration of this app changed a table of the kit. Undo that with a new migration and put this file back.';
}

/** Why a file that the release does not name may not stand there, or null. @param {string} file */
function ownFileProblem(file) {
  const folder = KIT_FOLDERS.find((one) => file.startsWith(one));
  if (folder !== undefined) return `is not from the kit, and ${folder} holds only kit files`;
  if (MISE_PLACES.test(file)) {
    return 'is not from the kit, and mise reads it: it can change the tools that this check runs with';
  }
  const [, tool] = OWN_CONFIGS.find(([place]) => place.test(file)) ?? [];
  if (tool === undefined) return null;
  return `hides a setting of the kit from ${tool}. Take it out; does the kit lack something, report it as a kit lesson.`;
}

/**
 * The lines of the files by path, in the order of `.sort()`: kit files that differ, shared files that are no plain file, files
 * of the app where none may stand, and the lines of the content of the shared files.
 * @param {{ kit: string[], classes: ReadonlyMap<string, FileClass>, shared: ReadonlyMap<string, readonly string[]> }} lists
 * @param {ReadonlyMap<string, TreeEntry>} released @param {ReadonlyMap<string, TreeEntry>} found
 */
function fileLines({ kit, classes, shared }, released, found) {
  /** @type {Map<string, string>} */
  const problems = new Map();
  for (const file of kit) {
    const problem = kitFileProblem(file, released.get(file), found.get(file));
    if (problem !== null) problems.set(file, problem);
  }
  for (const file of [...classes.keys()].filter((one) => classes.get(one) === 'merged')) {
    // The bytes of a shared file may differ, the kind of entry and the executable bit may not.
    const [entry, own] = [released.get(file), found.get(file)];
    const problem = kitFileProblem(file, entry, own && { ...own, oid: entry?.oid ?? '' });
    if (problem !== null) problems.set(file, problem);
  }
  for (const file of found.keys()) {
    const problem = classes.has(file) ? null : ownFileProblem(file);
    if (problem !== null) problems.set(file, problem);
  }
  const lines = new Map(shared);
  for (const [file, problem] of problems) lines.set(file, [`${shown(file)}: ${problem}`, ...(shared.get(file) ?? [])]);
  return new Map([...lines.keys()].sort().map((file) => [file, lines.get(file) ?? []]));
}

/** @param {string} gitDir @param {Map<string, TreeEntry>} entries @param {string} file */
function textOf(gitDir, entries, file) {
  const entry = entries.get(file);
  if (entry === undefined || !isFile(entry)) throw new Error(`${file} is no file`);
  return blobText(gitDir, entry.oid);
}

/**
 * The text of a regular file of a commit or tree, or null.
 * @param {string} gitDir @param {Map<string, TreeEntry>} entries
 * @returns {import('./kit-merged.mjs').ReadText}
 */
const reader = (gitDir, entries) => (file) => {
  const entry = entries.get(file);
  return entry !== undefined && isFile(entry) ? blobText(gitDir, entry.oid) : null;
};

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

/** Per shared file the lists that the app may add to, as `.kit/classes.json` gives them. @param {string} text */
function appMayAddIn(text) {
  const files = entriesOf(cardEntries(text).get('appMayAdd'));
  if (files === null) throw new Error(`${CLASSES_FILE} has no appMayAdd`);
  return new Map(
    [...files].map(([file, value]) => {
      const lists = entriesOf(value);
      if (lists === null) throw new Error(`${CLASSES_FILE} has no map of lists for a shared file`);
      return [file, [...lists.keys()]];
    }),
  );
}

/**
 * The files, texts, classes and card of the release; `fits` says that its card is the one its own files give.
 * @param {string} gitDir @param {string} commit
 */
export function readRelease(gitDir, commit) {
  const files = treeEntries(gitDir, commit);
  const card = textOf(gitDir, files, CARD);
  const classesFile = textOf(gitDir, files, CLASSES_FILE);
  const classes = classesIn(classesFile);
  const appMayAdd = appMayAddIn(classesFile);
  // A file without a class could be one that nothing here compares.
  if ([...files.keys()].some((file) => file !== CARD && !classes.has(file))) {
    throw new Error(`${CLASSES_FILE} does not name every file of the release`);
  }
  const values = releasedValues(gitDir, files);
  const fields = cardEntries(card);
  const word = (/** @type {string} */ field) => String(fields.get(field));
  const named = { tag: word('tag'), commit: word('commit'), starter: word('starter'), kit: word('kit') };
  const fits = cardText(named, values, classes) === card;
  return { files, read: reader(gitDir, files), card, classes, appMayAdd, tag: named.tag, fits };
}

/**
 * What a result has that the release does not allow, per path its lines: first the card, then the other paths in the order
 * of `.sort()`. A path without a difference is not in the map.
 * @param {object} input
 * @param {{ files: ReadonlyMap<string, TreeEntry>, read: import('./kit-merged.mjs').ReadText, card: string,
 *   classes: ReadonlyMap<string, FileClass>, appMayAdd: ReadonlyMap<string, readonly string[]> }} input.release
 * @param {ReadonlyMap<string, TreeEntry>} input.found the entries of the result
 * @param {import('./kit-merged.mjs').ReadText} input.read a text of the result
 * @param {string} input.mainCard the text of the card on `main`
 * @returns {Map<string, readonly string[]>}
 */
export function differencesOf({ release, found, read, mainCard }) {
  const kit = kitFilesOf(release.card);
  const { classes, appMayAdd } = release;
  const shared = mergedLines({ classes, appMayAdd, release: release.read, result: read });
  const card = read(CARD);
  if (card === null) throw new Error(`${CARD} is no file`);
  const onCard = cardLines(expectedCard(release.card, mainCard), card);
  const files = fileLines({ kit, classes, shared }, release.files, found);
  return new Map(onCard.length > 0 ? [[CARD, onCard], ...files] : files);
}

/** What the check leaves alone: the generated files but the core schema. @param {Map<string, FileClass>} classes */
function notCompared(classes) {
  const names = [...classes.keys()].filter((file) => classes.get(file) === 'generated' && file !== CORE_SCHEMA).sort();
  return `Not compared: ${names.map(shown).join(', ')}. Their own commands make them.`;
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
  const differences = [...differencesOf({ release, found, read: reader(call.app, found), mainCard }).values()].flat();
  const rest = notCompared(release.classes);
  if (differences.length === 0) {
    const kit = kitFilesOf(release.card);
    const same = `check:kit: every kit file is the same as in kit release ${tag} (${String(kit.length)} files).`;
    return { status: 0, text: checkText('notice', [same, rest]) };
  }
  const newer = cardEntries(mainCard).get('tag') !== tag;
  const whatToDo = newer
    ? `What to do: this PR goes to a newer kit release, which is only right as a whole. On a new branch from main, run pnpm kit:update ${tag} --apply: it writes every kit file, the kit's part of each shared file and the card, with the birth hashes of main. Not meant as an update: put the card back as it is on main.`
    : PUT_BACK;
  return { status: 1, text: redText(differences, tag, [whatToDo, rest]) };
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
