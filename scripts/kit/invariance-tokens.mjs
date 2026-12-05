// A4 and A5 of the invariance CLI (spec english-conversion-tools, deel C). Both compare the leaf tokens of the
// TypeScript parse tree, so comments are left out and `//` inside a string, regex or template stays a token.
//   A4 tokenCompare   every token equal (JSX text as rendered); every directive comment kept before the same token;
//                     other comment text is free; an R-id of a prefix in state `both` or `new-only` counts under its
//                     Dutch name (spec english-conversion-expand/AC-30)
//   A5 renameCompare  every token equal except identifiers renamed exactly as the `identifier` entries of the rename
//                     map with `scope` equal to the file say, and every mapped identifier renamed (property names
//                     never: an identifier-only entry renames bindings and references)
import ts from 'typescript';
import { dutchRid } from './rename-map.mjs';

/** @typedef {{ kind: string, old: string, new: string, scope?: string, state: string }} Entry */
/** @typedef {{ text: string, line: number, identifier: boolean, property: boolean, shorthand: boolean }} Token */

/** Directive comments: their removal or change is never a translation. */
const DIRECTIVE =
  /^\s*\*?\s*(@ts-expect-error|@ts-ignore|@ts-nocheck|@ts-check|eslint-disable[\w-]*|eslint-enable[\w-]*|prettier-ignore|(?:istanbul|c8|v8) ignore[\w -]*)([^\n]*)/;
const TEST_CALLS = new Set(['describe', 'it', 'test', 'suite']);

/** @param {string} file */
function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[mc]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/**
 * A shorthand (`{ aantal }`, `const { aantal } = o`, not a rest `...aantal`) is a property key and a binding or
 * reference at once: renaming it changes the object's shape, leaving it breaks the renamed binding.
 * @param {ts.Identifier} node
 */
function isShorthand(node) {
  const parent = node.parent;
  if (ts.isShorthandPropertyAssignment(parent)) return parent.name === node;
  return (
    ts.isBindingElement(parent) &&
    parent.name === node &&
    parent.propertyName === undefined &&
    parent.dotDotDotToken === undefined &&
    ts.isObjectBindingPattern(parent.parent)
  );
}

/** A name that is a property, not only a binding or reference. @param {ts.Identifier} node */
function isProperty(node) {
  const parent = node.parent;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return PROPERTY_PARENTS.has(parent.kind) && 'name' in parent && parent.name === node;
}

/**
 * JSX text as React renders it: a text without a line break is kept whole, whitespace included; across line breaks
 * each line loses its indentation and line-end whitespace, empty lines drop out and the rest joins with one space.
 * @param {string} raw
 */
function jsxText(raw) {
  if (!raw.includes('\n')) return raw;
  const lines = raw.split(/\r\n|\n|\r/);
  return lines
    .map((line, index) => {
      const start = index === 0 ? line : line.replace(/^[ \t]+/, '');
      return index === lines.length - 1 ? start : start.replace(/[ \t]+$/, '');
    })
    .filter((line) => line !== '')
    .join(' ');
}

/** Parents whose `name` is a property name. */
const PROPERTY_PARENTS = new Set([
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.MethodSignature,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.EnumMember,
  ts.SyntaxKind.JsxAttribute,
]);

/** The leftmost name of a callee: `it.skip.each(t)` and `test.each\`…\`` → `it`, `test`. @param {ts.Expression} callee */
function calleeRoot(callee) {
  let node = callee;
  while (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node) || ts.isTaggedTemplateExpression(node))
    node = ts.isTaggedTemplateExpression(node) ? node.tag : node.expression;
  return ts.isIdentifier(node) ? node.text : '';
}

/** The first argument of a describe/it/test call when it is a string or template. @param {ts.Node} node */
function isTestName(node) {
  const parent = node.parent;
  return (
    parent !== undefined &&
    ts.isCallExpression(parent) &&
    parent.arguments[0] === node &&
    TEST_CALLS.has(calleeRoot(parent.expression)) &&
    (ts.isStringLiteral(node) || ts.isTemplateLiteral(node))
  );
}

/**
 * Leaf tokens and directive comments of a file.
 * @param {string} text
 * @param {{ file: string, testNames?: boolean }} options
 */
function lex(text, { file, testNames = false }) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const lineOf = (/** @type {number} */ pos) => source.getLineAndCharacterOfPosition(pos).line + 1;
  /** @type {Token[]} */
  const tokens = [];
  /** @type {string[]} */
  const directives = [];
  /** @type {Set<number>} */
  const seen = new Set();
  /**
   * The directive comments before position `pos`, each tied to the index of the token that follows it, so moving a
   * directive to other code is a change, not a translation.
   * @param {number} pos
   */
  const comments = (pos) => {
    for (const range of [
      ...(ts.getTrailingCommentRanges(text, pos) ?? []),
      ...(ts.getLeadingCommentRanges(text, pos) ?? []),
    ]) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      const raw = text.slice(range.pos, range.end);
      const body = raw.startsWith('//') ? raw.slice(2) : raw.slice(2, -2);
      const match = DIRECTIVE.exec(body);
      if (match === null) continue;
      // An eslint directive keeps its rule list; the reason after `--` and the text after a ts directive may change.
      const rules = match[1]?.startsWith('eslint') === true ? ((match[2] ?? '').split('--')[0]?.trim() ?? '') : '';
      directives.push(`${match[1] ?? ''}${rules === '' ? '' : ` ${rules}`} before token ${String(tokens.length)}`);
    }
  };
  /** A boundary marker of a template expression in a test name. @param {string} text @param {number} pos */
  const marker = (text, pos) =>
    tokens.push({ text, line: lineOf(pos), identifier: false, property: false, shorthand: false });
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (testNames && isTestName(node)) {
      comments(node.pos);
      // Only the text of a test name may change; each `${…}` expression stays tokens within its own boundaries.
      if (ts.isTemplateExpression(node))
        for (const span of node.templateSpans) {
          marker('${', span.expression.getStart(source));
          visit(span.expression);
          marker('}', span.expression.end);
        }
      return;
    }
    const children = node.getChildren(source);
    if (children.length > 0 && !ts.isJsxText(node)) {
      for (const child of children) visit(child);
      return;
    }
    if (!ts.isJsxText(node)) comments(node.pos);
    if (node.kind === ts.SyntaxKind.EndOfFileToken) return;
    const value = ts.isJsxText(node) ? jsxText(node.text) : node.getText(source);
    if (value === '') return;
    const identifier = ts.isIdentifier(node);
    tokens.push({
      text: value,
      line: lineOf(node.getStart(source)),
      identifier,
      property: identifier && isProperty(node),
      shorthand: identifier && isShorthand(node),
    });
  };
  visit(source);
  return { tokens, directives };
}

