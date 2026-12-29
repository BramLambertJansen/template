// A5 of the invariance CLI (spec english-conversion-identifiers, part A, rule 1; ADR 0135): a `rename` commit changes
// names and nothing else. The names are read from the diff: those of the old and the new text are paired in order, and
//   - the old text with only those names replaced, formatted as the repository formats it, is the new text;
//   - a variable, type or import points to the same declaration as before, a global stays;
//   - within one file an old property name gets one new name, and two never get the same;
//   - a property, import or export never takes a name that the same run renames away as one of those;
//   - a comment word changes only as a pair that the code of the same run renames.
import path from 'node:path';
import ts from 'typescript';
import { isPropertyName, isShorthand, namesIn, parse } from './identifiers.mjs';
import { lex } from './invariance-tokens.mjs';

/** @typedef {import('./identifiers.mjs').Name} Name */
/** @typedef {{ old: string, new: string, property: boolean, shared: boolean, line: number }} Rename `shared`: a property, import or export, a name that another file knows */
/** @typedef {{ old: Name, key: Name, value: Name, to: [number, number] }} Step one old name with the new property and variable name; `to`: their places in the new list */
/** @typedef {{ list: 'code' | 'docs', index: number, side: 0 | 1, old: string, new: string, line: number }} Shared a changed import, export or property: its place in the old list, and whether its new name is the key (0) or the variable (1) */
/** @typedef {(name: Name) => Name | null} Resolve */
/** @typedef {{ steps: Step[], docs: Step[], oldDeclaration: Resolve, newDeclaration: Resolve }} Sides */
/**
 * @typedef {object} Analysis
 * @property {string} file
 * @property {string} before
 * @property {string} after
 * @property {Rename[]} renames the changed names, each occurrence
 * @property {string[]} differences declarations and properties that do not add up
 * @property {{ start: number, end: number, text: string }[]} edits the replaced names of the old text
 * @property {Set<string>} properties the property names of the old text
 * @property {boolean} aligned whether the names of the two texts line up
 * @property {Shared[]} shared what the proof across files follows (invariance-program.mjs)
 * @property {{ code: [number, number][], docs: [number, number][] }} positions per name of the old text
 */

/**
 * The declaration a name points to in its own file: the name node of the declaration, or null for a global.
 * @param {ts.SourceFile} source
 * @returns {Resolve}
 */
