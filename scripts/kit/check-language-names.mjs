// The names that `check:language` judges (spec english-conversion-identifiers, part A, rule 4): each name that a code
// file chooses itself. Not a named import, a shorthand or a key of an object, because another file chose those. A name is
// Dutch when one of its camelCase words stands in .kit/parser-dutch-words.json, or in the list `dutch` or `names` of
// .kit/language-words.json; `en` and `op` are English in a name (a locale, an operation).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { namesIn, parse } from './identifiers.mjs';

/** @typedef {import('./identifiers.mjs').Name} Name */

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const ENGLISH = ['en', 'op'];

/** Parents whose `name` the file chooses, wherever they stand. */
const DECLARING = new Set([
  ts.SyntaxKind.VariableDeclaration,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.ClassExpression,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.EnumMember,
  ts.SyntaxKind.ModuleDeclaration,
  ts.SyntaxKind.Parameter,
  ts.SyntaxKind.TypeParameter,
  ts.SyntaxKind.NamedTupleMember,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.MethodSignature,
  ts.SyntaxKind.JSDocTypedefTag,
  ts.SyntaxKind.JSDocCallbackTag,
  ts.SyntaxKind.JSDocPropertyTag,
  ts.SyntaxKind.ImportClause,
  ts.SyntaxKind.NamespaceImport,
  ts.SyntaxKind.NamespaceExport,
]);
/** Methods and accessors: the file's own in a class or a type, another's choice in an object literal. */
const MEMBERS = new Set([ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.GetAccessor, ts.SyntaxKind.SetAccessor]);

/** @param {Name} node */
function isChosen(node) {
  const parent = node.parent;
  if (!('name' in parent) || parent.name !== node) return false;
  if (MEMBERS.has(parent.kind)) return !ts.isObjectLiteralExpression(parent.parent);
  if (ts.isBindingElement(parent))
    return (
      parent.propertyName !== undefined ||
      parent.dotDotDotToken !== undefined ||
      ts.isArrayBindingPattern(parent.parent)
    );
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return parent.propertyName !== undefined;
  return DECLARING.has(parent.kind);
}

/** @param {string} file @returns {Record<string, unknown>} */
const readLists = (file) => Object(JSON.parse(readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8')));

/** The Dutch words of a name, from the lists next to this kit; a missing list throws. @returns {Set<string>} */
function dutchNameWords() {
  const words = readLists('.kit/language-words.json');
  const frozen = readLists('.kit/parser-dutch-words.json');
  const lists = [frozen['words'], words['dutch'], words['names']];
  if (!lists.every((list) => Array.isArray(list) && list.length > 0))
    throw new Error('check:language: a list of Dutch words for names is missing or empty');
  const dutch = new Set(lists.flat().map((word) => String(word).toLowerCase()));
  for (const word of ENGLISH) dutch.delete(word);
  return dutch;
}

/** @type {Set<string> | undefined} */
let cached;

/** @param {string} name */
const wordsOf = (name) =>
  name
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .match(/\p{L}+/gu) ?? [];

/** English words in a file or directory name that stand in the Dutch lists. */
const ENGLISH_IN_PATHS = new Set(['door', 'norm']);

/** @param {string} name @param {boolean} inPath whether it names a file or directory */
function hasDutchWord(name, inPath) {
  cached ??= dutchNameWords();
  return wordsOf(name)
    .map((word) => word.toLowerCase())
    .some((word) => !(inPath && ENGLISH_IN_PATHS.has(word)) && cached?.has(word));
}

/** A name with a dash is that of a file or directory: no code name has one. @param {string} name */
export const isDutchName = (name) => hasDutchWord(name, name.includes('-'));

/** Whether one part of a path is a Dutch name: up to its first dot, a leading dot not counted. @param {string} part */
export function isDutchPathPart(part) {
  const [name = ''] = part.replace(/^\./, '').split('.');
  return hasDutchWord(name, true);
}

/**
 * The distinct names a code file chooses, each with the line of its first declaration; none for another file. A `.tmpl`
 * file is read as the type its name carries before `.tmpl`.
 * @param {string} file @param {string} text
 * @returns {{ line: number, text: string }[]}
 */
export function chosenNames(file, text) {
  const name = file.endsWith('.tmpl') ? file.slice(0, -'.tmpl'.length) : file;
  if (!CODE.test(name)) return [];
  const source = parse(name, text);
  const { code, docs } = namesIn(source);
  /** @type {Map<string, number>} */
  const found = new Map();
  for (const node of [...code, ...docs].sort((a, b) => a.pos - b.pos))
    if (!found.has(node.text) && isChosen(node))
      found.set(node.text, source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
  return [...found].map(([chosen, line]) => ({ line, text: chosen }));
}

/** The Dutch ones of those names. @param {string} file @param {string} text */
export const dutchNames = (file, text) => chosenNames(file, text).filter((name) => isDutchName(name.text));