/** @param {readonly Token[]} before @param {readonly Token[]} after @param {string} prefix */
function lengthDifference(before, after, prefix) {
  const index = before.findIndex((token, i) => token.text !== after[i]?.text);
  const at = index === -1 ? Math.min(before.length, after.length) : index;
  const old = before[at];
  const next = after[at];
  return `${prefix}: ${String(before.length)} -> ${String(after.length)} tokens; first change at line ${String(old?.line ?? next?.line ?? 0)}: ${JSON.stringify(old?.text ?? '')} -> ${JSON.stringify(next?.text ?? '')}`;
}

/** @param {readonly string[]} before @param {readonly string[]} after */
function directiveDifferences(before, after) {
  const left = [...after];
  /** @type {string[]} */
  const removed = [];
  for (const directive of before) {
    const index = left.indexOf(directive);
    if (index === -1) removed.push(directive);
    else left.splice(index, 1);
  }
  return [
    ...removed.map((d) => `directive: removed or changed ${JSON.stringify(d)}`),
    ...left.map((d) => `directive: added ${JSON.stringify(d)}`),
  ];
}

/** A whole R-id inside a token (string, template, regex or JSX text; an identifier holds no hyphen). */
const RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * A4: `tokens: …` for a changed token stream, `directive: …` for a removed, changed or added directive comment. With
 * `prefixes` (the `rid-prefix` entries in state `both` or `new-only`) an R-id is compared under its Dutch name, so
 * the code part of the R-id rename PR passes.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, testNames?: boolean, prefixes?: readonly Entry[] }} options
 * @returns {string[]}
 */
export function tokenCompare(oldText, newText, options) {
  const prefixes = options.prefixes ?? [];
  const canonical = (/** @type {Token[]} */ tokens) =>
    prefixes.length === 0
      ? tokens
      : tokens.map((token) => ({ ...token, text: token.text.replace(RID, (id) => dutchRid(id, prefixes)) }));
  const lexed = { before: lex(oldText, options), after: lex(newText, options) };
  const before = { ...lexed.before, tokens: canonical(lexed.before.tokens) };
  const after = { ...lexed.after, tokens: canonical(lexed.after.tokens) };
  /** @type {string[]} */
  const differences = [];
  if (before.tokens.length !== after.tokens.length)
    differences.push(lengthDifference(before.tokens, after.tokens, 'tokens'));
  else
    before.tokens.forEach((token, index) => {
      const next = after.tokens[index];
      if (next !== undefined && token.text !== next.text)
        differences.push(
          `tokens: line ${String(next.line)}: ${JSON.stringify(token.text)} -> ${JSON.stringify(next.text)}`,
        );
    });
  return [...differences, ...directiveDifferences(before.directives, after.directives)];
}

/**
 * A5: `rename: …` for every token change that is not a mapped identifier rename, and for every mapped identifier that
 * was left unchanged.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, entries: readonly Entry[] }} options
 * @returns {string[]}
 */
export function renameCompare(oldText, newText, { file, entries }) {
  /** @type {Map<string, string>} */
  const map = new Map(
    entries
      .filter((entry) => entry.kind === 'identifier' && entry.scope === file)
      .map((entry) => [entry.old, entry.new]),
  );
  const before = lex(oldText, { file }).tokens;
  const after = lex(newText, { file }).tokens;
  if (before.length !== after.length) return [lengthDifference(before, after, 'rename')];
  return before.flatMap((token, index) => {
    const next = after[index];
    if (next === undefined) return [];
    // A mapped shorthand is red whatever happens to it: expanding it to `old: old` first (under `none`) leaves the
    // rename commit only the value side to change, which A5 can check.
    if (token.shorthand && map.has(token.text))
      return [
        `rename: line ${String(next.line)}: shorthand ${JSON.stringify(token.text)} is a property and a reference; expand it to ${JSON.stringify(`${token.text}: ${token.text}`)} in a commit of its own first`,
      ];
    const mapped = token.identifier && !token.property ? map.get(token.text) : undefined;
    if (mapped !== undefined && next.text !== mapped)
      return [
        `rename: line ${String(next.line)}: ${JSON.stringify(token.text)} must become ${JSON.stringify(mapped)}, not ${JSON.stringify(next.text)}`,
      ];
    if (mapped === undefined && token.text !== next.text)
      return [
        `rename: line ${String(next.line)}: ${JSON.stringify(token.text)} -> ${JSON.stringify(next.text)} is not a mapped identifier rename in ${file}`,
      ];
    return [];
  });
}
