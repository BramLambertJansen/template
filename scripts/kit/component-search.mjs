// The component search (docs/template/specs/component-search.md): the index of the components with their `@purpose`
// line, the matching and the answer. `code-map.mjs --components` loads it, and check:catalog reads the lines through it.
// Ships to apps. It does not import code-map.mjs: that file ends in a top-level await, so a cycle would never finish.
import { Buffer } from 'node:buffer';
import ts from 'typescript';
import { barrelExports, canonical, discover, kitExports, relativeFile, uiSource, walk } from './catalog-source.ts';

export const MAX_OWN = 8;
export const MAX_FRAMEWORK = 8;
export const MAX_IN_SCREEN = 4;
export const MAX_USERS = 2;
export const MAX_PURPOSE_CHARS = 160;
const MIN_PURPOSE_WORDS = 3;

const OWN_FOLDER = 'src/web/ui/';
const SCREENS = 'src/web/features/';
const ROUTES = 'src/web/routes/';
const CATALOGUE = /^src\/web\/features\/(design-system|app-examples)\//;
const BARRELS = new Set(['src/web/ui/index.ts', 'src/web/ui/kit.ts']);
const TEST_HELP = /(^|\/)testing\.tsx?$/;
const FILLER = new Set('a an and any are for from in into is it of on or that the this to when with'.split(' '));
const NOT_SHARED =
  'Not shared yet. If it fits, propose to move it to src/web/ui (skill new-component); do not copy it.';
const NO_KIT = '✗ src/web/ui/kit.ts is missing: the components of the framework cannot be found\n';
const ONLY_SCREEN = 'Nothing shared matches by purpose; try other words, or leave them out for all names';

/** @typedef {import('./catalog-source.ts').UiSource} UiSource */
/** @typedef {import('./catalog-source.ts').UiComponent} UiComponent */
/** @typedef {'own' | 'framework' | 'in a screen'} GroupName */
/**
 * `purpose` null: no tag. `users` is filled by `countUsers`.
 * @typedef {{ component: UiComponent, symbol: import('typescript').Symbol, group: GroupName, names: string[],
 *   purpose: string | null, users: string[] }} Entry
 */
/** @typedef {{ words: string[], all: boolean, json: boolean, command: string, allFlag: string }} Call */
/**
 * What code-map.mjs hands over.
 * @typedef {{ root: string, keyOf: (word: string) => string, partsOf: (text: string) => string[], test: RegExp,
 *   maxBytes: number, maxMessage: number }} Tools
 */

// ---------------------------------------------------------------------------------------------------------------------
// The line

/** @param {import('typescript').Declaration} declaration @returns {string | null} the text after `@purpose`, or null */
function purposeOf(declaration) {
  const tag = ts.getJSDocTags(declaration).find((item) => item.tagName.text === 'purpose');
  if (tag === undefined) return null;
  // TypeScript ends the text at ` @` without a word; then the line as written is kept, which `purposeFault` refuses.
  const written = /@purpose\b(.*?)(?:\*\/|$)/m.exec(tag.parent.getText())?.[1] ?? '';
  return /\s@/.test(written) ? written.trim() : (ts.getTextOfJSDocComment(tag.comment) ?? '').trim();
}

/**
 * The rule of the `@purpose` line, also of a reason in the style book: at least three words that are not in the name.
 * @param {string} text @param {string} name @param {(text: string) => string[]} keysOf
 */
export function saysEnough(text, name, keysOf) {
  const inName = new Set(keysOf(name));
  return new Set(keysOf(text).filter((key) => !inName.has(key))).size >= MIN_PURPOSE_WORDS;
}

/**
 * @param {string} name @param {string | null} purpose @param {(text: string) => string[]} keysOf
 * @returns {'missing' | 'wrong' | null}
 */
