// What a name in JS/TS code is, for the name check of `check:language` (check-language-names.mjs).
import ts from 'typescript';

/** @typedef {ts.Identifier | ts.PrivateIdentifier} Name */

const JAVASCRIPT = /\.[mc]?jsx?$/;

/** @param {string} file */
function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return JAVASCRIPT.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** @param {string} file @param {string} text */
export const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));

/** A JSDoc name that is a tag word, a `@param` name (it follows its parameter) or a link: prose. @param {Name} node */
function isDocProse(node) {
  const parent = node.parent;
  if ('tagName' in parent && parent.tagName === node) return true;
  if (ts.isJSDocParameterTag(parent) && parent.name === node) return true;
  return ts.findAncestor(node, (at) => ts.isJSDocLinkLike(at) || ts.isJSDocNameReference(at)) !== undefined;
}

/**
 * The names of a file in source order: those of the code, and those of JSDoc types in a JavaScript file (the typecheck
 * reads them there; in TypeScript they are prose).
 * @param {ts.SourceFile} source
 * @returns {{ code: Name[], docs: Name[] }}
 */
export function namesIn(source) {
  /** @type {{ code: Name[], docs: Name[] }} */
  const names = { code: [], docs: [] };
  const javascript = JAVASCRIPT.test(source.fileName);
  /** @param {ts.Node} node @param {boolean} inDoc */
  const visit = (node, inDoc) => {
    const doc = inDoc || node.kind === ts.SyntaxKind.JSDoc;
    if (doc && !javascript) return;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      if (!doc) names.code.push(node);
      else if (!isDocProse(node)) names.docs.push(node);
      return;
    }
    for (const child of node.getChildren(source)) visit(child, doc);
  };
  visit(source, false);
  return names;
}
