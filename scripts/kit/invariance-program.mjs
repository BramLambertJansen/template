// The proof of A5 across files (spec english-conversion-identifiers, part A, rule 1; AC-40): TypeScript reads the code
// before and after a run of `rename` commits, and each changed import, export and property still means the same
// declaration. The names of a changed file are paired (invariance-rename.mjs), so a declaration is followed as (file,
// nth name). Code outside typecheck has only the rules per file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { namesIn } from './identifiers.mjs';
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

/**
 * What a name stands for: a key, attribute or destructuring key counts for the property of the type it fills or reads.
 * @param {Name} node @param {ts.TypeChecker} checker
 * @returns {readonly ts.Symbol[]}
 */
function symbolsOf(node, checker) {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    const symbol = specified(parent, checker);
    return symbol === undefined ? [] : [symbol];
  }
  if (ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent))
    return propertiesOf(checker.getTypeAtLocation(parent.parent), node.text);
  if (ts.isJsxAttribute(parent)) return propertiesOf(checker.getContextualType(parent.parent), node.text);
  const own = checker.getSymbolAtLocation(node);
  if (!ts.isObjectLiteralExpression(parent.parent)) return own === undefined ? [] : [own];
  const filled = propertiesOf(checker.getContextualType(parent.parent), node.text);
  return filled.length > 0 || own === undefined ? filled : [own];
}

/** The declarations a name leads to, through every alias. @param {Tree} tree @param {Name} node @param {Project} project */
function declarationsOf(tree, node, { checker }) {
  const found = symbolsOf(node, checker).flatMap((symbol) => {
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
 * The differences of one file that the typecheck reads, in every project that holds it.
 * @param {{ old: Tree, next: Tree }} trees @param {Analysis} analysis @param {Map<string, Analysis>} mapped
 * @returns {string[]}
 */
function fileDifferences({ old, next }, analysis, mapped) {
  const found = holders(old, analysis.file).flatMap((before) => {
    const after = holders(next, analysis.file).find((item) => item.project.name === before.project.name);
    if (after === undefined) return [`rename: ${analysis.file} is not read by the typecheck after the rename`];
    const [oldNames, newNames] = [names(old, before.source), names(next, after.source)];
    return analysis.shared.flatMap((name) => {
      const was = oldNames[name.list][name.index];
      const is = newNames[name.list][analysis.positions[name.list][name.index]?.[name.side] ?? -1];
      if (was === undefined || is === undefined) return [];
      const sides = {
        old: declarationsOf(old, was, before.project),
        next: declarationsOf(next, is, after.project),
      };
      return meaningDifference(sides, mapped, name) ?? [];
    });
  });
  return [...new Set(found)];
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
 * The differences per file of a run, and the changed files that no project reads.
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
      for (const analysis of analyses) {
        if (holders(old, analysis.file).length === 0 && holders(next, analysis.file).length === 0)
          outside.push(analysis.file);
        else if (analysis.aligned) differences.set(analysis.file, fileDifferences({ old, next }, analysis, mapped));
      }
      return { differences, outside };
    }),
  );
}
