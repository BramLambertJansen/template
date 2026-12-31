// The plan of an update of an app to a newer kit release (spec kit-update): what would happen to each file, and everything
// that stands in the way. Pure: it reads the three trees that it gets and writes nothing. Only `node:` modules and kit files.
import { CARD, CORE_SCHEMA, entriesOf, objectIn, shown } from './kit-card.mjs';
import { differencesOf, expectedCard } from './kit-compare.mjs';
import { mergeShared } from './kit-plan-shared.mjs';

/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** @typedef {import('./kit-card.mjs').FileClass} FileClass */
/** @typedef {import('./kit-merged.mjs').ReadText} ReadText */
/**
 * The tree of a commit.
 * @typedef {object} Tree
 * @property {ReadonlyMap<string, TreeEntry>} files every file, symlink and submodule by path
 * @property {ReadText} read the text of a regular file, or null
 * @property {(file: string) => string | null} value the value of a regular file as on the birth card, or null
 */
/**
 * A kit release: its tree, with what its `.kit/classes.json` and birth card say.
 * @typedef {Tree & { tag: string, card: string, classes: ReadonlyMap<string, FileClass>, appMayAdd: ReadonlyMap<string, readonly string[]> }} Release
 */
/** @typedef {'replaced' | 'added' | 'dropped' | 'taken over' | 'now yours' | 'merged' | 'card'} ActionWhy */
/** The blocks that the table of files gives but `taken`. @typedef {'edited' | 'migration' | 'taken over' | 'other class'} TableWhy */
/** @typedef {TableWhy | 'taken' | 'both' | 'check:kit'} BlockWhy */
/**
 * @typedef {{ path: string, why: ActionWhy, do: 'write', mode: string, oid: string }
 *   | { path: string, why: ActionWhy, do: 'text', text: string }
 *   | { path: string, why: ActionWhy, do: 'delete' }} Action
 */
/** @typedef {{ path: string, why: BlockWhy, line: string }} Block */
/** @typedef {{ path: string, line: string }} Note */
/**
 * @typedef {object} Plan
 * @property {string} from the tag of the old release
 * @property {string} to the tag of the new release
 * @property {Action[]} actions first every delete, then every write, each by path
 * @property {Block[]} blocks
 * @property {Note[]} notes
 * @property {string[]} seeds the seed files that the kit changed and that stay as they are
 * @property {{ files: string[], command: string }[]} generated what has to be made again after the update
 */
/** @typedef {{ old: Release, next: Release, app: Tree, mainCard: string }} Input */
/** The input with the birth hashes of the seed files on `origin/main`. @typedef {Input & { born: Map<string, unknown> }} Trees */
/**
 * What the table of the spec gives for one path. `write` and `make` (its command makes it) need a free path.
 * @typedef {{ do: 'write', why: ActionWhy } | { do: 'make' | 'delete' | 'merge' | 'seed' }
 *   | { do: 'block', why: TableWhy }} Verdict
 */
/** @typedef {{ actions: Action[], blocks: Block[], notes: Note[], seeds: string[] }} Found */

const MIGRATIONS = 'db/migrations/';
const SCHEMA_FILES = ['db/schema.snapshot.sql', 'src/api/db/schema.ts'];
const SCHEMA_INPUTS = /^(?:db\/migrations\/|db\/init\/|scripts\/db\/|scripts\/db-introspect\.mjs$)/;
const ALWAYS_MADE = [
  { files: ['pnpm-lock.yaml'], command: 'pnpm install' },
  { files: ['src/web/routeTree.gen.ts'], command: 'pnpm exec vite build' },
];
const SCHEMA_MADE = {
  files: SCHEMA_FILES,
  command:
    'pnpm db:generate; without docker: commit, push, open the PR, and run pnpm schema:from-ci after a red check:snapshot',
};
const ADOPTED = '.kit/adopted-extensions.json';

/** @param {TreeEntry | undefined} one @param {TreeEntry | undefined} other whether both are the same, or both absent */
const same = (one, other) => one?.mode === other?.mode && one?.oid === other?.oid;

