// The three-way merge of a shared file at an update (spec kit-update, "The shared files"). Pure. What an app may have in such
// a file is judged by kit-merged.mjs, never here.
import { isDeepStrictEqual } from 'node:util';
import { entriesOf, objectIn, shown } from './kit-card.mjs';
import { contextOf, counting, entryIn, higherVersion, idIn, isFreeKey, keyedLines } from './kit-merged.mjs';
import { mergedLines, requiredChecks, SECTIONS, TIED_PACKAGES, tiedScripts } from './kit-merged.mjs';

/** @typedef {import('./kit-plan.mjs').Release} Release */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Block} Block */
/** @typedef {import('./kit-plan.mjs').Note} Note */
/** @typedef {{ old: Release, next: Release, app: Tree }} Trees */
/** @typedef {{ text: string | null, notes: Note[], blocks: Block[] }} Merge */
/** The texts of one shared file, and the lists that the app may add to. @typedef {{ was: string, is: string, own: string, may: readonly string[] }} Texts */
/** The result of a merge of one of the three files that are read by their lines. @typedef {{ text: string, notes: Note[] }} Placed */
/** @typedef {(typeof SECTIONS)[number]} Section */

const PACKAGE = 'package.json';
const BLOCK_LINES = 4;

/** @returns {Merge} */
const untouched = () => ({ text: null, notes: [], blocks: [] });

/** @param {string} file @param {string} text @returns {Note} */
const note = (file, text) => ({ path: file, line: `${file}: ${text}` });

/** @param {Release} release @param {string} file */
function textIn(release, file) {
  const text = release.read(file);
  if (text === null) throw new Error(`the release has no file ${file}`);
  return text;
}

/** @param {unknown} value the entries of an object, or none */
const entries = (value) => entriesOf(value) ?? new Map();

/** A value of package.json for a line. Not String(): an object with a `toString` of its own would end the run. */
const written = (/** @type {unknown} */ value) => shown(typeof value === 'string' ? value : JSON.stringify(value));

// --- package.json ---

/** The side that changed a value, or null when both changed it to something else. Undefined is "not there". */
function oneSide(/** @type {unknown} */ was, /** @type {unknown} */ is, /** @type {unknown} */ has) {
  if (isDeepStrictEqual(has, was)) return { value: is };
  if (isDeepStrictEqual(is, was) || isDeepStrictEqual(has, is)) return { value: has };
  return null;
}

/** @param {string} what a key or a script @param {string} tag the old release @returns {Block} */
const bothBlock = (what, tag) => ({
  path: PACKAGE,
  why: 'both',
  line: `${PACKAGE}: you and the kit both changed ${what}. Put back what ${tag} has there, or take it out when that has nothing. Make your change again after the update.`,
});

/**
 * Merges the values of one object. A closed one takes that of the kit only where the app left it alone, and the check of
 * the new release names the rest; any other takes the change of one side.
 * @param {{ was: Map<string, unknown>, is: Map<string, unknown>, has: Map<string, unknown> }} sides
 * @param {{ closed: (name: string) => boolean, both: (name: string) => Block }} rule
 */
function mergeValues({ was, is, has }, { closed, both }) {
  /** @type {Map<string, unknown>} */
  const values = new Map();
  /** @type {Block[]} */
  const blocks = [];
  // The order of the kit first, then what only the app has.
  for (const name of new Set([...is.keys(), ...has.keys()])) {
    const [before, after, own] = [was.get(name), is.get(name), has.get(name)];
    let side = oneSide(before, after, own);
    if (closed(name)) side = { value: isDeepStrictEqual(own, before) ? after : own };
    if (side === null) blocks.push(both(name));
    const value = side === null ? own : side.value;
    if (value !== undefined) values.set(name, value);
  }
  return { values, blocks };
}

/** Where a release has each package; `dependencies` counts, as for pnpm. @param {Map<string, unknown>} top */
function placed(top) {
  /** @type {Map<string, { where: Section, version: unknown }>} */
  const found = new Map();
  for (const where of SECTIONS) {
    for (const [name, version] of entries(top.get(where))) {
      if (!found.has(name)) found.set(name, { where, version });
    }
  }
  return found;
}

/**
 * The version of a package of the kit that the app has: the change of one side, or the higher of both.
 * @param {{ name: string, was: unknown, is: unknown, has: unknown }} versions @param {Note[]} notes
 */