function declarations(source) {
  const host = {
    getSourceFile: (/** @type {string} */ name) => (name === source.fileName ? source : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (/** @type {string} */ name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (/** @type {string} */ name) => name === source.fileName,
    readFile: () => undefined,
  };
  const options = { noLib: true, noResolve: true, allowJs: true, checkJs: true, target: ts.ScriptTarget.Latest };
  const checker = ts.createProgram([source.fileName], options, host).getTypeChecker();
  return (name) => {
    const parent = name.parent;
    let symbol;
    if (ts.isShorthandPropertyAssignment(parent)) symbol = checker.getShorthandAssignmentValueSymbol(parent);
    else if (ts.isExportSpecifier(parent) && parent.propertyName === undefined)
      symbol = checker.getExportSpecifierLocalTargetSymbol(parent);
    else symbol = checker.getSymbolAtLocation(name);
    const declaration = symbol?.declarations?.[0];
    if (declaration !== undefined) {
      const named = ts.getNameOfDeclaration(declaration);
      return named !== undefined && (ts.isIdentifier(named) || ts.isPrivateIdentifier(named)) ? named : null;
    }
    // A declared name without a symbol of its own (an index signature parameter) is its own declaration.
    return 'name' in parent && parent.name === name && !ts.isShorthandPropertyAssignment(parent) ? name : null;
  };
}

/** The long form of a shorthand: the property and the variable at `key` and `value`. @param {Name} key @param {Name} value */
function isLongForm(key, value) {
  const parent = key.parent;
  if (ts.isPropertyAssignment(parent)) return parent.name === key && parent.initializer === value;
  return ts.isBindingElement(parent) && parent.propertyName === key && parent.name === value;
}

/**
 * Pairs the names in order. A shorthand may be written out as `key: value` when exactly one side keeps the old name.
 * Undefined when the two lists do not line up; the text compare then reports the change.
 * @param {readonly Name[]} before @param {readonly Name[]} after
 * @returns {{ steps: Step[], aligned: boolean }}
 */
function pairNames(before, after) {
  /** @type {Step[]} */
  const steps = [];
  let at = 0;
  for (const old of before) {
    const key = after[at];
    const value = after[at + 1];
    if (key === undefined) break;
    const written =
      value !== undefined &&
      isShorthand(old) &&
      isLongForm(key, value) &&
      (key.text === old.text) !== (value.text === old.text);
    steps.push({ old, key, value: written ? value : key, to: [at, written ? at + 1 : at] });
    at += written ? 2 : 1;
  }
  return { steps, aligned: steps.length === before.length && at === after.length };
}

/** @param {ts.Node} node */
const lineOf = (node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** Whether this name declares something that its module exports by name. @param {Name} node */
function isExported(node) {
  const parent = node.parent;
  // A typedef of a JSDoc comment is exported without a word for it.
  if (ts.isJSDocTypedefTag(parent) || ts.isJSDocCallbackTag(parent)) return parent.name === node;
  if (!ts.isDeclarationStatement(parent) && !ts.isVariableDeclaration(parent) && !ts.isBindingElement(parent))
    return false;
  const flags = ts.getCombinedModifierFlags(parent);
  return parent.name === node && (flags & ts.ModifierFlags.Export) !== 0 && (flags & ts.ModifierFlags.Default) === 0;
}

/** The changed names of one step: as a property, as a variable, or both for a shorthand. @param {Step} step @returns {Rename[]} */
function renamesOf({ old, key, value }) {
  const shorthand = isShorthand(old);
  const property = shorthand || isPropertyName(old);
  const listed = ts.isImportSpecifier(old.parent) || ts.isExportSpecifier(old.parent) || isExported(old);
  const found = [];
  if (property && key.text !== old.text)
    found.push({ old: old.text, new: key.text, property: true, shared: true, line: lineOf(key) });
  if ((shorthand || !property) && value.text !== old.text)
    found.push({ old: old.text, new: value.text, property: false, shared: listed, line: lineOf(value) });
  return found;
}

/**
 * The difference of a variable, type or import that no longer points where it did, or null.
 * @param {Step} step @param {Sides} sides @param {Map<Name, Name>} counterpart
 */
function declarationDifference({ old, value }, sides, counterpart) {
  const declared = sides.oldDeclaration(old);
  const now = sides.newDeclaration(value);
  const lost = `"${value.text}" does not point to the declaration of "${old.text}"`;
  const at = `rename: line ${String(lineOf(value))}: `;
  if (declared !== null) return now !== null && now === counterpart.get(declared) ? null : at + lost;
  if (value.text !== old.text) return `${at}changed beyond a name: "${old.text}" -> "${value.text}"`;
  return now === null ? null : at + lost;
}

/** Variables, types and imports of the code and, where the old one resolves, of JSDoc. @param {Sides} sides */
function declarationDifferences(sides) {
  const counterpart = new Map([...sides.steps, ...sides.docs].map(({ old, value }) => [old, value]));
  return [...sides.steps, ...sides.docs]
    .filter(({ old }) => isShorthand(old) || !isPropertyName(old))
    .flatMap((step) => declarationDifference(step, sides, counterpart) ?? []);
}

/** Within one file an old property name gets one new name, and two never the same. @param {readonly Rename[]} renames */
function propertyDifferences(renames) {
  /** @type {Map<string, string>} */
  const to = new Map();
  /** @type {Map<string, string>} */
  const from = new Map();
  return renames
    .filter((rename) => rename.property)
    .flatMap(({ old, new: next, line }) => {
      const at = `rename: line ${String(line)}: `;
      const first = to.get(old) ?? next;
      const source = from.get(next) ?? old;
      to.set(old, first);
      from.set(next, source);
      return [
        ...(first === next ? [] : [`${at}property "${old}" becomes both "${first}" and "${next}"`]),
        ...(source === old ? [] : [`${at}properties "${source}" and "${old}" both become "${next}"`]),
      ];
    });
}

/**
 * A name that another file knows never takes such a name that the run renames away: two that trade places would pass the
 * typecheck, also in a file that did not change.
 * @param {readonly Rename[]} renames @param {Set<string>} away
 */
function exchangeDifferences(renames, away) {
  return renames
    .filter((rename) => rename.shared && away.has(rename.new))
    .map(
      ({ old, new: next, line }) =>
        `rename: line ${String(line)}: "${old}" takes the name "${next}", which this run renames away`,
    );
}

/** The edits that put the new names in the old text. @param {readonly Step[]} steps */
function editsOf(steps) {
  return steps.flatMap(({ old, key, value }) => {
    const text = key === value ? key.text : `${key.text}: ${value.text}`;
    return text === old.text ? [] : [{ start: old.getStart(), end: old.end, text }];
  });
}

/** @param {'code' | 'docs'} list @param {readonly Step[]} steps @param {Set<Step>} judged @returns {Shared[]} */
const sharedOf = (list, steps, judged) =>
  steps.flatMap((step, index) =>
    judged.has(step)
      ? renamesOf(step)
          .filter((rename) => rename.shared)
          .map((rename) => {
            const side = /** @type {0 | 1} */ (rename.property ? 0 : 1);
            return { list, index, side, old: rename.old, new: rename.new, line: rename.line };
          })
      : [],
  );

/**
 * The names of one changed file.
 * @param {string} before @param {string} after @param {string} file
 * @returns {Analysis}
 */
export function analyzeRename(before, after, file) {
  const old = parse(`/${file}`, before);
  const next = parse(`/${file}`, after);
  const [oldNames, newNames] = [namesIn(old), namesIn(next)];
  const code = pairNames(oldNames.code, newNames.code);
  const docs = pairNames(oldNames.docs, newNames.docs);
  const [oldDeclaration, newDeclaration] = [declarations(old), declarations(next)];
  const sides = {
    steps: code.steps,
    // A JSDoc name that nothing declares is a comment word, not a name of its own.
    docs: (docs.aligned ? docs.steps : []).filter(
      (step) => isPropertyName(step.old) || oldDeclaration(step.old) !== null,
    ),
    oldDeclaration,
    newDeclaration,
  };
  const renames = code.aligned ? [...sides.steps, ...sides.docs].flatMap(renamesOf) : [];
  const differences = code.aligned ? [...declarationDifferences(sides), ...propertyDifferences(renames)] : [];
  const properties = oldNames.code.filter((name) => isShorthand(name) || isPropertyName(name));
  const judged = new Set(code.aligned ? [...sides.steps, ...sides.docs] : []);
  return {
    aligned: code.aligned,
    shared: [...sharedOf('code', code.steps, judged), ...sharedOf('docs', docs.steps, judged)],
    positions: { code: code.steps.map((step) => step.to), docs: docs.steps.map((step) => step.to) },
    file,
    before,
    after,
    renames,
    differences,
    edits: editsOf(code.steps),
    properties: new Set(properties.map((name) => name.text)),
  };
}

/**
 * What one file is judged against, from all files of the run: the pairs a comment may follow (`old\0new`) and the shared
 * names that are renamed away.
 * @param {readonly Analysis[]} analyses
 */
export function runOf(analyses) {
  const renames = analyses.flatMap((analysis) => analysis.renames);
  return {
    pairs: new Set(renames.map((rename) => `${rename.old}\u0000${rename.new}`)),
    away: new Set(renames.filter((rename) => rename.shared).map((rename) => rename.old)),
  };
}

/** @param {Map<string, Set<string>>} map @param {string} key @param {string} value */
const collect = (map, key, value) => map.set(key, (map.get(key) ?? new Set()).add(value));

/** The pairs of the files with their files and, for a property, what `--names` marks. @param {readonly Analysis[]} analyses */
function tally(analyses) {
  /** @type {Map<string, { old: string, new: string, files: Set<string>, property: boolean, used: boolean }>} */
  const pairs = new Map();
  /** @type {Map<string, Set<string>>} */
  const to = new Map();
  /** @type {Map<string, Set<string>>} */
  const from = new Map();
  for (const { file, renames, properties } of analyses)
    for (const rename of renames) {
      const key = `${rename.old}\u0000${rename.new}`;
      const pair = pairs.get(key) ?? { ...rename, files: new Set(), property: false, used: false };
      pairs.set(key, pair);
      pair.files.add(file);
      if (!rename.property) continue;
      pair.property = true;
      pair.used ||= properties.has(rename.new);
      collect(to, rename.old, rename.new);
      collect(from, rename.new, rename.old);
    }
  return { pairs: [...pairs.values()], to, from };
}

/**
 * The lines of `--names`: each pair once with its number of files, marked where a property breaks the rule of one file
 * across the files of the run, takes a name that a file already used, or is a key that no type knows (`unknown`, the
 * pairs as `old\0new`).
 * @param {readonly Analysis[]} analyses @param {Set<string>} [unknown]
 */
export function nameList(analyses, unknown = new Set()) {
  const { pairs, to, from } = tally(analyses);
  return pairs.map((pair) => {
    const marks = [
      (to.get(pair.old)?.size ?? 0) > 1 ? `property "${pair.old}" gets more than one new name` : '',
      (from.get(pair.new)?.size ?? 0) > 1 ? `more than one property becomes "${pair.new}"` : '',
      pair.used ? `a file already used the property "${pair.new}"` : '',
      unknown.has(`${pair.old}\u0000${pair.new}`) ? 'a changed key has no type that knows it' : '',
    ].filter(Boolean);
    const mark = marks.length > 0 && pair.property ? `, mark: ${marks.join('; ')}` : '';
    return `"${pair.old}" -> "${pair.new}" ${String(pair.files.size)} file(s)${mark}`;
  });
}

/** Words at the odd places, what stands between them at the even ones; indentation is free. @param {string} comment */
const segments = (comment) => comment.replace(/\n[ \t]*/g, '\n').split(/([\p{L}\p{N}_]+)/u);

/** The first change of a comment that no pair explains, or null. @param {string} old @param {string} next @param {Set<string>} pairs */
function commentDifference(old, next, pairs) {
  const [before, after] = [segments(old), segments(next)];
  for (let i = 0; i < Math.max(before.length, after.length); i += 1) {
    const [was = '', now = ''] = [before[i], after[i]];
    if (was === now || (i % 2 === 1 && pairs.has(`${was}\u0000${now}`))) continue;
    const line = after.slice(0, i).join('').split('\n').length - 1;
    return { line, text: `"${was}" -> "${now}"` };
  }
  return null;
}

/** The comments of a file with their place. @param {string} file @param {string} text */
const commentsOf = (file, text) =>
  lex(text, { file }).comments.map(({ pos, end }) => ({
    start: pos,
    end,
    text: text.slice(pos, end),
    line: text.slice(0, pos).split('\n').length,
  }));

/**
 * The comment differences of a file, and the edits that put each allowed new comment in the old text.
 * @param {Analysis} analysis @param {Set<string>} pairs
 */
function compareComments({ file, before, after }, pairs) {
  const [old, next] = [commentsOf(file, before), commentsOf(file, after)];
  /** @type {string[]} */
  const differences = [];
  /** @type {Analysis['edits']} */
  const edits = [];
  for (let i = 0; i < Math.max(old.length, next.length); i += 1) {
    const [was, now] = [old[i], next[i]];
    const found = commentDifference(was?.text ?? '', now?.text ?? '', pairs);
    if (found !== null) {
      const line = (now?.line ?? was?.line ?? 1) + (now === undefined ? 0 : found.line);
      differences.push(`rename: line ${String(line)}: comment changed beyond a renamed name: ${found.text}`);
    } else if (was !== undefined && now !== undefined && was.text !== now.text)
      edits.push({ start: was.start, end: was.end, text: now.text });
  }
  return { differences, edits };
}

/** @param {string} text @param {readonly { start: number, end: number, text: string }[]} edits */
export function applyEdits(text, edits) {
  let result = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start))
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  return result;
}

/**
 * The text as Prettier writes it at this path from the working directory; unchanged for a file that Prettier ignores or
 * cannot parse. A config that Prettier cannot read or use is an error.
 * @param {string} file @param {string} text
 */
export async function formatted(file, text) {
  const prettier = await import('prettier');
  const filepath = path.resolve(file);
  const info = await prettier.getFileInfo(filepath, { ignorePath: path.resolve('.prettierignore') });
  if (info.ignored || info.inferredParser === null) return text;
  const config = await prettier.resolveConfig(filepath);
  try {
    return await prettier.format(text, { ...config, filepath });
  } catch (error) {
    if (error instanceof SyntaxError) return text;
    throw error;
  }
}

/** The first token that differs: its line in the new text and both texts, or null. @param {string} file @param {string} expected @param {string} after */
function tokenChange(file, expected, after) {
  const [want, got] = [lex(expected, { file }).tokens, lex(after, { file }).tokens];
  let at = got.findIndex((token, i) => token.text !== want[i]?.text);
  if (at === -1 && want.length > got.length) at = got.length;
  if (at === -1) return null;
  return { line: got[at]?.line ?? got.at(-1)?.line ?? 1, old: want[at]?.text ?? '', next: got[at]?.text ?? '' };
}

/** The first line that differs, for a change that no token shows. @param {string} expected @param {string} after */
function lineChange(expected, after) {
  const [lines, now] = [expected.split('\n'), after.split('\n')];
  const at = now.findIndex((text, i) => text !== lines[i]);
  const line = at === -1 ? now.length : at + 1;
  return { line, old: lines[line - 1] ?? '', next: now[line - 1] ?? '' };
}

/** Where the new text is not what the names alone give. @param {string} file @param {string} expected @param {string} after */
function textDifference(file, expected, after) {
  const { line, old, next } = tokenChange(file, expected, after) ?? lineChange(expected, after);
  return `rename: line ${String(line)}: changed beyond a name: ${JSON.stringify(old)} -> ${JSON.stringify(next)}`;
}

/**
 * The differences of one file, given the names of the whole run.
 * @param {Analysis} analysis @param {ReturnType<typeof runOf>} run
 * @returns {Promise<string[]>}
 */
export async function judgeRename(analysis, run) {
  const { file, before, after, edits } = analysis;
  const differences = [...analysis.differences, ...exchangeDifferences(analysis.renames, run.away)];
  const comments = compareComments(analysis, run.pairs);
  if (comments.differences.length > 0) return [...differences, ...comments.differences];
  // A name inside a comment that is replaced as a whole is part of that comment.
  const outside = edits.filter((edit) => !comments.edits.some((c) => edit.start >= c.start && edit.end <= c.end));
  const expected = await formatted(file, applyEdits(before, [...outside, ...comments.edits]));
  return expected === after ? differences : [...differences, textDifference(file, expected, after)];
}

/**
 * A5 of one file on its own.
 * @param {string} oldText @param {string} newText @param {{ file: string }} options
 * @returns {Promise<string[]>}
 */
export function renameCompare(oldText, newText, { file }) {
  const analysis = analyzeRename(oldText, newText, file);
  return judgeRename(analysis, runOf([analysis]));
}
