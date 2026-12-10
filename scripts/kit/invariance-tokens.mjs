// A4 and A5 of the invariance CLI (spec english-conversion-tools, deel C). Both compare the leaf tokens of the
// TypeScript parse tree, so comments are left out and `//` inside a string, regex or template stays a token.
//   A4 tokenCompare   every token equal (JSX text as rendered); every directive comment kept before the same token;
//                     other comment text is free; an R-id of a prefix in state `both` or `new-only` counts under its
//                     Dutch name (spec english-conversion-expand/AC-30)
//   A5 renameCompare  every token equal except identifiers renamed exactly as the `identifier` entries of the rename
//                     map with `scope` equal to the file say, and every mapped identifier renamed (property names
//                     never: an identifier-only entry renames bindings and references)
//   With `references` (kind `comments`, spec english-conversion-comments, Check rules 3 and 4) A4 also compares the
//   references in all comment text (B1 buckets) and the JSDoc tags with their type and name, in order.
import ts from 'typescript';
import { directiveChanges, referenceChanges } from './invariance-files.mjs';
import { dutchRid } from './rename-map.mjs';

/** @typedef {{ kind: string, old: string, new: string, scope?: string, state: string }} Entry */
/** @typedef {{ shape: string, body: string, flags: string }} Literal */
/** @typedef {{ text: string, line: number, identifier: boolean, property: boolean, shorthand: boolean, literal?: Literal | null, kind?: ts.SyntaxKind }} Token */
/** @typedef {import('./invariance-files.mjs').Directive} Directive */

/** Directive comments: their removal or change is never a translation. */
const DIRECTIVE =
  /^\s*\*?\s*(@ts-expect-error|@ts-ignore|@ts-nocheck|@ts-check|eslint-disable[\w-]*|eslint-enable[\w-]*|prettier-ignore|(?:istanbul|c8|v8) ignore[\w -]*)([^\n]*)/;
/** Pragmas on any line of a comment; the whole line stays byte-equal (Check rule 3). */
const PRAGMA = /^\s*\*?\s*(@vitest-environment|@jsxImportSource|@jsx)(?![\w-])[^\n]*/;
/** A triple-slash directive: the body of `/// <reference … />` after the first two slashes. */
const REFERENCE = /^\/\s*<reference\b[^\n]*/;
/** JSDoc tags whose name after the type is part of the tag (D10). */
const NAMED_TAGS = new Set(['param', 'arg', 'argument', 'property', 'prop', 'typedef', 'callback', 'template']);

/**
 * The directives of one comment body: an eslint directive keeps its rule list (the reason after `--` may change), a
 * ts or tool directive its word (the text after it may change), a pragma or reference its whole line.
 * @param {string} body
 * @param {string} raw
 * @returns {{ key: string, raw: string }[]}
 */
function directivesIn(body, raw) {
  // Pragmas count on every line, also in a comment that opens with another directive (`/* prettier-ignore` …).
  const pragmas = body.split('\n').flatMap((line) => {
    const pragma = PRAGMA.exec(line);
    const text = pragma?.[0].replace(/^\s*\*?\s*/, '').trim();
    return text === undefined ? [] : [{ key: text, raw: text }];
  });
  const reference = REFERENCE.exec(body);
  if (reference !== null) return [{ key: reference[0].trim(), raw: raw.trim() }];
  const match = DIRECTIVE.exec(body);
  if (match === null) return pragmas;
  const rules = match[1]?.startsWith('eslint') === true ? ((match[2] ?? '').split('--')[0]?.trim() ?? '') : '';
  return [{ key: `${match[1] ?? ''}${rules === '' ? '' : ` ${rules}`}`, raw: raw.trim() }, ...pragmas];
}

/** The balanced `{…}` or `[…]` group at the start of `text`, or ''. @param {string} text */
function group(text) {
  const open = text.charAt(0);
  const close = open === '{' ? '}' : open === '[' ? ']' : '';
  if (close === '') return '';
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charAt(i) === open) depth += 1;
    else if (text.charAt(i) === close) depth -= 1;
    if (depth === 0) return text.slice(0, i + 1);
  }
  return text;
}

/**
 * The JSDoc tags of a `/** *\/` body, each with its `{type}` and, for a named tag, its name (D10).
 * @param {string} body the comment without `/*` and `*\/`
 * @returns {string[]}
 */
export function jsdocTags(body) {
  if (!body.startsWith('*')) return [];
  return body
    .slice(1)
    .split('\n')
    .flatMap((line) => {
      const tag = /^\s*\*?\s*@([\w-]+)/.exec(line);
      if (tag === null) return [];
      let rest = line.slice(tag[0].length).trimStart();
      const type = group(rest);
      rest = rest.slice(type.length).trimStart();
      const name = NAMED_TAGS.has(tag[1] ?? '') ? group(rest) || (/^[^\s*]+/.exec(rest)?.[0] ?? '') : '';
      return [[`@${tag[1] ?? ''}`, type, name].filter(Boolean).join(' ')];
    });
}
const TEST_CALLS = new Set(['describe', 'it', 'test', 'suite']);
// Leaves that are no token: the end of the file, and the prose of a JSDoc block (a block without tags is one leaf, a
// description beside a `{@link}` is JSDocText); tag types, names and link targets stay tokens.
const SKIPPED_LEAVES = new Set([ts.SyntaxKind.EndOfFileToken, ts.SyntaxKind.JSDoc, ts.SyntaxKind.JSDocText]);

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