function versionOf({ name, was, is, has }, notes) {
  if (TIED_PACKAGES.has(name)) {
    if (has !== undefined && has !== is && has !== was) {
      notes.push(note(PACKAGE, `${shown(name)} becomes ${written(is)} of the kit. You had ${written(has)}.`));
    }
    return is;
  }
  if (has === undefined) return is;
  const side = oneSide(was, is, has);
  if (side !== null) return side.value;
  const higher = typeof has === 'string' && typeof is === 'string' ? higherVersion(has, is) : null;
  // Not comparable: that of the app stays, and the check of the new release says what to write.
  if (higher === null) return has;
  const line = `${shown(name)} becomes ${shown(higher)}, the higher one. You had ${written(has)}, the kit has ${written(is)}.`;
  notes.push(note(PACKAGE, line));
  return higher;
}

/** @param {string} name @param {unknown} version */
const droppedNote = (name, version) =>
  note(
    PACKAGE,
    `${shown(name)} ${written(version)} goes: the kit no longer has it. Add it again when your own code uses it.`,
  );

/** @param {string} name */
const movedNote = (name) =>
  note(
    PACKAGE,
    `${shown(name)} moves to devDependencies, as the kit has it. The production image does not install it.`,
  );

/**
 * A package that the kit no longer has goes out of both sections.
 * @param {Record<Section, Map<string, unknown>>} sections @param {string} name @param {Note[]} notes
 */
function drop(sections, name, notes) {
  for (const where of SECTIONS) {
    if (sections[where].has(name)) notes.push(droppedNote(name, sections[where].get(name)));
    sections[where].delete(name);
  }
}

/**
 * Both sections of packages of the app after the update.
 * @param {{ was: Map<string, unknown>, is: Map<string, unknown>, own: Map<string, unknown> }} tops
 * @param {Note[]} notes
 */
function mergePackages({ was, is, own }, notes) {
  const [before, after] = [placed(was), placed(is)];
  const sections = {
    dependencies: new Map(entries(own.get('dependencies'))),
    devDependencies: new Map(entries(own.get('devDependencies'))),
  };
  const { dependencies, devDependencies } = sections;
  for (const name of new Set([...after.keys(), ...before.keys()])) {
    const kit = after.get(name);
    if (kit === undefined) {
      drop(sections, name, notes);
      continue;
    }
    if (dependencies.has(name) && devDependencies.has(name)) {
      const gone = written(devDependencies.get(name));
      notes.push(note(PACKAGE, `${shown(name)} ${gone} in devDependencies goes: it stood in both sections.`));
    }
    const has = dependencies.has(name) ? dependencies.get(name) : devDependencies.get(name);
    // A package that the app took out stays out; the check of the new release names it.
    if (has === undefined && before.has(name) && !TIED_PACKAGES.has(name)) continue;
    const version = versionOf({ name, was: before.get(name)?.version, is: kit.version, has }, notes);
    if (kit.where === 'devDependencies' && dependencies.has(name)) notes.push(movedNote(name));
    dependencies.delete(name);
    devDependencies.delete(name);
    sections[kit.where].set(name, version);
  }
  return sections;
}

/** The package.json of the app, or null when it cannot be merged: the check of the new release then names it. */
function mergeable(/** @type {string | null} */ text) {
  const own = text === null ? null : objectIn(text);
  if (own === null || `${JSON.stringify(Object.fromEntries(own), null, 2)}\n` !== text) return null;
  const sections = ['scripts', ...SECTIONS];
  return sections.every((key) => !own.has(key) || entriesOf(own.get(key)) !== null) ? own : null;
}

/**
 * The scripts of the kit that go from the app: in the old release and in the app, not in the result.
 * @param {{ was: Map<string, unknown>, own: Map<string, unknown> }} scripts @param {Map<string, unknown>} values
 */
const goneScripts = ({ was, own }, values) =>
  [...was.keys()]
    .filter((name) => own.has(name) && !values.has(name))
    .map((name) => note(PACKAGE, `the script ${shown(name)} goes: the kit no longer has it.`));

