// The table of screens in e2e/screens.ts against the addresses of the app (spec screen-check). check:catalog runs it.
// Ships to apps.
import ts from 'typescript';

const TABLE = 'e2e/screens.ts';
const NO_TABLE = `${TABLE} needs one "export const screens = { … }" with an entry per screen`;
const NO_RUNNER = "e2e/screens.spec.ts is missing; it is the kit's and runs the table";
const NO_ADDRESSES = 'src/web/routeTree.gen.ts: the addresses in FileRouteTypes cannot be read';
const WRITTEN_OUT = 'write each address out as a key; no spread and no computed key';
const ONLY_TYPES = 'import only types from @playwright/test here; an entry cannot skip or expect a failure';
const PLAYWRIGHT = '@playwright/test';

/** @param {string} name @param {string} text */
const parse = (name, text) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);

/** Every node below `node`, itself included. @param {ts.Node} node @returns {ts.Node[]} */
function nodesOf(node) {
  /** @type {ts.Node[]} */
  const found = [];
  /** @param {ts.Node} at */
  const visit = (at) => {
    found.push(at);
    ts.forEachChild(at, visit);
  };
  visit(node);
  return found;
}

/** @param {ts.SourceFile} source @param {ts.Node} node @param {string} message */
const atLine = (source, node, message) =>
  `${TABLE}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}: ${message}`;