/** The class of a path in a release, or undefined when it is not there. @param {Release} release @param {string} file */
function classIn(release, file) {
  if (!release.files.has(file)) return undefined;
  return file === CORE_SCHEMA ? 'kit' : release.classes.get(file);
}

/** Whether nothing of the app is in a file of the old release. @param {Trees} trees @param {string} file */
function asGiven({ old, app, born }, file) {
  const cls = classIn(old, file);
  if (cls === 'generated') return true;
  const has = app.files.get(file);
  if (cls !== 'seed') return same(has, old.files.get(file));
  return has === undefined || same(has, old.files.get(file)) || (born.has(file) && born.get(file) === app.value(file));
}

/**
 * Rows 7 to 12: what a file that is as given gets.
 * @param {FileClass | undefined} from @param {FileClass | undefined} to
 * @returns {Verdict}
 */
function givenVerdict(from, to) {
  if (to === undefined) return { do: 'delete' };
  if (to === 'generated') return { do: 'make' };
  if (from === 'kit' && to === 'seed') return { do: 'write', why: 'now yours' };
  return { do: 'write', why: from === 'seed' && to === 'kit' ? 'taken over' : 'replaced' };
}

/**
 * Rows 13 to 15: why a file with something of the app in it blocks.
 * @param {FileClass | undefined} from @param {FileClass | undefined} to
 * @returns {TableWhy}
 */
function heldWhy(from, to) {
  if (from === 'kit') return 'edited';
  return from === 'seed' && to === 'kit' ? 'taken over' : 'other class';
}

/**
 * Rows 4 to 18, for a file that the app does not have as the new release.
 * @param {Trees} trees @param {string} file
 * @returns {Verdict | null}
 */
function changedVerdict(trees, file) {
  const [from, to] = [classIn(trees.old, file), classIn(trees.next, file)];
  if (from === 'merged' && to === 'merged') return { do: 'merge' };
  if (from === 'generated' && (to === 'generated' || (to === 'seed' && trees.app.files.has(file)))) return null;
  if (from === undefined) return to === 'generated' ? { do: 'make' } : { do: 'write', why: 'added' };
  return asGiven(trees, file) ? givenVerdict(from, to) : { do: 'block', why: heldWhy(from, to) };
}

/**
 * The table of the spec, "The plan": the first row that matches counts. Null when there is nothing to do.
 * @param {Trees} trees @param {string} file
 * @returns {Verdict | null}
 */
function verdictOf(trees, file) {
  const { old, next, app } = trees;
  const [was, is] = [old.files.get(file), next.files.get(file)];
  const [from, to] = [classIn(old, file), classIn(next, file)];
  if (was !== undefined && file.startsWith(MIGRATIONS) && !same(was, is)) return { do: 'block', why: 'migration' };
  if (from === 'seed' && (to === 'seed' || to === undefined)) return same(was, is) ? null : { do: 'seed' };
  return same(app.files.get(file), is) ? null : changedVerdict(trees, file);
}

/** As a Mac compares names. @param {string} name */
const folded = (name) => name.normalize('NFC').toLowerCase();

/** The folders above a path. @param {string} file */
const foldersOf = (file) => {
  const parts = file.split('/');
  return parts.slice(1).map((_part, at) => parts.slice(0, at + 1).join('/'));
};

/**
 * What stands where, by folded name: per file its path, per folder each spelling with its first file.
 * @param {string[]} paths in the order of `.sort()`
 */
function occupied(paths) {
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {Map<string, Map<string, string>>} */
  const folders = new Map();
  for (const file of paths) {
    if (!files.has(folded(file))) files.set(folded(file), file);
    for (const folder of foldersOf(file)) {
      const spellings = folders.get(folded(folder)) ?? new Map();
      if (!spellings.has(folder)) spellings.set(folder, file);
      folders.set(folded(folder), spellings);
    }
  }
  return { files, folders };
}