/** The scripts after the update; the check of the new release says which are tied. */
function mergeScripts(
  /** @type {Trees} */ { old, next, app },
  /** @type {{ was: Map<string, unknown>, is: Map<string, unknown>, own: Map<string, unknown> }} */ { was, is, own },
) {
  const scripts = entries(is.get('scripts'));
  const input = { classes: next.classes, appMayAdd: next.appMayAdd, release: next.read, result: app.read };
  const tied = tiedScripts(scripts, input);
  const sides = { was: entries(was.get('scripts')), is: scripts, has: entries(own.get('scripts')) };
  const merged = mergeValues(sides, {
    closed: (name) => tied.has(name),
    both: (name) => bothBlock(`script ${shown(name)}`, old.tag),
  });
  return { ...merged, notes: goneScripts({ was: sides.was, own: sides.has }, merged.values) };
}

/** @param {Release} release */
function packageOf(release) {
  const object = objectIn(textIn(release, PACKAGE));
  if (object === null) throw new Error(`${PACKAGE} of the release is no JSON object`);
  return object;
}

/** @param {Trees} trees @returns {Merge} */
function mergePackage(trees) {
  const text = trees.app.read(PACKAGE);
  const own = mergeable(text);
  if (own === null) return untouched();
  const [was, is] = [packageOf(trees.old), packageOf(trees.next)];
  const tops = { was, is, own };
  const apart = new Set(['scripts', ...SECTIONS]);
  const rest = (/** @type {Map<string, unknown>} */ top) => new Map([...top].filter(([key]) => !apart.has(key)));
  const keys = mergeValues(
    { was: rest(was), is: rest(is), has: rest(own) },
    { closed: (key) => !isFreeKey(key), both: (key) => bothBlock(shown(key), trees.old.tag) },
  );
  const scripts = mergeScripts(trees, tops);
  const notes = [...scripts.notes];
  const sections = mergePackages(tops, notes);
  const values = new Map(keys.values);
  values.set('scripts', Object.fromEntries(scripts.values));
  for (const where of SECTIONS) {
    values.set(where, Object.fromEntries([...sections[where].keys()].sort().map((n) => [n, sections[where].get(n)])));
  }
  const order = [...new Set([...is.keys(), ...own.keys()])];
  const merged = Object.fromEntries(order.flatMap((key) => (values.has(key) ? [[key, values.get(key)]] : [])));
  const changed = !isDeepStrictEqual(merged, Object.fromEntries(own));
  const out = changed ? `${JSON.stringify(merged, null, 2)}\n` : null;
  return { text: out, notes, blocks: [...keys.blocks, ...scripts.blocks] };
}

// --- the files that are read by their lines ---

/**
 * The note on an own entry that the kit now has, with both forms when they are not literally the same.
 * @param {string} file @param {string} entry
 * @param {{ own: readonly string[], kit: readonly string[] }} lines
 */
function goesNote(file, entry, { own, kit }) {
  const quoted = (/** @type {readonly string[]} */ of) => of.map((line) => shown(line.trim())).join(', ');
  const differs = isDeepStrictEqual(own, kit) ? '' : ` You had ${quoted(own)}, the kit has ${quoted(kit)}.`;
  return note(file, `your own ${shown(entry)} goes: the kit has it now.${differs}`);
}

/** @param {string} file @param {readonly string[]} comments */
const lostNotes = (file, comments) =>
  comments.map((line) => note(file, `your comment does not come along: ${shown(line.trim())}`));

/**
 * The lines that count of a text of the app, in order, each with the own comments directly above it; `loose` are the own
 * comments above none. A blank line or a comment of the kit ends what stands directly above.
 * @param {string} own @param {string} was the text of the old release: its comments are the kit's
 */
function commented(own, was) {
  const kits = new Set(was.split('\n'));
  /** @type {{ line: string, above: string[] }[]} */
  const lines = [];
  /** @type {string[]} */
  const loose = [];
  /** @type {string[]} */
  let above = [];
  for (const line of own.split('\n')) {
    if (counting(line).length > 0) {
      lines.push({ line, above });
      above = [];
    } else if (line.trim().startsWith('#') && !kits.has(line)) above.push(line);
    else {
      loose.push(...above);
      above = [];
    }
  }
  return { lines, loose: [...loose, ...above] };
}

/** The lines of the app that are not of the old release, each with its place in the list. */
function ownKeyed(/** @type {Texts} */ { was, own, may }) {
  /** @type {Map<string, number>} */
  const open = new Map();
  for (const { id } of keyedLines(was, may)) open.set(id, (open.get(id) ?? 0) + 1);
  const { lines, loose } = commented(own, was);
  const keyed = keyedLines(own, may);
  const added = lines.flatMap(({ line, above }, at) => {
    const one = keyed[at];
    if (one === undefined) return [];
    const left = open.get(one.id) ?? 0;
    open.set(one.id, left - 1);
    if (left <= 0) return [{ keyed: one, line, above }];
    loose.push(...above);
    return [];
  });
  return { added, loose };
}

