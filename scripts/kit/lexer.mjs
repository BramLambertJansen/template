// Shared span lexer of the English conversion (spec english-conversion-tools, deel B; used by deel C and F). It returns
// the comments, strings, template parts, regexes and JSX text of a JS or TS file with their text and line, from the
// TypeScript parser, so `//` inside a string, regex or template is never a comment and a regex is never a division.
// A library, not a ratchet module.
import ts from 'typescript';

/** @typedef {{ kind: 'comment' | 'string' | 'template' | 'regex' | 'jsxText', text: string, line: number }} Span */

/** @param {string} file */
function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[mc]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** The text of a comment without its markers. @param {string} raw */
function commentText(raw) {
  return raw.startsWith('//') ? raw.slice(2) : raw.slice(2, -2);
}

/**
 * The span of one node, or null when the node is not a literal the lexer reports.
 * @param {ts.Node} node
 * @returns {{ kind: Span['kind'], text: string } | null}
 */
function literal(node) {
  if (ts.isStringLiteral(node)) return { kind: 'string', text: node.text };
  if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node))
    return { kind: 'template', text: node.rawText ?? node.text };
  if (ts.isRegularExpressionLiteral(node))
    return { kind: 'regex', text: node.text.slice(1, node.text.lastIndexOf('/')) };
  if (ts.isJsxText(node) && !node.containsOnlyTriviaWhiteSpaces) return { kind: 'jsxText', text: node.text };
  return null;
}

/**
 * Comments, strings, template parts, regexes and JSX text of `text`, in source order. `file` picks the dialect by its
 * extension: JSX only for `.tsx` and `.jsx`.
 * @param {string} text
 * @param {{ file: string }} options
 * @returns {Span[]}
 */
export function lexSpans(text, { file }) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const lineOf = (/** @type {number} */ pos) => source.getLineAndCharacterOfPosition(pos).line + 1;
  /** @type {(Span & { pos: number })[]} */
  const spans = [];
  /** @type {Set<number>} */
  const commentsSeen = new Set();
  /** @param {number} pos */
  const comments = (pos) => {
    const ranges = [
      ...(ts.getTrailingCommentRanges(text, pos) ?? []),
      ...(ts.getLeadingCommentRanges(text, pos) ?? []),
    ];
    for (const range of ranges) {
      if (commentsSeen.has(range.pos)) continue;
      commentsSeen.add(range.pos);
      const raw = text.slice(range.pos, range.end);
      spans.push({ kind: 'comment', text: commentText(raw), line: lineOf(range.pos), pos: range.pos });
    }
  };
  /** @param {ts.Node} node */
  const visit = (node) => {
    const children = node.getChildren(source);
    if (children.length === 0 || ts.isJsxText(node)) {
      if (!ts.isJsxText(node)) comments(node.pos);
      const span = literal(node);
      if (span !== null) {
        const start = ts.isJsxText(node)
          ? node.pos + (node.text.length - node.text.trimStart().length)
          : node.getStart(source);
        spans.push({ ...span, line: lineOf(start), pos: start });
      }
      return;
    }
    for (const child of children) visit(child);
  };
  visit(source);
  return spans.sort((a, b) => a.pos - b.pos).map(({ kind, text: value, line }) => ({ kind, text: value, line }));
}