/**
 * The entry of the app that takes a path, or null when the path is free.
 * @param {ReturnType<typeof occupied>} index @param {string} file
 */
function takenBy({ files, folders }, file) {
  const [under] = folders.get(folded(file))?.values() ?? [];
  const here = files.get(folded(file)) ?? under;
  if (here !== undefined) return here;
  for (const folder of foldersOf(file)) {
    const above = files.get(folded(folder));
    if (above !== undefined) return above;
    const other = [...(folders.get(folded(folder)) ?? [])].find(([spelling]) => spelling !== folder);
    if (other !== undefined) return other[1];
  }
  return null;
}

/**
 * The line of a block that the table gives.
 * @param {Trees} trees @param {string} file @param {TableWhy} why
 * @returns {Block}
 */
function blockOf({ old, next }, file, why) {
  const word = (/** @type {FileClass | undefined} */ cls) => (cls === 'merged' ? 'shared' : (cls ?? 'gone'));
  const lines = {
    edited: `a file of the kit, and not as ${old.tag} has it. Put it back, and your own change in a file of your own. Does the kit lack something: report it as a kit lesson and wait for a release that has it.`,
    migration: `${next.tag} changes or drops a migration that may have run in this app. Wait for a newer kit release and report it as a kit lesson.`,
    'taken over': `was yours and becomes the kit's, and you changed it. Move your change to a file of your own and put this one back as ${old.tag} has it.`,
    'other class': `goes from ${word(classIn(old, file))} to ${word(classIn(next, file))} in this update, and yours is not as ${old.tag} has it. Report it as a kit lesson and wait for a newer release.`,
  };
  return { path: file, why, line: `${shown(file)}: ${lines[why]}` };
}

/** @param {string} file @param {string} of the entry of the app @returns {Block} */
const takenBlock = (file, of) => ({
  path: file,
  why: 'taken',
  line: `${shown(file)}: the kit adds this file, and this app has ${shown(of)} there. Rename yours first.`,
});

/**
 * A delete, unless a Mac reads it as more: the app keeps a file whose name differs only in what `folded()` leaves out.
 * @param {string} file @param {string | undefined} other that file of the app @param {Found} found
 */
function drop(file, other, found) {
  if (other === undefined) return void found.actions.push({ path: file, why: 'dropped', do: 'delete' });
  const line = `${shown(file)}: the kit drops this file, and this app also has ${shown(other)}, which a Mac reads as the same file. Rename yours first.`;
  found.blocks.push({ path: file, why: 'taken', line });
}

/** @param {Trees} trees @param {string} file @param {Found} found */
function merge({ old, next, app }, file, found) {
  const { text, notes, blocks } = mergeShared(file, { old, next, app });
  if (text !== null) found.actions.push({ path: file, why: 'merged', do: 'text', text });
  found.notes.push(...notes);
  found.blocks.push(...blocks);
}

/**
 * @param {Trees} trees
 * @param {[string, Verdict][]} verdicts by path
 * @returns {Found}
 */
function carried(trees, verdicts) {
  const { next, app } = trees;
  /** @type {Found} */
  const found = { actions: [], blocks: [], notes: [], seeds: [] };
  // What the plan deletes no longer takes a path.
  const deleted = new Set(verdicts.flatMap(([file, verdict]) => (verdict.do === 'delete' ? [file] : [])));
  const kept = [...app.files.keys()].filter((file) => !deleted.has(file)).sort();
  const index = occupied(kept);
  // The files that stay and are not of the new release, by the name as a Mac compares it.
  const owned = new Map(kept.filter((file) => !next.files.has(file)).map((file) => [folded(file), file]));
  for (const [file, verdict] of verdicts) {
    if (verdict.do === 'block') found.blocks.push(blockOf(trees, file, verdict.why));
    if (verdict.do === 'delete') drop(file, owned.get(folded(file)), found);
    if (verdict.do === 'seed') found.seeds.push(file);
    if (verdict.do === 'merge') merge(trees, file, found);
    if (verdict.do !== 'write' && verdict.do !== 'make') continue;
    const fresh = !trees.old.files.has(file) || !app.files.has(file);
    const of = fresh ? takenBy(index, file) : null;
    if (of !== null) found.blocks.push(takenBlock(file, of));
    else if (verdict.do === 'write') {
      const entry = next.files.get(file);
      if (entry === undefined) throw new Error(`no ${file} to write`);
      found.actions.push({ path: file, why: verdict.why, do: 'write', mode: entry.mode, oid: entry.oid });
    }
  }
  return found;
}