/** The name under which a list holds an entry once: in allowBuilds the package, in the others with its versions. */
const listed = (/** @type {{ list: string, name: string, text: string }} */ { list, name, text }) =>
  `${list}\n${list === 'allowBuilds' ? name : text}`;

/**
 * What of the own lines comes along, per list with an own entry: the entries with their comments, and the app's own header
 * of a list that the kit does not have. What the kit has now is named.
 * @param {string} file @param {Texts} texts
 */
function ownEntries(file, texts) {
  const kit = keyedLines(texts.is, texts.may);
  const headers = new Set(kit.map((one) => one.header));
  const has = new Map(
    kit.flatMap((one) => {
      const entry = entryIn(one);
      return entry === null ? [] : [[listed(entry), one.line]];
    }),
  );
  const { added, loose } = ownKeyed(texts);
  /** @type {Map<string, { header: string[], entries: string[] }>} */
  const lists = new Map();
  /** @type {Note[]} */
  const notes = [];
  for (const { keyed, line, above } of added) {
    const entry = entryIn(keyed);
    const list = keyed.header ?? entry?.list;
    if (list === undefined) throw new Error(`${file} has a line of the app that is no entry`);
    const found = lists.get(list) ?? { header: [], entries: [] };
    lists.set(list, found);
    const theirs = entry === null ? undefined : has.get(listed(entry));
    if (entry !== null && theirs !== undefined) notes.push(goesNote(file, entry.text, { own: [line], kit: [theirs] }));
    if (theirs !== undefined || (entry === null && headers.has(list))) loose.push(...above);
    else (entry === null ? found.header : found.entries).push(...above, line);
  }
  for (const [list, { header, entries: added }] of lists) {
    if (added.length > 0) continue;
    loose.push(...header.slice(0, -1));
    lists.delete(list);
  }
  return { lists, notes: [...notes, ...lostNotes(file, loose)] };
}

/** pnpm-workspace.yaml: the own entries after the last entry of the kit in their list. @returns {Placed} */
function placedInWorkspace(/** @type {string} */ file, /** @type {Texts} */ texts) {
  const { lists, notes } = ownEntries(file, texts);
  const lines = texts.is.replace(/\n$/, '').split('\n');
  const keyed = keyedLines(texts.is, texts.may);
  const places = lines.flatMap((line, at) => (counting(line).length > 0 ? [at] : []));
  /** @type {Map<number, string[]>} */
  const after = new Map();
  /** @type {string[]} */
  const atEnd = [];
  for (const [list, { header, entries: added }] of lists) {
    const at = places[keyed.findLastIndex((one) => one.list === list)];
    // A list that the new release does not have needs a header, also when that was the kit's until now.
    if (at === undefined) atEnd.push(...(header.length > 0 ? header : [`${list}:`]), ...added);
    else after.set(at, added);
  }
  const merged = lines.flatMap((line, at) => [line, ...(after.get(at) ?? [])]);
  return { text: `${[...merged, ...atEnd].join('\n')}\n`, notes };
}

/** The [[IgnoredVulns]] blocks of the kit by id. @param {string} text */
function blocksById(text) {
  const lines = counting(text);
  return new Map(
    lines.flatMap((line, at) => {
      const id = idIn(line);
      return id === null ? [] : [[id, lines.slice(at - 1, at - 1 + BLOCK_LINES)]];
    }),
  );
}

/** osv-scanner.toml: the own blocks after those of the kit. @returns {Placed} */
function placedInOsv(/** @type {string} */ file, /** @type {Texts} */ { was, is, own }) {
  const { lines, loose } = commented(own, was);
  const start = counting(was).length;
  for (const { above } of lines.slice(0, start)) loose.push(...above);
  const added = lines.slice(start);
  const kit = blocksById(is);
  /** @type {Note[]} */
  const notes = [];
  let text = is;
  for (let at = 0; at < added.length; at += BLOCK_LINES) {
    const block = added.slice(at, at + BLOCK_LINES);
    const mine = block.map(({ line }) => line);
    const id = mine.map(idIn).find((one) => one !== null) ?? '';
    const theirs = kit.get(id);
    const [first, ...inside] = block;
    for (const { above } of theirs === undefined ? inside : block) loose.push(...above);
    if (theirs === undefined) text += `\n${[...(first?.above ?? []), ...mine].join('\n')}\n`;
    else notes.push(goesNote(file, id, { own: mine, kit: theirs }));
  }
  return { text, notes: [...notes, ...lostNotes(file, loose)] };
}