function purposeFault(name, purpose, keysOf) {
  if (purpose === null) return 'missing';
  const oneLine = !purpose.includes('\n') && !/(^|\s)@/.test(purpose);
  const good =
    oneLine && purpose.length <= MAX_PURPOSE_CHARS && saysEnough(purpose.replaceAll('Also:', ' '), name, keysOf);
  return good ? null : 'wrong';
}

// ---------------------------------------------------------------------------------------------------------------------
// The index

/**
 * The components of a file that it declares itself, each once: `export default Imported` belongs to the other file, and
 * `export default Declared` names one that is there already.
 * @param {UiSource} source @param {import('typescript').SourceFile} file
 */
function declaredIn({ root, checker }, file) {
  const seen = new Set();
  return discover({ root, checker, file }).flatMap((component) => {
    const symbol = canonical(checker, component.symbol);
    const elsewhere = symbol?.declarations?.every((node) => node.getSourceFile() !== file);
    if (symbol === undefined || elsewhere === true || seen.has(symbol)) return [];
    seen.add(symbol);
    return [{ component, symbol }];
  });
}

/**
 * The components of the framework (exported by kit.ts) and the app's own (exported from a file of src/web/ui).
 * @param {UiSource} source @returns {Entry[]}
 */
function sharedEntries(source) {
  const kit = kitExports(source) ?? new Map();
  const app = barrelExports(source);
  const seen = new Set();
  return source.components.flatMap((component) => {
    const symbol = canonical(source.checker, component.symbol);
    if (symbol === undefined || seen.has(symbol)) return [];
    const inKit = kit.get(symbol);
    const own = component.source.startsWith(OWN_FOLDER) && component.isPublic;
    if (inKit === undefined && !own) return [];
    seen.add(symbol);
    const imported = inKit ?? app.get(symbol) ?? [];
    const declared = imported.includes(component.name) ? [component.name] : [];
    const names = imported.length === 0 ? [component.name] : [...new Set([...declared, ...imported])];
    /** @type {GroupName} */
    const group = inKit === undefined ? 'own' : 'framework';
    return [{ component, symbol, group, names, purpose: purposeOf(component.top), users: [] }];
  });
}

/**
 * Calls `visit` for every name in the code of a file, outside import and export statements.
 * @param {UiSource} source @param {import('typescript').SourceFile} file
 * @param {(symbol: import('typescript').Symbol) => void} visit
 */
function references({ checker }, file, visit) {
  const code = file.statements.filter(
    (statement) =>
      !ts.isImportDeclaration(statement) &&
      !ts.isExportDeclaration(statement) &&
      !(ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)),
  );
  for (const statement of code) {
    walk(statement, (node) => {
      // A component is used under a name with a capital, also a renamed one; asking the checker for the rest costs seconds.
      if (!ts.isIdentifier(node) || !/^[A-Z]/.test(node.text)) return;
      const shorthand = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node;
      const local = shorthand
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const symbol = canonical(checker, local);
      if (symbol !== undefined) visit(symbol);
    });
  }
}

/** @param {UiSource} source @returns {Set<import('typescript').Symbol>} what a route file refers to: the pages */
function routed(source) {
  const found = new Set();
  for (const file of source.files) {
    if (!relativeFile(source.root, file.fileName).startsWith(ROUTES)) continue;
    walk(file, (node) => {
      if (!ts.isIdentifier(node)) return;
      const symbol = canonical(source.checker, source.checker.getSymbolAtLocation(node));
      if (symbol !== undefined) found.add(symbol);
    });
  }
  return found;
}

/**
 * The components that still live in one screen: no page, no test and not of the catalogue.
 * @param {UiSource} source @param {RegExp} test @returns {Entry[]}
 */