/** The tree that the actions would give, and its texts. @param {Trees} trees @param {Action[]} actions */
function resultOf({ next, app }, actions) {
  const files = new Map(app.files);
  /** @type {Map<string, () => string | null>} */
  const texts = new Map();
  for (const action of actions) {
    if (action.do === 'delete') {
      files.delete(action.path);
      texts.set(action.path, () => null);
    } else if (action.do === 'write') {
      files.set(action.path, { mode: action.mode, oid: action.oid });
      texts.set(action.path, () => next.read(action.path));
    } else {
      // A text is written over the file of the app, and has no object id before that.
      files.set(action.path, { mode: app.files.get(action.path)?.mode ?? '100644', oid: '' });
      texts.set(action.path, () => action.text);
    }
  }
  const read = (/** @type {string} */ file) => (texts.get(file) ?? (() => app.read(file)))();
  return { files, read };
}

/**
 * The last step: check:kit of the new release judges the result, and what it says of a path without a block is one. A
 * shared file that was merged and has a block `both` gets its lines beside it.
 * @param {Trees} trees @param {Found} found
 * @returns {Block[]}
 */
function checkBlocks(trees, { actions, blocks }) {
  const { files, read } = resultOf(trees, actions);
  const differences = differencesOf({ release: trees.next, found: files, read, mainCard: trees.mainCard });
  const settled = new Set(blocks.flatMap((block) => (block.why === 'both' ? [] : [block.path])));
  return [...differences].flatMap(([file, lines]) =>
    settled.has(file) ? [] : lines.map((line) => ({ path: file, why: /** @type {const} */ ('check:kit'), line })),
  );
}

/** The names of the additions that a release adopted. @param {Release} release */
function adoptedIn(release) {
  const text = release.read(ADOPTED);
  if (text === null) return [];
  const list = objectIn(text)?.get('adopted');
  if (!Array.isArray(list)) throw new Error(`${ADOPTED} has no list of adopted additions`);
  return list.map((/** @type {unknown} */ one) => ({
    key: JSON.stringify(one),
    name: String(entriesOf(one)?.get('name')),
  }));
}

/** @param {Input} input @returns {Note[]} */
function adoptedNotes({ old, next, app }) {
  const before = new Set(adoptedIn(old).map((one) => one.key));
  const names = new Set(adoptedIn(next).flatMap((one) => (before.has(one.key) ? [] : [one.name])));
  return [...names].flatMap((name) => {
    const file = `docs/app-skills/${name}.md`;
    const line = `${shown(file)}: the kit took over an addition to ${shown(name)}. Look whether yours can go.`;
    return app.files.has(file) ? [{ path: file, line }] : [];
  });
}

/** The names of the skills and agents of a release. @param {Release} release */
function namesIn(release) {
  return new Set(
    [...release.files.keys()].flatMap((file) => {
      const found = /^\.claude\/(?:skills\/([^/]+)\/SKILL\.md|agents\/([^/]+)\.md)$/.exec(file);
      return found ? [String(found[1] ?? found[2])] : [];
    }),
  );
}

/** A skill or agent that is gone leaves the addition of the app without a reader. @param {Input} input @returns {Note[]} */
function goneNotes({ old, next, app }) {
  const kept = namesIn(next);
  return [...namesIn(old)].flatMap((name) => {
    const file = `docs/app-skills/${name}.md`;
    if (kept.has(name) || !app.files.has(file)) return [];
    const line = `${shown(file)}: the kit no longer has ${shown(name)}, so nothing reads this file any more. "When updating" says what took its place; move what still counts to it.`;
    return [{ path: file, line }];
  });
}

