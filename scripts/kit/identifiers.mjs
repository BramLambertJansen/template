// What a name in JS/TS code is, shared by A5 (invariance-rename.mjs), the rename tool (rename-identifiers.mjs) and the
// name check of `check:language` (spec english-conversion-identifiers, part A).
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

/**
 * A shorthand (`{ count }`, `const { count } = o`, not a rest `...count`) is a property key and a variable at once.
 * @param {ts.Node} node
 */
export function isShorthand(node) {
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
  ts.SyntaxKind.JSDocPropertyTag,
  ts.SyntaxKind.MetaProperty,
]);

/**
 * A name that is looked up on something else, not in the scope: a key, an access, a member of a namespace or module, or
 * a label. A shorthand is not one here (isShorthand).
 * @param {ts.Node} node
 */
export function isPropertyName(node) {
  const parent = node.parent;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (ts.isImportTypeNode(parent)) return parent.qualifier === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  if (ts.isImportSpecifier(parent)) return parent.propertyName === node;
  if (ts.isExportSpecifier(parent)) return parent.propertyName !== undefined && parent.name === node;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return parent.label === node;
  return PROPERTY_PARENTS.has(parent.kind) && 'name' in parent && parent.name === node;
}