/** The object of `export const screens = { … }`, behind `satisfies` or `as const`. @param {ts.SourceFile} source */
function screensOf(source) {
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .filter((statement) => statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === 'screens');
  let value = declaration?.initializer;
  while (value !== undefined && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
  return value !== undefined && ts.isObjectLiteralExpression(value) ? value : undefined;
}

/** @param {ts.ImportDeclaration} node whether it brings nothing but types */
function onlyTypes({ importClause }) {
  if (importClause === undefined) return false;
  if (importClause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  const { name, namedBindings } = importClause;
  if (name !== undefined || namedBindings === undefined || !ts.isNamedImports(namedBindings)) return false;
  return namedBindings.elements.length > 0 && namedBindings.elements.every((element) => element.isTypeOnly);
}

/** @param {ts.Node | undefined} node */
const isPlaywright = (node) => node !== undefined && ts.isStringLiteralLike(node) && node.text === PLAYWRIGHT;

/** Whether this node loads @playwright/test when the table runs. @param {ts.Node} node */
function loadsPlaywright(node) {
  if (ts.isImportDeclaration(node)) return isPlaywright(node.moduleSpecifier) && !onlyTypes(node);
  if (ts.isExportDeclaration(node)) return isPlaywright(node.moduleSpecifier) && !node.isTypeOnly;
  if (ts.isExternalModuleReference(node)) return isPlaywright(node.expression) && !node.parent.isTypeOnly;
  if (!ts.isCallExpression(node)) return false;
  const loads =
    node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require');
  return loads && isPlaywright(node.arguments[0]);
}

/**
 * The keys of the table, and what is wrong with how it is written.
 * @param {ts.SourceFile} source @param {ts.ObjectLiteralExpression} screens
 */
function entriesOf(source, screens) {
  /** @type {{ key: string, node: ts.Node }[]} */
  const entries = [];
  const errors = nodesOf(source)
    .filter(loadsPlaywright)
    .map((node) => atLine(source, node, ONLY_TYPES));
  for (const property of screens.properties) {
    const name = ts.isSpreadAssignment(property) ? undefined : property.name;
    if (name === undefined || ts.isComputedPropertyName(name)) errors.push(atLine(source, property, WRITTEN_OUT));
    else entries.push({ key: name.text, node: property });
  }
  return { entries, errors };
}

/**
 * Address → the name of its route, from `FileRoutesByTo`; and a message for each member in another form, so that no
 * screen loses the check without a word.
 * @param {ts.SourceFile} tree
 */
function addressesOf(tree) {
  const members = tree.statements
    .filter(ts.isInterfaceDeclaration)
    .filter(({ name }) => name.text === 'FileRoutesByTo')
    .flatMap((declaration) => [...declaration.members]);
  /** @type {{ address: string, route: string }[]} */
  const addresses = [];
  /** @type {string[]} */
  const unread = [];
  for (const member of members) {
    const type = ts.isPropertySignature(member) ? member.type : undefined;
    const name = member.name;
    if (name !== undefined && ts.isStringLiteralLike(name) && type !== undefined && ts.isTypeQueryNode(type))
      addresses.push({ address: name.text, route: type.exprName.getText(tree).replace(/WithChildren$/, '') });
    else {
      const what = name?.getText(tree) ?? member.getText(tree);
      unread.push(`src/web/routeTree.gen.ts: the address ${what} in FileRoutesByTo cannot be read`);
    }
  }
  return { addresses, unread };
}

/**
 * How the route tree builds a route: the file it imports, whether it adds a lazy part, and whether it gives a path.
 * @param {ts.SourceFile} tree @param {string} route
 */
function builtOf(tree, route) {
  const declarations = tree.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  const value = declarations.find(({ name }) => name.getText(tree) === route)?.initializer;
  if (value === undefined) return undefined;
  // The chain starts at the import of the route file: `XRouteImport.update({ … }).lazy(…)`.
  let start = value;
  while (ts.isCallExpression(start) || ts.isPropertyAccessExpression(start)) start = start.expression;
  const imported = start.getText(tree);
  const file = tree.statements.filter(ts.isImportDeclaration).find(({ importClause }) => {
    const bindings = importClause?.namedBindings;
    return bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements[0]?.name.text === imported;
  })?.moduleSpecifier;
  const nodes = nodesOf(value);
  const properties = nodes.filter(ts.isPropertyAssignment).map((node) => node.name.getText(tree));
  return {
    file: file !== undefined && ts.isStringLiteral(file) ? file.text : undefined,
    lazy: nodes.some((node) => ts.isPropertyAccessExpression(node) && node.name.text === 'lazy'),
    // A layout without an address gets an id and no path.
    pathless: properties.includes('id') && !properties.includes('path'),
  };
}

/** @param {ts.ObjectLiteralElementLike} property whether it may set `component` */
function maySetComponent(property) {
  if (ts.isSpreadAssignment(property) || ts.isComputedPropertyName(property.name)) return true;
  return property.name.text === 'component';
}

/**
 * Whether a route file surely sets no `component`: one `createFileRoute(…)({ … })` with its options written out, without
 * `component`, spread or computed key, nothing chained behind it, and `Route` used nowhere else.
 * @param {string} text
 */
function setsNoComponent(text) {
  const source = parse('route.tsx', text);
  const nodes = nodesOf(source);
  const identifiers = nodes.filter(ts.isIdentifier);
  if (identifiers.filter((node) => node.text === 'createFileRoute' && ts.isCallExpression(node.parent)).length !== 1)
    return false;
  if (identifiers.filter((node) => node.text === 'Route').length !== 1) return false;
  const value = nodes
    .filter(ts.isVariableDeclaration)
    .find(({ name }) => name.getText(source) === 'Route')?.initializer;
  if (value === undefined || !ts.isCallExpression(value) || !ts.isCallExpression(value.expression)) return false;
  if (value.expression.expression.getText(source) !== 'createFileRoute') return false;
  const [options] = value.arguments;
  return options !== undefined && ts.isObjectLiteralExpression(options) && !options.properties.some(maySetComponent);
}

/**
 * Whether an address shows a screen of its own; in doubt it does.
 * @param {ts.SourceFile} tree @param {string} route @param {(file: string) => string | null} routeFile
 */
function needsEntry(tree, route, routeFile) {
  const built = builtOf(tree, route);
  if (built === undefined) return true;
  if (built.pathless) return false;
  const text = built.file === undefined || built.lazy ? null : routeFile(built.file);
  return text === null || !setsNoComponent(text);
}

/**
 * What the table of screens lacks.
 * @param {{ routeTree: string, routeFile: (file: string) => string | null, table: string | null, runner: boolean }} input
 * @returns {string[]} the messages, empty when all is well
 */
export function screenTableErrors({ routeTree, routeFile, table, runner }) {
  if (table === null) return [NO_TABLE];
  const source = parse(TABLE, table);
  const screens = screensOf(source);
  if (screens === undefined) return [NO_TABLE];
  if (!runner) return [NO_RUNNER];
  const tree = parse('routeTree.gen.ts', routeTree);
  const { addresses, unread } = addressesOf(tree);
  if (unread.length > 0) return unread;
  if (addresses.length === 0) return [NO_ADDRESSES];
  const { entries, errors } = entriesOf(source, screens);
  const keys = new Set(entries.map(({ key }) => key));
  const known = new Set(addresses.map(({ address }) => address));
  const missing = addresses
    .filter(({ address, route }) => !keys.has(address) && needsEntry(tree, route, routeFile))
    .map(({ address }) => `${address}: no entry in ${TABLE}; add one that opens this screen with data in it`);
  const unknown = entries
    .filter(({ key }) => !known.has(key))
    .map(({ key, node }) =>
      atLine(source, node, `${key} is no address of this app; remove the entry, or use the address of the route`),
    );
  return [...missing, ...unknown, ...errors];
}
