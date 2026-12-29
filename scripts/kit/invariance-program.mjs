// The proof of A5 across files (spec english-conversion-identifiers, part A, rule 1; AC-40): TypeScript reads the code
// before and after a run of `rename` commits, and each changed import, export and property still means the same
// declaration. The names of a changed file are paired (invariance-rename.mjs), so a declaration is followed as (file,
// nth name). Code outside typecheck has only the rules per file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { isShorthand, namesIn } from './identifiers.mjs';
import { loadProjects } from './rename-project.mjs';

/** @typedef {import('./identifiers.mjs').Name} Name */
/** @typedef {import('./invariance-rename.mjs').Analysis} Analysis */
/** @typedef {import('./rename-project.mjs').Project} Project */
/** @typedef {{ root: string, projects: Project[], names: Map<ts.SourceFile, ReturnType<typeof namesIn>> }} Tree */
/** @typedef {{ key: (mapped: Map<string, Analysis>) => string, at: string }} Declared */

/** @param {Tree} tree @param {ts.SourceFile} source */
function names(tree, source) {
  const known = tree.names.get(source) ?? namesIn(source);
  tree.names.set(source, known);
  return known;
}

/** The path inside the tree; a file outside it (a lib, a package) keeps its own. @param {Tree} tree @param {string} file */
function within(tree, file) {
  const relative = path.relative(tree.root, file).split(path.sep).join('/');
  return relative.startsWith('..') || /(?:^|\/)node_modules\//.test(relative) ? file : relative;
}

/**
 * Where a declaration stands. `key` names it, for one of the old tree as the new tree counts it.
 * @param {Tree} tree @param {ts.Declaration} declaration
 * @returns {Declared}
 */
function declared(tree, declaration) {
  const source = declaration.getSourceFile();
  const file = within(tree, source.fileName);
  const name = ts.getNameOfDeclaration(declaration);
  const start = (name ?? declaration).getStart(source);
  const at = `${file}:${String(source.getLineAndCharacterOfPosition(start).line + 1)}`;
  if (path.isAbsolute(file)) return { key: () => `${file}:${String(declaration.pos)}`, at };
  const lists = names(tree, source);
  const list = lists.code.includes(/** @type {Name} */ (name)) ? 'code' : 'docs';
  const index = lists[list].findIndex((item) => item === name);
  if (index === -1) {
    const label = name === undefined ? '' : name.getText(source);
    return { key: () => `${file}@${String(declaration.kind)}:${label}`, at };
  }
  // A key of an object literal is the property side of a shorthand, anything else its variable side.
  const side = ts.isPropertyAssignment(declaration) || ts.isShorthandPropertyAssignment(declaration) ? 0 : 1;
  return {
    key: (mapped) => `${file}#${list}${String(mapped.get(file)?.positions[list][index]?.[side] ?? index)}`,
    at,
  };
}

/** The properties of that name of a type, or of each member of a union. @param {ts.Type | undefined} type @param {string} name */
function propertiesOf(type, name) {
  if (type === undefined) return [];
  const members = type.isUnion() ? type.types : [type];
  return [type.getProperty(name), ...members.map((member) => member.getProperty(name))].filter(
    (symbol) => symbol !== undefined,
  );
}

/** The symbol of an import or export specifier. @param {ts.ImportSpecifier | ts.ExportSpecifier} node @param {ts.TypeChecker} checker */
function specified(node, checker) {
  if (ts.isImportSpecifier(node)) return checker.getSymbolAtLocation(node.name);
  return node.parent.parent.moduleSpecifier === undefined
    ? checker.getExportSpecifierLocalTargetSymbol(node)
    : checker.getSymbolAtLocation(node.propertyName ?? node.name);
}

/** The type of one element of an array pattern. @param {ts.Type | null | undefined} type @param {number} index @param {ts.TypeChecker} checker */
function elementType(type, index, checker) {
  if (type === null || type === undefined) return type;
  const element = type.getProperty(String(index));
  return element === undefined ? type.getNumberIndexType() : checker.getTypeOfSymbol(element);
}

/** The type of a nested pattern under a key of an outer one. @param {ts.PropertyAssignment} node @param {ts.TypeChecker} checker @returns {ts.Type | null | undefined} */
function memberType(node, checker) {
  const outer = readType(node.parent, checker);
  if (outer === null || outer === undefined) return outer;
  const [property] = propertiesOf(outer, node.name.getText());
  return property === undefined ? undefined : checker.getNonNullableType(checker.getTypeOfSymbol(property));
}

/**
 * For an object or array literal that takes a value apart (left of `=`, the initializer of `for … of`, or nested in one):
 * the type it reads, undefined when that cannot be read. Null for a literal that builds a value.
 * @param {ts.Node} node @param {ts.TypeChecker} checker
 * @returns {ts.Type | null | undefined}
 */