/** Template part kinds: the length of their opening and closing delimiters (`` ` `` or `}`, and `` ` `` or `${`). */
const TEMPLATE_PARTS = new Map([
  [ts.SyntaxKind.NoSubstitutionTemplateLiteral, [1, 1]],
  [ts.SyntaxKind.TemplateHead, [1, 2]],
  [ts.SyntaxKind.TemplateMiddle, [1, 2]],
  [ts.SyntaxKind.TemplateTail, [1, 1]],
]);

/**
 * The literal parts of a string, template part or regex token: its delimiters (`shape`), its text (`body`) and, for a
 * regex, its flags; null for any other token (spec english-conversion-strings, Check rule 1).
 * @param {ts.Node} node
 * @param {string} raw
 * @returns {Literal | null}
 */
function literalOf(node, raw) {
  if (ts.isStringLiteral(node)) return { shape: raw.charAt(0), body: raw.slice(1, -1), flags: '' };
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
    const end = raw.lastIndexOf('/');
    return { shape: '/', body: raw.slice(1, end), flags: raw.slice(end + 1) };
  }
  const [open = 0, close = 0] = TEMPLATE_PARTS.get(node.kind) ?? [];
  if (open === 0) return null;
  return { shape: `${raw.slice(0, open)}…${raw.slice(raw.length - close)}`, body: raw.slice(open, -close), flags: '' };
}

/**
 * A4 under the kind `strings` (spec english-conversion-strings, Check rule 1): every token equal except the text of
 * string literals, template parts and regex bodies, which are returned as `pairs` for the reference rules; regex flags,
 * template and regex delimiters, `${…}` boundaries and JSX text stay. Prettier reflow is no change: a trailing comma
 * before `)`, `]` or `}` is dropped on both sides and a plain string may switch between `'` and `"`. Directive comments
 * as in tokenCompare.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, prefixes?: readonly Entry[] }} options
 * @returns {{ differences: string[], pairs: [string, string][] }}
 */
export function stringsTokenCompare(oldText, newText, { file, prefixes = [] }) {
  const before = lex(oldText, { file });
  const after = lex(newText, { file });
  // Prettier reflows a call, array or object around a literal whose length changed (lesson of part I).
  for (const side of [before, after]) Object.assign(side, withoutTrailingCommas(side));
  // Comment text is no literal: its references stay, as under `comments` (Check rule 4 of english-conversion-comments).
  const directives = [
    ...directiveChanges(before.directives, after.directives),
    ...referenceChanges(before.commentTexts, after.commentTexts, prefixes),
  ];
  if (before.tokens.length !== after.tokens.length)
    return { differences: [lengthDifference(before.tokens, after.tokens, 'tokens'), ...directives], pairs: [] };
  /** @type {string[]} */
  const differences = [];
  /** @type {[string, string][]} */
  const pairs = [];
  before.tokens.forEach((token, index) => {
    const next = after.tokens[index];
    if (next === undefined || token.text === next.text) return;
    const difference = literalDifference(token, next);
    if (difference === null) pairs.push([token.literal?.body ?? '', next.literal?.body ?? '']);
    else differences.push(difference);
  });
  return { differences: [...new Set(differences), ...directives], pairs };
}

/**
 * The difference of two unequal tokens at the same place, or null when only the text of a literal changed.
 * @param {Token} token
 * @param {Token} next
 */
function literalDifference(token, next) {
  const tokens = `tokens: line ${String(next.line)}: ${JSON.stringify(token.text)} -> ${JSON.stringify(next.text)}`;
  if (token.kind === ts.SyntaxKind.JsxText && next.kind === ts.SyntaxKind.JsxText)
    return 'JSX text is UI text (spec ui-language)';
  const [old, now] = [token.literal, next.literal];
  if (old == null || now == null || quoteShape(old.shape) !== quoteShape(now.shape)) return tokens;
  if (old.flags !== now.flags)
    return `regex flags changed: ${JSON.stringify(old.flags)} -> ${JSON.stringify(now.flags)}`;
  return null;
}

/** The delimiter of a plain string literal (`'` or `"`) is free under `strings`; a template or regex keeps its own. @param {string} shape */
const quoteShape = (shape) => (shape === '"' ? "'" : shape);

const CLOSERS = new Set([
  ts.SyntaxKind.CloseParenToken,
  ts.SyntaxKind.CloseBracketToken,
  ts.SyntaxKind.CloseBraceToken,
]);

/**
 * The tokens without a trailing comma: a comma directly before `)`, `]` or `}`. A comma after another comma or after
 * `[` ends an array hole (`[a,,]`, `[,]`: the hole is an OmittedExpression without a token) and stays. Each directive
 * keeps its place: `before token <n>` counts the tokens that remain.
 * @param {{ tokens: readonly Token[], directives: readonly Directive[] }} lexed
 */