/** @param {Input} input @param {Action[]} actions */
function generatedAfter({ old, next }, actions) {
  const named = new Set([...ALWAYS_MADE.flatMap((one) => one.files), ...SCHEMA_FILES]);
  const unknown = [...next.files.keys()].find((file) => classIn(next, file) === 'generated' && !named.has(file));
  if (unknown !== undefined) throw new Error(`no command makes ${unknown}`);
  const changed = actions.some((action) => SCHEMA_INPUTS.test(action.path));
  const arrives = SCHEMA_FILES.some(
    (file) => classIn(next, file) === 'generated' && classIn(old, file) !== 'generated',
  );
  const made = changed || arrives ? [...ALWAYS_MADE, SCHEMA_MADE] : ALWAYS_MADE;
  return made.map(({ files, command }) => ({ files: [...files], command }));
}

/** @param {{ path: string }} one @param {{ path: string }} other the order of `.sort()` */
const byPath = (one, other) => Number(one.path > other.path) - Number(one.path < other.path);

/** The seed files of the card on `origin/main` with their birth hashes. @param {string} mainCard */
function bornOn(mainCard) {
  const born = entriesOf(objectIn(mainCard)?.get('seedFiles'));
  if (born === null) throw new Error('the birth card on main has no map of seed files');
  return born;
}

// The names that Windows keeps for itself, up to the first dot.
const DEVICE = /^(?:con|prn|aux|nul|(?:com|lpt)\d)$/i;

/** @param {string} part */
const isPlainPart = (part) =>
  /^[A-Za-z0-9._-]{1,255}$/.test(part) &&
  !part.endsWith('.') &&
  part.toLowerCase() !== '.git' &&
  !DEVICE.test(part.split('.')[0] ?? '');

/**
 * Whether every disk can hold this path under this name (spec kit-update-apply, "Names").
 * @param {string} file
 * @returns {boolean}
 */
export function isPlain(file) {
  return file.split('/').every(isPlainPart);
}

/**
 * The first file of a release that no disk can rely on: it is not plain, or it or a folder above it is the same for a Mac
 * as another path of the release.
 * @param {string[]} files @returns {string | undefined}
 */
export function firstNotPlain(files) {
  const names = [...new Set(files.flatMap((file) => [...foldersOf(file), file]))];
  const count = new Map();
  for (const name of names) count.set(folded(name), (count.get(folded(name)) ?? 0) + 1);
  const shared = (/** @type {string} */ name) => count.get(folded(name)) > 1;
  return [...files].sort().find((file) => !isPlain(file) || [...foldersOf(file), file].some(shared));
}

/**
 * @param {Input} input `app` is the commit to update, `mainCard` the text of the birth card on `origin/main`
 * @returns {Plan}
 */
export function planUpdate(input) {
  const { old, next, mainCard } = input;
  const trees = { ...input, born: bornOn(mainCard) };
  const paths = [...new Set([...old.files.keys(), ...next.files.keys()])].filter((file) => file !== CARD).sort();
  const verdicts = paths.flatMap((file) => {
    const verdict = verdictOf(trees, file);
    return verdict === null ? [] : [/** @type {[string, Verdict]} */ ([file, verdict])];
  });
  const found = carried(trees, verdicts);
  found.actions.push({ path: CARD, why: 'card', do: 'text', text: expectedCard(next.card, mainCard) });
  const deletes = found.actions.filter((action) => action.do === 'delete').sort(byPath);
  const writes = found.actions.filter((action) => action.do !== 'delete').sort(byPath);
  const actions = [...deletes, ...writes];
  return {
    from: old.tag,
    to: next.tag,
    actions,
    blocks: [...found.blocks, ...checkBlocks(trees, found)].sort(byPath),
    notes: [...found.notes, ...adoptedNotes(input), ...goneNotes(input)].sort(byPath),
    seeds: found.seeds,
    generated: generatedAfter(input, actions),
  };
}