function screenEntries(source, test) {
  const pages = routed(source);
  return source.files.flatMap((file) => {
    const rel = relativeFile(source.root, file.fileName);
    if (!rel.startsWith(SCREENS) || CATALOGUE.test(rel) || test.test(rel) || TEST_HELP.test(rel)) return [];
    return declaredIn(source, file).flatMap(({ component, symbol }) => {
      if (pages.has(symbol)) return [];
      /** @type {GroupName} */
      const group = 'in a screen';
      return [{ component, symbol, group, names: [component.name], purpose: null, users: [] }];
    });
  });
}

/** Screens and routes are named first. @param {string} a @param {string} b */
function screensFirst(a, b) {
  const rank = (/** @type {string} */ file) => (file.startsWith(SCREENS) || file.startsWith(ROUTES) ? 0 : 1);
  return rank(a) - rank(b) || compare(a, b);
}

/** @param {string} a @param {string} b */
function compare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Fills `users` with the files that refer to a component. @param {UiSource} source @param {Entry[]} entries @param {RegExp} test */
function countUsers(source, entries, test) {
  const users = new Map(entries.map((entry) => [entry.symbol, new Set()]));
  for (const file of source.files) {
    const rel = relativeFile(source.root, file.fileName);
    const skipped =
      BARRELS.has(rel) || CATALOGUE.test(rel) || rel.startsWith('src/web/dev/') || rel.endsWith('.gen.ts');
    if (skipped || test.test(rel) || TEST_HELP.test(rel)) continue;
    references(source, file, (symbol) => users.get(symbol)?.add(rel));
  }
  for (const entry of entries) {
    const found = [...(users.get(entry.symbol) ?? [])].filter((file) => file !== entry.component.source);
    entry.users = found.sort(screensFirst);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The check

/**
 * What check:catalog says about the lines: a shared component without a good one is an error. A part such as `Table.Row`
 * has the line of its parent. `own`: the app's own components, under the name that screens import (spec style-book).
 * @param {UiSource} source @param {(text: string) => string[]} keysOf
 * @returns {{ errors: string[], own: { name: string, file: string }[] }}
 */
export function purposeReport(source, keysOf) {
  const parents = new Map();
  for (const entry of sharedEntries(source)) {
    if (!parents.has(entry.component.top)) parents.set(entry.component.top, entry);
  }
  const entries = /** @type {Entry[]} */ ([...parents.values()]);
  const upToDot = (/** @type {string} */ full) => full.split('.')[0] ?? full;
  const errors = entries.flatMap(({ component, purpose }) => {
    const name = upToDot(component.name);
    const fault = purposeFault(name, purpose, keysOf);
    if (fault === null) return [];
    return fault === 'missing'
      ? [`${name}: no @purpose line above it (${component.source})`]
      : [
          `${name}: the @purpose line needs one line of at most ${String(MAX_PURPOSE_CHARS)} characters with three words that are not in the name (${component.source})`,
        ];
  });
  // `export * as Charts` gives the components of a file one name: one entry.
  const own = new Map(
    entries
      .filter(({ group }) => group === 'own')
      .map(({ component, names }) => ({ name: upToDot(names[0] ?? component.name), file: component.source }))
      .map((entry) => [entry.name, entry]),
  );
  return { errors, own: [...own.values()] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Matching

// Endings with the number of letters that must stay.
const ENDINGS = /** @type {const} */ ([
  ['at', 5],
  ['ing', 3],
  ['ion', 3],
  ['ed', 3],
  ['er', 3],
  ['e', 3],
]);

/** @param {string} word one round of the steps after `keyOf` */
function cut(word) {
  const ending = ENDINGS.find(([end, stays]) => word.endsWith(end) && word.length - end.length >= stays);
  const stem = (ending === undefined ? word : word.slice(0, -ending[0].length)).replace(/([b-df-hj-np-tv-z])i$/, '$1y');
  const double = /([b-df-hj-np-tv-z])\1$/.exec(stem)?.[1];
  const goes = double !== undefined && double !== 's' && (double !== 'l' || stem.length > 5);
  return goes ? stem.slice(0, -1) : stem;
}

/** The key that a question and a component are compared on. @param {string} word @param {Tools['keyOf']} keyOf */
function stemOf(word, keyOf) {
  let current = word;
  for (;;) {
    const next = cut(keyOf(current));
    if (next === current) return current;
    current = next;
  }
}

/** The words of a text after step 1 (`keys`) and after all steps (`stems`). @param {string[]} texts @param {Tools} tools */
function wordsOf(texts, { keyOf, partsOf }) {
  const keys = new Set(texts.flatMap(partsOf).map(keyOf));
  return { keys, stems: new Set([...keys].map((key) => stemOf(key, keyOf))) };
}

/** @param {string[]} words as typed @param {Tools} tools @returns {Map<string, string[]>} stem to its keys */
function question(words, { keyOf, partsOf }) {
  const asked = new Map();
  for (const part of words.flatMap(partsOf)) {
    if (FILLER.has(part)) continue;
    const key = keyOf(part);
    const stem = stemOf(key, keyOf);
    asked.set(stem, [...(asked.get(stem) ?? []), key]);
  }
  return asked;
}

/** @param {Entry} entry @param {Map<string, string[]>} asked @param {Tools} tools */
function score(entry, asked, tools) {
  const { component, group, names } = entry;
  const inName = wordsOf(names, tools);
  const rest = group === 'in a screen' ? [] : Object.values(component.variants).flat();
  const line = group === 'in a screen' ? '' : (entry.purpose ?? '').replaceAll('Also:', ' ');
  const all = wordsOf([...names, line, ...rest], tools);
  const matched = [...asked.keys()].filter((stem) => all.stems.has(stem));
  return {
    entry,
    matched: matched.length,
    exact: matched.filter((stem) => asked.get(stem)?.some((key) => all.keys.has(key))).length,
    inName: matched.filter((stem) => inName.stems.has(stem)).length,
  };
}

/**
 * A part is a hit of its own only when a word of the question is in its own name. `parents`: the names in the group.
 * @param {Entry} entry @param {Set<string>} parents @param {{ asked: Map<string, string[]>, tools: Tools }} query
 */
function partAsked({ component }, parents, { asked, tools }) {
  const at = component.name.lastIndexOf('.');
  if (at === -1 || !parents.has(component.name.slice(0, at))) return true;
  return [...wordsOf([component.name.slice(at + 1)], tools).stems].some((stem) => asked.has(stem));
}

/**
 * The hits of one group: most matching words first, and only those with at most one less.
 * @param {Entry[]} entries @param {Map<string, string[]>} asked @param {Tools} tools
 */
function ranked(entries, asked, tools) {
  const parents = new Set(entries.map(({ component }) => component.name));
  const scored = entries
    .filter((entry) => partAsked(entry, parents, { asked, tools }))
    .map((entry) => score(entry, asked, tools))
    .filter(({ matched }) => matched > 0);
  const most = Math.max(0, ...scored.map(({ matched }) => matched));
  return scored
    .filter(({ matched }) => matched >= most - 1)
    .sort(
      (a, b) =>
        b.matched - a.matched ||
        b.exact - a.exact ||
        b.inName - a.inName ||
        b.entry.users.length - a.entry.users.length ||
        compare(a.entry.component.name, b.entry.component.name) ||
        compare(a.entry.component.source, b.entry.component.source),
    )
    .map(({ entry }) => entry);
}

// ---------------------------------------------------------------------------------------------------------------------
// The answer to a search

const GROUPS = /** @type {const} */ ([
  ['own', MAX_OWN],
  ['framework', MAX_FRAMEWORK],
  ['in a screen', MAX_IN_SCREEN],
]);

/** What a hit says; a component in a screen only its name and place. @param {Entry} entry @param {boolean} all */
function hitOf({ component, group, names, purpose, users }, all) {
  const file = component.declaration.getSourceFile();
  const line = file.getLineAndCharacterOfPosition(component.declaration.getStart()).line + 1;
  const place = { names, path: component.source, line };
  if (group === 'in a screen') return place;
  const text = [...(purpose ?? '').replace(/\s+/g, ' ')].slice(0, MAX_PURPOSE_CHARS).join('');
  return {
    ...place,
    purpose: text === '' ? null : text,
    variants: component.variants,
    usedBy: users.length,
    users: all ? users : users.slice(0, MAX_USERS),
  };
}

/** @param {ReturnType<typeof hitOf>} hit */
function hitLine(hit) {
  const place = `${hit.path}:${String(hit.line)}`;
  if (!('usedBy' in hit)) return `- ${hit.names.join(', ')} · ${place}`;
  const variants = Object.entries(hit.variants).map(([name, values]) => `${name}=${values.join('|')}`);
  const users = [...hit.users];
  if (hit.usedBy > users.length) users.push(`+${String(hit.usedBy - users.length)}`);
  const used = hit.usedBy === 0 ? 'used nowhere' : `used by ${String(hit.usedBy)} (${users.join(', ')})`;
  const parts = [hit.names.join(', '), hit.purpose ?? 'no @purpose line', place, ...variants, used];
  return `- ${parts.join(' · ')}`;
}

/** @typedef {{ name: GroupName, found: number, total: number, hits: ReturnType<typeof hitOf>[] }} Group */

/** @param {Entry[]} entries @param {Map<string, string[]>} asked @param {{ call: Call, tools: Tools }} context */
function searchGroups(entries, asked, { call, tools }) {
  return GROUPS.map(([name, limit]) => {
    const members = entries.filter(({ group }) => group === name);
    const found = ranked(members, asked, tools);
    const shown = call.all ? found : found.slice(0, limit);
    return { name, found: found.length, total: members.length, hits: shown.map((entry) => hitOf(entry, call.all)) };
  });
}

/** @param {string[]} lines */
const joined = (lines) => `${lines.join('\n')}\n`;

/**
 * The text within the byte limit: as in the code map, the last line of the group with the most lines goes first.
 * @param {Group[]} groups @param {{ call: Call, tools: Tools }} context
 */
function answerText(groups, { call, tools }) {
  const blocks = groups.map((group) => ({ ...group, lines: group.hits.map(hitLine) }));
  const onlyScreen = groups.every((group) => (group.name === 'in a screen') === group.found > 0);
  for (;;) {
    const text = joined([
      ...blocks.flatMap(({ name, found, total, lines }) => {
        const left = found - lines.length;
        return [
          `${name} (${String(found)} of ${String(total)})`,
          ...lines,
          ...(left > 0 ? [`… ${String(left)} more in ${name}: ${call.allFlag}`] : []),
          ...(name === 'in a screen' && found > 0 ? [NOT_SHARED] : []),
        ];
      }),
      ...(onlyScreen ? [ONLY_SCREEN] : []),
    ]);
    const most = Math.max(...blocks.map((block) => block.lines.length));
    if (call.all || most === 0 || Buffer.byteLength(text) <= tools.maxBytes) return text;
    blocks.findLast((block) => block.lines.length === most)?.lines.pop();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The overview

/**
 * The lists of the overview, in their order; `cut` says which loses its names first when it does not fit.
 * @param {Entry[]} entries @param {(text: string) => string[]} keysOf
 */
function overviewLists(entries, keysOf) {
  const inGroup = (/** @type {GroupName} */ name) => entries.filter(({ group }) => group === name);
  const own = inGroup('own');
  const lineless = own.filter(
    ({ component, purpose }) => purposeFault(component.name.split('.')[0] ?? '', purpose, keysOf) !== null,
  );
  return [
    { title: 'Own components', cut: 4, members: own },
    { title: 'Framework components', cut: 1, members: inGroup('framework') },
    { title: 'In a screen', cut: 0, members: inGroup('in a screen') },
    { title: 'Own, used nowhere', cut: 3, members: own.filter(({ users }) => users.length === 0) },
    { title: 'Own, no good @purpose line', cut: 2, members: lineless },
  ].map(({ title, cut: order, members }) => {
    // A name that is in two screens counts twice and is written once.
    const times = new Map();
    for (const { names } of members) times.set(names[0], (times.get(names[0]) ?? 0) + 1);
    const names = [...times.keys()].sort(compare);
    return { title, cut: order, count: members.length, names, times, shown: names.length };
  });
}

/** @typedef {ReturnType<typeof overviewLists>[number]} List */

/** @param {List} list @param {Call} call */
function listLine({ title, count, names, times, shown }, call) {
  const left = count - names.slice(0, shown).reduce((sum, name) => sum + times.get(name), 0);
  const parts = names.slice(0, shown);
  if (left > 0) parts.push(`… ${String(left)} more: ${call.allFlag}`);
  return `${title} (${String(count)}):${parts.length > 0 ? ` ${parts.join(', ')}` : ''}`;
}

/** @param {List[]} lists @param {{ call: Call, tools: Tools }} context */
function overviewText(lists, { call, tools }) {
  const usage = `Usage: ${call.command} --components <word...> [${call.allFlag}]`;
  const render = () => joined([...lists.map((list) => listLine(list, call)), usage]);
  const order = [...lists].sort((a, b) => a.cut - b.cut);
  let text = render();
  while (!call.all && Buffer.byteLength(text) > tools.maxBytes) {
    const list = order.find(({ shown }) => shown > 0);
    if (list === undefined) break;
    // Drop as many names at the end as the text is too long, then measure again.
    let excess = Buffer.byteLength(text) - tools.maxBytes;
    while (excess > 0 && list.shown > 0) {
      list.shown -= 1;
      excess -= Buffer.byteLength(`, ${String(list.names[list.shown])}`);
    }
    text = render();
  }
  return text;
}

// ---------------------------------------------------------------------------------------------------------------------
// Command

/** @param {object} components */
const asJson = (components) => `${JSON.stringify({ components }, null, 2)}\n`;

/** @param {Entry[]} entries @param {{ call: Call, tools: Tools }} context */
function overview(entries, context) {
  const keysOf = (/** @type {string} */ text) => context.tools.partsOf(text).map(context.tools.keyOf);
  const lists = overviewLists(entries, keysOf);
  const text = overviewText(lists, context);
  const data = lists.map(({ title, count, names, shown }) => ({ title, count, names: names.slice(0, shown) }));
  return { text, data };
}

/**
 * Answers one call of `code-map.mjs --components` without printing or exiting.
 * @param {Call} call @param {Tools} tools
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
export function componentSearch(call, tools) {
  const source = uiSource(tools.root, { all: true });
  if (kitExports(source) === undefined) return { status: 1, stdout: '', stderr: NO_KIT };
  const entries = [...sharedEntries(source), ...screenEntries(source, tools.test)];
  countUsers(source, entries, tools.test);
  const context = { call, tools };
  const words = call.words.flatMap((arg) => arg.split(/[\s-]+/)).filter(Boolean);
  if (call.words.length === 0) {
    const { text, data } = overview(entries, context);
    return { status: 0, stdout: call.json ? asJson({ words, overview: data }) : text, stderr: '' };
  }
  const groups = searchGroups(entries, question(call.words, tools), context);
  if (groups.some(({ found }) => found > 0)) {
    const stdout = call.json ? asJson({ words, groups }) : answerText(groups, context);
    return { status: 0, stdout, stderr: '' };
  }
  const { text, data } = overview(entries, context);
  const asked = call.words.join(' ').slice(0, tools.maxMessage);
  const stderr = `No component matches "${asked}"; try other English words for what it must do, or pick a name below\n`;
  return { status: 1, stdout: call.json ? asJson({ words, groups, overview: data }) : text, stderr };
}
