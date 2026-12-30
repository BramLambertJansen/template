// The names that `check:language` judges (spec english-conversion-contract, AC-22): each name that a code
// file chooses itself. Not a named import, a shorthand or a key of an object, because another file chose those. A name is
// Dutch when one of its camelCase words stands in the list `dutch`, `names` or `recall` of .kit/language-words.json; `en`, `norm` and `op` are English in a name (a locale, a norm, an
// operation). A generated file chose no name itself, and a name of `keptNames` in that list stays for its file (a search
// parameter in the URL).
import ts from 'typescript';
import { namesIn, parse } from './identifiers.mjs';
import { keptNames, wordList } from './language-detector.mjs';

/** @typedef {import('./identifiers.mjs').Name} Name */

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const GENERATED = /\.gen\.ts$/;
const ENGLISH = ['en', 'norm', 'op'];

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

/** The Dutch words of a name, from the lists next to this kit; a missing list throws. @returns {Set<string>} */
function dutchNameWords() {
  const dutch = new Set(['dutch', 'names', 'recall'].flatMap((key) => [...wordList(key)]));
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
const ENGLISH_IN_PATHS = new Set(['door']);

/** @param {string} name @param {boolean} inPath whether it names a file or directory */
function hasDutchWord(name, inPath) {
  cached ??= dutchNameWords();
  return wordsOf(name)
    .map((word) => word.toLowerCase())
    .some((word) => !(inPath && ENGLISH_IN_PATHS.has(word)) && cached?.has(word));
}

/** A name with a dash is that of a file or directory: no code name has one. @param {string} name */
export const isDutchName = (name) => hasDutchWord(name, name.includes('-'));

/** Whether one part of a path is a Dutch name, its extension not counted. @param {string} part */
export const isDutchPathPart = (part) => hasDutchWord(part.replace(/(?<=[^.])\.[^.]*$/, ''), true);

/**
 * The distinct names a code file chooses, each with the line of its first declaration; none for another file. A `.tmpl`
 * file is read as the type its name carries before `.tmpl`.
 * @param {string} file @param {string} text
 * @returns {{ line: number, text: string }[]}
 */
export function chosenNames(file, text) {
  const name = file.endsWith('.tmpl') ? file.slice(0, -'.tmpl'.length) : file;
  if (!CODE.test(name) || GENERATED.test(name)) return [];
  const source = parse(name, text);
  const { code, docs } = namesIn(source);
  /** @type {Map<string, number>} */
  const found = new Map();
  for (const node of [...code, ...docs].sort((a, b) => a.pos - b.pos))
    if (!found.has(node.text) && isChosen(node))
      found.set(node.text, source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
  return [...found].map(([chosen, line]) => ({ line, text: chosen }));
}

/** The Dutch ones of those names, without the kept ones. @param {string} file @param {string} text */
export function dutchNames(file, text) {
  const kept = keptNames(file);
  return chosenNames(file, text).filter((name) => isDutchName(name.text) && !kept.includes(name.text));
}