function readType(node, checker) {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.left === node)
    // Inside a pattern the right side is a default, and the value comes from the pattern around it.
    return readType(parent, checker) ?? checker.getTypeAtLocation(parent.right);
  if (ts.isForOfStatement(parent) && parent.initializer === node)
    return checker.getTypeAtLocation(parent.expression).getNumberIndexType();
  if (ts.isArrayLiteralExpression(parent))
    return elementType(
      readType(parent, checker),
      parent.elements.indexOf(/** @type {ts.Expression} */ (node)),
      checker,
    );
  if (ts.isSpreadElement(parent) || ts.isSpreadAssignment(parent))
    return readType(parent.parent, checker) === null ? null : undefined;
  return ts.isPropertyAssignment(parent) && parent.initializer === node ? memberType(parent, checker) : null;
}

/**
 * The property of the type that a key in an object fills or, in an assignment, reads. Without such a type a key that
 * builds a value is its own declaration; one that reads has none.
 * @param {Name} node @param {ts.ObjectLiteralExpression} literal @param {ts.TypeChecker} checker
 */
function keySymbols(node, literal, checker) {
  const read = readType(literal, checker);
  if (read !== null) return propertiesOf(read, node.text);
  const filled = propertiesOf(checker.getContextualType(literal), node.text);
  const own = checker.getSymbolAtLocation(node);
  return filled.length > 0 || own === undefined ? filled : [own];
}

/**
 * What a name stands for: a key, attribute or destructuring key counts for the property of the type it fills or reads.
 * A shorthand stands for that property on side 0 and for its variable on side 1.
 * @param {Name} node @param {0 | 1} side @param {ts.TypeChecker} checker
 * @returns {readonly ts.Symbol[]}
 */
function symbolsOf(node, side, checker) {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    const symbol = specified(parent, checker);
    return symbol === undefined ? [] : [symbol];
  }
  if (ts.isBindingElement(parent) && (parent.propertyName === node || (side === 0 && isShorthand(node))))
    return propertiesOf(checker.getTypeAtLocation(parent.parent), node.text);
  if (ts.isJsxAttribute(parent)) return propertiesOf(checker.getContextualType(parent.parent), node.text);
  if (ts.isObjectLiteralExpression(parent.parent)) return keySymbols(node, parent.parent, checker);
  const own = checker.getSymbolAtLocation(node);
  return own === undefined ? [] : [own];
}

/**
 * Whether a key stands in an object whose type does not know it (`any`, `unknown`, a `Record`, a type parameter): it
 * then counts as its own declaration, so nothing proves it across files. A literal with an inferred type has no such type.
 * @param {Name} node @param {ts.TypeChecker} checker
 */
function isUnknownKey(node, checker) {
  const literal = node.parent.parent;
  if (!ts.isObjectLiteralExpression(literal)) return false;
  const type = checker.getContextualType(literal);
  return type !== undefined && propertiesOf(type, node.text).length === 0;
}

/** The declarations a name leads to, through every alias. @param {Tree} tree @param {{ node: Name, side: 0 | 1 }} name @param {Project} project */
function declarationsOf(tree, { node, side }, { checker }) {
  const found = symbolsOf(node, side, checker).flatMap((symbol) => {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    return target.declarations ?? [];
  });
  return [...new Set(found)]
    .filter((declaration) => !ts.isIndexSignatureDeclaration(declaration))
    .map((declaration) => declared(tree, declaration));
}

/**
 * The difference of one changed name, or null. Without a declaration on a side there is nothing to prove it with.
 * @param {{ old: Declared[], next: Declared[] }} sides @param {Map<string, Analysis>} mapped
 * @param {{ old: string, new: string, line: number }} name
 */
function meaningDifference({ old, next }, mapped, name) {
  const at = `rename: line ${String(name.line)}: `;
  if (old.length === 0 || next.length === 0)
    return `${at}"${name.old}" -> "${name.new}" has no declaration that TypeScript knows`;
  const meant = new Map(old.map((item) => [item.key(mapped), item.at]));
  const means = new Map(next.map((item) => [item.key(new Map()), item.at]));
  const gained = [...means].find(([key]) => !meant.has(key));
  const lost = [...meant].find(([key]) => !means.has(key));
  if (gained === undefined && lost === undefined) return null;
  const [now, before] = [gained?.[1] ?? [...means.values()][0], lost?.[1] ?? [...meant.values()][0]];
  return `${at}"${name.new}" means ${now ?? ''}, "${name.old}" meant ${before ?? ''}`;
}

/** The projects that hold a file, with its source. @param {Tree} tree @param {string} file */
const holders = (tree, file) =>
  tree.projects.flatMap((project) => {
    const source = project.program.getSourceFile(path.join(tree.root, file));
    return source === undefined ? [] : [{ project, source }];
  });

