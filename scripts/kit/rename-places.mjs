// The list "read as text" of the rename tool (spec english-conversion-identifiers, part A, rule 3): every place where an
// old name of a renamed export or property, or an old value, can be read without the typecheck seeing it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isPropertyName, isShorthand, namesIn } from './identifiers.mjs';
import { commentFileType } from './invariance-files.mjs';
import { CODESPAN } from './markdown.mjs';
import { ownFile } from './rename-project.mjs';

/** @typedef {import('./rename-project.mjs').Project} Project */
/** @typedef {import('./identifiers.mjs').Name} Name */
/** @typedef {{ old: string, new: string, property: boolean }} Term */
/** @typedef {{ project: Project, source: ts.SourceFile }} Typed */
/** @typedef {{ edited: Set<string>, asText: Set<string>, other: Map<string, { count: number, line: number }> }} Found */

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const DATA = /\.(?:json|ya?ml|tmpl)$/;
/** Records of a moment: an old name stays in them. */
const FROZEN = /^docs\/(?:adr\/|template\/adr\/|reviews\/|template-changelog)/;
const TEXT_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
]);

/** The offsets of a name as a whole word, as `git grep -w` reads it. @param {string} text @param {string} name */
const wordOffsets = (text, name) =>
  [...text.matchAll(new RegExp(`(?<!\\w)${name.replace(/[^\w-]/g, '\\$&')}(?!\\w)`, 'g'))].map((match) => match.index);

/** @param {string} text @param {number} offset */
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

/**
 * Adds a `read as text` line for each old name in a stretch of a file.
 * @param {Found} found @param {readonly Term[]} terms @param {{ file: string, text: string, from: number, to: number }} part
 */
function addWords(found, terms, { file, text, from, to }) {
  const stretch = text.slice(from, to);
  for (const term of terms)
    for (const offset of wordOffsets(stretch, term.old))
      found.asText.add(`read as text: "${term.old}" -> "${term.new}" ${file}:${String(lineAt(text, from + offset))}`);
}

/** The property a name is looked up as, or undefined on a value without a known type. @param {Name} node @param {ts.TypeChecker} checker */
function propertyOf(node, checker) {
  const parent = node.parent;
  const symbol = ts.isBindingElement(parent)
    ? checker.getTypeAtLocation(parent.parent).getProperty(node.text)
    : checker.getSymbolAtLocation(node);
  const declarations = symbol?.declarations ?? [];
  return declarations.some((at) => !ts.isIndexSignatureDeclaration(at)) ? symbol : undefined;
}

/** Whether a key stands in an object that a module mock hands out. @param {ts.Node} node */
function inModuleMock(node) {
  const literal = node.parent.parent;
  if (!ts.isObjectLiteralExpression(literal)) return false;
  const call = ts.findAncestor(literal, ts.isCallExpression);
  return call !== undefined && /^vi\.(?:mock|doMock)$/.test(call.expression.getText());
}

/**
 * The properties and keys with an old name that the rename leaves. Without a known type, or in a module mock, the name is
 * read as text; a property of another declaration is named per file.
 * @param {Found} found @param {readonly Term[]} terms @param {Typed & { file: string }} typed
 */
function addProperties(found, terms, { file, project, source }) {
  const { code, docs } = namesIn(source);
  for (const node of [...code, ...docs]) {
    const term = terms.find((item) => item.old === node.text);
    const start = node.getStart(source);
    if (term === undefined || found.edited.has(`${file}:${String(start)}`)) continue;
    if (!isShorthand(node) && !isPropertyName(node)) continue;
    const line = source.getLineAndCharacterOfPosition(start).line + 1;
    const untyped = !docs.includes(node) && propertyOf(node, project.checker) === undefined;
    if (untyped || inModuleMock(node)) {
      found.asText.add(`read as text: "${term.old}" -> "${term.new}" ${file}:${String(line)}`);
      continue;
    }
    if (!term.property) continue;
    const key = `"${term.old}" ${file}`;
    const seen = found.other.get(key) ?? { count: 0, line };
    found.other.set(key, { count: seen.count + 1, line: seen.line });
  }
}

/** Strings, templates and properties of a file that the typecheck reads. @param {Found} found @param {readonly Term[]} terms @param {Typed & { file: string }} typed */
function addTyped(found, terms, typed) {
  const { file, source } = typed;
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (TEXT_KINDS.has(node.kind))
      addWords(found, terms, { file, text: source.text, from: node.getStart(source), to: node.end });
    // getChildren also gives the JSDoc, with the strings of its types.
    node.getChildren(source).forEach(visit);
  };
  visit(source);
  addProperties(found, terms, typed);
}

/**
 * What to read of one file: the whole of data, shell and code outside the typecheck, the code spans of a living doc.
 * @param {Found} found @param {readonly Term[]} terms @param {{ file: string, text: string }} read
 */
function addUntyped(found, terms, { file, text }) {
  if (file.endsWith('.md')) {
    if (FROZEN.test(file)) return;
    for (const span of text.matchAll(CODESPAN))
      addWords(found, terms, { file, text, from: span.index, to: span.index + span[0].length });
  } else if (CODE.test(file) || DATA.test(file) || commentFileType(file) === 'shell')
    addWords(found, terms, { file, text, from: 0, to: text.length });
}

/** @param {string} root @param {readonly Project[]} projects */
function typedFiles(root, projects) {
  /** @type {Map<string, Typed>} */
  const files = new Map();
  for (const project of projects)
    for (const source of project.program.getSourceFiles()) {
      const file = ownFile(root, source.fileName);
      if (file !== null) files.set(file, { project, source });
    }
  return files;
}

/** @param {string} root */
function trackedFiles(root) {
  const list = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (list.status !== 0) throw new Error('rename-identifiers: git ls-files failed');
  return list.stdout.split('\u0000').filter((file) => file !== '' && file !== 'pnpm-lock.yaml');
}

/**
 * The lines `read as text: …` and `other declaration: …` for the terms.
 * @param {{ root: string, projects: readonly Project[], terms: readonly Term[], edited: Set<string> }} search
 */
export function places({ root, projects, terms, edited }) {
  /** @type {Found} */
  const found = { edited, asText: new Set(), other: new Map() };
  const typed = typedFiles(root, projects);
  for (const file of trackedFiles(root)) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, 'utf8');
    const present = terms.filter((term) => text.includes(term.old));
    if (present.length === 0) continue;
    const program = typed.get(file);
    if (program === undefined) addUntyped(found, present, { file, text });
    else addTyped(found, present, { file, ...program });
  }
  const others = [...found.other].map(
    ([key, { count, line }]) => `other declaration: ${key}: ${String(count)} time(s), first at line ${String(line)}`,
  );
  return [...found.asText, ...others];
}