/** The required checks of a ruleset that passed the check of the old release. @param {string} text */
const checksIn = (text) => requiredChecks(objectIn(text));

/** A required check on one line, in the layout of the kit. @param {unknown} check */
const row = (check) =>
  `{ ${[...entries(check)].map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(', ')} }`;

/**
 * The text of the kit with these rows after its last check. Not written with JSON.stringify: Prettier refuses that form.
 * @param {string} is @param {readonly string[]} rows
 */
function withRows(is, rows) {
  const last = contextOf(checksIn(is).at(-1));
  const lines = is.split('\n');
  const at = lines.findLastIndex((line) => {
    const check = objectIn(line.trim().replace(/,$/, ''));
    return check !== null && contextOf(Object.fromEntries(check)) === last;
  });
  const line = lines[at];
  if (line === undefined) throw new Error('the ruleset of the release has not one line per required check');
  const indent = ' '.repeat(line.length - line.trimStart().length);
  lines[at] = [line, ...rows.map((one) => `${indent}${one}`)].join(',\n');
  return lines.join('\n');
}

/** ruleset.json: the own checks after the last one of the kit. @returns {Placed} */
function placedInRuleset(/** @type {string} */ file, /** @type {Texts} */ { was, is, own }) {
  const open = checksIn(was);
  const added = checksIn(own).filter((check) => {
    const at = open.findIndex((one) => isDeepStrictEqual(one, check));
    if (at === -1) return true;
    open.splice(at, 1);
    return false;
  });
  const kit = new Map(checksIn(is).map((check) => [contextOf(check), check]));
  /** @type {Note[]} */
  const notes = [];
  /** @type {string[]} */
  const rows = [];
  for (const check of added) {
    const theirs = kit.get(contextOf(check));
    const mine = row({ context: contextOf(check), integration_id: entries(check).get('integration_id') });
    if (theirs === undefined) rows.push(mine);
    else {
      const literal = isDeepStrictEqual(check, theirs) ? mine : row(theirs);
      notes.push(goesNote(file, contextOf(check), { own: [mine], kit: [literal] }));
    }
  }
  return { text: rows.length === 0 ? is : withRows(is, rows), notes };
}

/** @type {ReadonlyMap<string, (file: string, texts: Texts) => Placed>} */
const PLACING = new Map([
  ['pnpm-workspace.yaml', placedInWorkspace],
  ['osv-scanner.toml', placedInOsv],
  ['.github/ruleset.json', placedInRuleset],
]);

/**
 * The other three: the app may only have added entries to what the old release has, and those move to the new text.
 * @param {string} file @param {Trees} trees
 * @returns {Merge}
 */
function mergeEntries(file, { old, next, app }) {
  const [was, is, own] = [textIn(old, file), textIn(next, file), app.read(file)];
  if (was === is || own === null) return untouched();
  const may = old.appMayAdd.get(file) ?? [];
  // Only this file, against the old release: a line of the kit that the app changed would else quietly come back.
  const lines = mergedLines({
    classes: new Map([[file, /** @type {const} */ ('merged')]]),
    appMayAdd: new Map([[file, may]]),
    release: old.read,
    result: app.read,
  }).get(file);
  if (lines !== undefined) {
    const blocks = lines.map((line) => ({ path: file, why: /** @type {const} */ ('check:kit'), line }));
    return { ...untouched(), blocks };
  }
  const place = PLACING.get(file);
  if (place === undefined) throw new Error(`no merge for the shared file ${file}`);
  const { text, notes } = place(file, { was, is, own, may });
  return { text: text === own ? null : text, notes, blocks: [] };
}

/**
 * @param {string} file the path of a shared file
 * @param {Trees} trees
 * @returns {Merge} `text` is null when the file stays as the app has it
 */
export function mergeShared(file, trees) {
  if (trees.next.classes.get(file) !== 'merged') throw new Error(`${file} is no shared file`);
  return file === PACKAGE ? mergePackage(trees) : mergeEntries(file, trees);
}