/**
 * One changed name in one project: the old and the new node.
 * @param {{ before: ReturnType<typeof holders>[number], after: ReturnType<typeof holders>[number] }} held
 * @param {{ old: Tree, next: Tree }} trees @param {{ analysis: Analysis, name: Analysis['shared'][number] }} change
 */
function nodesOf({ before, after }, { old, next }, { analysis, name }) {
  const was = names(old, before.source)[name.list][name.index];
  const position = analysis.positions[name.list][name.index]?.[name.side] ?? -1;
  const is = names(next, after.source)[name.list][position];
  if (was === undefined || is === undefined)
    throw new Error(`cannot follow "${name.old}" -> "${name.new}" in the copy of ${analysis.file}`);
  return { was, is };
}

/**
 * The differences of one file that the typecheck reads, in every project that holds it, and the pairs of keys that no
 * type knows.
 * @param {{ old: Tree, next: Tree }} trees @param {Analysis} analysis @param {Map<string, Analysis>} mapped
 */
function fileDifferences(trees, analysis, mapped) {
  const [first, second] = [holders(trees.old, analysis.file), holders(trees.next, analysis.file)];
  const unread = (/** @type {string} */ when) =>
    `rename: ${analysis.file} is not read by the typecheck ${when} the rename`;
  const found = new Set(
    second.some((after) => !first.some((before) => before.project.name === after.project.name))
      ? [unread('before')]
      : [],
  );
  /** @type {Set<string>} */
  const unknown = new Set();
  for (const before of first) {
    const after = second.find((item) => item.project.name === before.project.name);
    if (after === undefined) {
      found.add(unread('after'));
      continue;
    }
    for (const name of analysis.shared) {
      const { was, is } = nodesOf({ before, after }, trees, { analysis, name });
      const sides = {
        old: declarationsOf(trees.old, { node: was, side: name.side }, before.project),
        next: declarationsOf(trees.next, { node: is, side: name.side }, after.project),
      };
      const difference = meaningDifference(sides, mapped, name);
      if (difference !== null) found.add(difference);
      if (isUnknownKey(is, after.project.checker)) unknown.add(`${name.old}\u0000${name.new}`);
    }
  }
  return { differences: [...found], unknown };
}

/** @param {string} root @param {readonly string[]} args @param {string} index */
function git(root, args, index) {
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const result = spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`cannot read the tree: git ${args[0] ?? ''}: ${result.stderr.trim()}`);
}

/**
 * The files of a commit in `directory`, with the installed packages of the repository.
 * @param {string} root @param {string} sha @param {string} directory
 */
function checkout(root, sha, directory) {
  const tree = path.join(directory, 'tree');
  git(root, ['read-tree', sha], path.join(directory, 'index'));
  git(root, ['checkout-index', '--all', `--prefix=${tree}/`], path.join(directory, 'index'));
  const modules = path.join(root, 'node_modules');
  if (existsSync(modules)) symlinkSync(modules, path.join(tree, 'node_modules'), 'dir');
  return tree;
}

/** Loads the projects of a commit and hands them to `use`; the copy is removed. @template T @param {{ root: string, sha: string }} commit @param {(tree: Tree) => T} use @returns {T} */
function withTree({ root, sha }, use) {
  // The copy lies outside the repository; removing it removes the link to the packages, not what it points to.
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'invariance-tree-')));
  try {
    const tree = checkout(root, sha, directory);
    const typed = existsSync(path.join(tree, 'tsconfig.json'));
    return use({ root: tree, projects: typed ? loadProjects(tree) : [], names: new Map() });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * The differences per file of a run, the pairs of keys that no type knows, and the changed files that no project reads.
 * @param {{ root: string, from: string, to: string }} run @param {readonly Analysis[]} analyses
 */
export function proveAcross({ root, from, to }, analyses) {
  const mapped = new Map(analyses.map((analysis) => [analysis.file, analysis]));
  return withTree({ root, sha: from }, (old) =>
    withTree({ root, sha: to }, (next) => {
      if (old.projects.length === 0 && next.projects.length > 0)
        throw new Error('tsconfig.json is new in a rename: the code before it cannot be read');
      /** @type {Map<string, string[]>} */
      const differences = new Map();
      /** @type {string[]} */
      const outside = [];
      /** @type {string[]} */
      const unknown = [];
      for (const analysis of analyses) {
        if (holders(old, analysis.file).length === 0 && holders(next, analysis.file).length === 0)
          outside.push(analysis.file);
        else if (analysis.aligned) {
          const found = fileDifferences({ old, next }, analysis, mapped);
          differences.set(analysis.file, found.differences);
          unknown.push(...found.unknown);
        }
      }
      return { differences, outside, unknown };
    }),
  );
}