function withoutTrailingCommas({ tokens, directives }) {
  const kept = tokens.map((token, index) => {
    if (token.kind !== ts.SyntaxKind.CommaToken) return true;
    const next = tokens[index + 1]?.kind;
    const previous = tokens[index - 1]?.kind;
    if (next === undefined || !CLOSERS.has(next)) return true;
    return previous === ts.SyntaxKind.CommaToken || previous === ts.SyntaxKind.OpenBracketToken;
  });
  const place = (/** @type {string} */ at) => String(kept.slice(0, Number(at)).filter(Boolean).length);
  return {
    tokens: tokens.filter((_, index) => kept[index]),
    directives: directives.map((d) => ({
      ...d,
      key: d.key.replace(/ before token (\d+)$/, (_, at) => ` before token ${place(at)}`),
    })),
  };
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
  // A shebang is no comment to TypeScript; it stays byte-equal before the first token (Check rule 3).
  const shebang = /^#![^\n]*/.exec(text)?.[0].trimEnd();
  /** @type {Directive[]} */
  const directives = shebang === undefined ? [] : [{ key: `${shebang} before token 0`, raw: shebang }];
  /** @type {string[]} */
  const commentTexts = [];
  /** @type {string[]} */
  const tags = [];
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
      commentTexts.push(body);
      if (raw.startsWith('/**')) tags.push(...jsdocTags(body));
      for (const directive of directivesIn(body, raw))
        directives.push({ key: `${directive.key} before token ${String(tokens.length)}`, raw: directive.raw });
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
    if (SKIPPED_LEAVES.has(node.kind)) return;
    const value = ts.isJsxText(node) ? jsxText(node.text) : node.getText(source);
    if (value === '') return;
    const identifier = ts.isIdentifier(node);
    tokens.push({
      text: value,
      line: lineOf(node.getStart(source)),
      identifier,
      property: identifier && isProperty(node),
      shorthand: identifier && isShorthand(node),
      literal: literalOf(node, value),
      kind: node.kind,
    });
  };
  visit(source);
  return { tokens, directives, commentTexts, tags };
}

/** @param {readonly Token[]} before @param {readonly Token[]} after @param {string} prefix */
function lengthDifference(before, after, prefix) {
  const index = before.findIndex((token, i) => token.text !== after[i]?.text);
  const at = index === -1 ? Math.min(before.length, after.length) : index;
  const old = before[at];
  const next = after[at];
  return `${prefix}: ${String(before.length)} -> ${String(after.length)} tokens; first change at line ${String(old?.line ?? next?.line ?? 0)}: ${JSON.stringify(old?.text ?? '')} -> ${JSON.stringify(next?.text ?? '')}`;
}

/** A whole R-id inside a token (string, template, regex or JSX text; an identifier holds no hyphen). */
const RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * A4: `tokens: …` for a changed token stream, `directive changed: …` for a changed or moved directive comment and
 * `directive: …` for one removed or added without a counterpart. With `references`, also `comment references: …` and
 * `JSDoc tag changed: …` (spec english-conversion-comments, Check rule 4). With
 * `prefixes` (the `rid-prefix` entries in state `both` or `new-only`) an R-id is compared under its Dutch name, so
 * the code part of the R-id rename PR passes.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, testNames?: boolean, prefixes?: readonly Entry[], references?: boolean }} options
 * @returns {string[]}
 */
export function tokenCompare(oldText, newText, options) {
  const prefixes = options.prefixes ?? [];
  // Compared under the Dutch name, reported with the text as written.
  const same = (/** @type {string} */ a, /** @type {string} */ b) =>
    a === b ||
    (prefixes.length > 0 &&
      a.replace(RID, (id) => dutchRid(id, prefixes)) === b.replace(RID, (id) => dutchRid(id, prefixes)));
  const before = lex(oldText, options);
  const after = lex(newText, options);
  /** @type {string[]} */
  const differences = [];
  if (before.tokens.length !== after.tokens.length)
    differences.push(lengthDifference(before.tokens, after.tokens, 'tokens'));
  else
    before.tokens.forEach((token, index) => {
      const next = after.tokens[index];
      if (next !== undefined && !same(token.text, next.text))
        differences.push(
          `tokens: line ${String(next.line)}: ${JSON.stringify(token.text)} -> ${JSON.stringify(next.text)}`,
        );
    });
  const checks = [...differences, ...directiveChanges(before.directives, after.directives)];
  if (options.references !== true) return checks;
  return [
    ...checks,
    ...referenceChanges(before.commentTexts, after.commentTexts, prefixes),
    ...tagChanges(before.tags, after.tags),
  ];
}

/**
 * `JSDoc tag changed: "<old>" -> "<new>"` per position where the tag lists differ, in order.
 * @param {readonly string[]} before
 * @param {readonly string[]} after
 */
function tagChanges(before, after) {
  return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => [before[i] ?? '', after[i] ?? ''])
    .filter(([old, next]) => old !== next)
    .map(([old, next]) => `JSDoc tag changed: ${JSON.stringify(old)} -> ${JSON.stringify(next)}`);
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
