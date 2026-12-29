// The TypeScript side of the rename tool (rename-identifiers.mjs; spec english-conversion-identifiers, part A, rule 2):
// the projects of tsconfig.json, the declarations a list names and, through the language service, every reference.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isPropertyName, isShorthand, namesIn } from './identifiers.mjs';

/** @typedef {import('./identifiers.mjs').Name} Name */
/** @typedef {{ in: string, old: string, new: string }} Entry */
/** @typedef {{ service: ts.LanguageService, program: ts.Program, checker: ts.TypeChecker }} Project */
/** @typedef {{ project: Project, source: ts.SourceFile, node: Name, entry: Entry }} Declaration */
/** @typedef {{ file: string, start: number, length: number, plain?: string, key?: string, value?: string }} Location */

const GENERATED = /\.gen\.[cm]?[jt]sx?$/;

/** The path from the root, or null for a file the tool never touches. @param {string} root @param {string} file */
export function ownFile(root, file) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (relative.startsWith('..') || /(?:^|\/)node_modules\//.test(relative)) return null;
  return GENERATED.test(relative) ? null : relative;
}

/** @param {ts.ParsedCommandLine} config @param {string} root @returns {Project} */
function projectOf(config, root) {
  /** @type {ts.LanguageServiceHost} */
  const host = {
    getCompilationSettings: () => config.options,
    getScriptFileNames: () => config.fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: (file) =>
      existsSync(file) ? ts.ScriptSnapshot.fromString(readFileSync(file, 'utf8')) : undefined,
    getCurrentDirectory: () => root,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  const service = ts.createLanguageService(host);
  const program = service.getProgram();
  if (program === undefined) throw new Error('rename-identifiers: TypeScript built no program');
  return { service, program, checker: program.getTypeChecker() };
}

/** @param {string} file @returns {ts.ParsedCommandLine} */
function configOf(file) {
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
  if (error !== undefined) throw new Error(`rename-identifiers: cannot read ${file}`);
  return ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(file), undefined, file);
}

/** The projects that `tsconfig.json` references, or itself. @param {string} root @returns {Project[]} */
export function loadProjects(root) {
  const main = configOf(path.join(root, 'tsconfig.json'));
  const references = main.projectReferences ?? [];
  const configs =
    references.length === 0 ? [main] : references.map((ref) => configOf(ts.resolveProjectReferencePath(ref)));
  return configs.map((config) => projectOf(config, root));
}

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
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.MethodSignature,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.BindingElement,
  ts.SyntaxKind.ImportClause,
  ts.SyntaxKind.NamespaceImport,
  ts.SyntaxKind.ImportSpecifier,
  ts.SyntaxKind.ExportSpecifier,
  ts.SyntaxKind.JSDocTypedefTag,
  ts.SyntaxKind.JSDocCallbackTag,
  ts.SyntaxKind.JSDocPropertyTag,
]);

/**
 * Whether this name declares something. A plain import or export specifier repeats another file's choice, and a key of
 * an object literal with a known type refers to the property of that type.
 * @param {Name} node @param {ts.TypeChecker} checker
 */
function declares(node, checker) {
  const parent = node.parent;
  if (!DECLARING.has(parent.kind) || !('name' in parent) || parent.name !== node) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return parent.propertyName !== undefined;
  const literal = parent.parent;
  if (!ts.isObjectLiteralExpression(literal)) return true;
  return checker.getContextualType(literal)?.getProperty(node.text) === undefined;
}

/** The entry for a name declared in `file`: the longest `in` wins. @param {readonly Entry[]} entries @param {string} file */
const covering = (entries, file) =>
  entries
    .filter((entry) => (entry.in.endsWith('/') ? file.startsWith(entry.in) : file === entry.in))
    .sort((a, b) => b.in.length - a.in.length);

/**
 * The declarations the list renames, and the entries without any.
 * @param {string} root @param {readonly Project[]} projects @param {readonly Entry[]} entries
 */
export function declarationsOf(root, projects, entries) {
  /** @type {Declaration[]} */
  const declarations = [];
  /** @type {Set<Entry>} */
  const found = new Set();
  const sources = projects.flatMap((project) =>
    project.program.getSourceFiles().map((source) => ({ project, source })),
  );
  for (const { project, source } of sources) {
    const file = ownFile(root, source.fileName);
    const own = file === null ? [] : covering(entries, file);
    if (own.length === 0) continue;
    const names = namesIn(source);
    for (const node of [...names.code, ...names.docs]) {
      const matches = own.filter((entry) => entry.old === node.text);
      const [entry] = matches;
      if (entry === undefined || !declares(node, project.checker)) continue;
      for (const match of matches) found.add(match);
      if (entry.new !== entry.old) declarations.push({ project, source, node, entry });
    }
  }
  return { declarations, missing: entries.filter((entry) => !found.has(entry)) };
}

/**
 * The places the language service renames for one declaration. With an `as` alias in the answer (a re-export) the
 * places behind it are added, which only the form without aliases gives.
 * @param {Declaration} declaration
 */
function renameLocations({ project, source, node }) {
  const find = (/** @type {boolean} */ aliases) =>
    project.service.findRenameLocations(source.fileName, node.getStart(source), false, false, {
      providePrefixAndSuffixTextForRename: aliases,
    }) ?? [];
  const found = find(true);
  const aliased = found.some((at) => `${at.prefixText ?? ''}${at.suffixText ?? ''}`.includes(' as '));
  if (!aliased) return found;
  const key = (/** @type {ts.RenameLocation} */ at) => `${at.fileName}:${String(at.textSpan.start)}`;
  const known = new Set(found.map(key));
  return [...found, ...find(false).filter((at) => !known.has(key(at)))];
}

/** Whether a shorthand name starts at this place. @param {ts.SourceFile} source @param {number} start */
const shorthandAt = (source, start) =>
  namesIn(source).code.some((name) => name.getStart(source) === start && isShorthand(name));

/**
 * Adds what one rename location changes: the key or the variable of a shorthand, else the whole name.
 * @param {Map<string, Location>} locations @param {{ file: string, at: ts.RenameLocation, source: ts.SourceFile }} hit
 * @param {string} next
 */
function addLocation(locations, { file, at, source }, next) {
  const { start, length } = at.textSpan;
  // A place inside quotes is a string: it is listed as read as text, never written.
  if (/["'`]/.test(source.text.charAt(start - 1))) return;
  const key = `${file}:${String(start)}`;
  const location = locations.get(key) ?? { file, start, length };
  locations.set(key, location);
  if (at.suffixText?.startsWith(':') === true) location.key = next;
  else if (at.prefixText?.endsWith(': ') === true) location.value = next;
  else if (at.prefixText === undefined && at.suffixText === undefined && shorthandAt(source, start))
    location.value = next;
  else location.plain = next;
}

/** Every place to change, by `<file>:<start>`. @param {string} root @param {readonly Declaration[]} declarations */
export function locationsOf(root, declarations) {
  /** @type {Map<string, Location>} */
  const locations = new Map();
  for (const declaration of declarations)
    for (const at of renameLocations(declaration)) {
      const file = ownFile(root, at.fileName);
      const source = declaration.project.program.getSourceFile(at.fileName);
      if (file !== null && source !== undefined) addLocation(locations, { file, at, source }, declaration.entry.new);
    }
  return locations;
}

/** The new text of a location. @param {Location} location @param {string} old */
export function replacement({ plain, key, value }, old) {
  if (plain !== undefined) return plain;
  const [property, variable] = [key ?? old, value ?? old];
  return property === variable ? property : `${property}: ${variable}`;
}

/** Whether another module can read the declared name. @param {Declaration} declaration */
function exported({ project, source, node }) {
  const module = project.checker.getSymbolAtLocation(source);
  const symbol = project.checker.getSymbolAtLocation(node);
  if (module === undefined || symbol === undefined) return false;
  return project.checker
    .getExportsOfModule(module)
    .some((item) => (item.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(item) : item) === symbol);
}

/** The renamed exports and properties: what something can read as text. @param {readonly Declaration[]} declarations */
export const readable = (declarations) =>
  declarations.flatMap((declaration) => {
    const property = isPropertyName(declaration.node);
    const { old, new: next } = declaration.entry;
    return property || exported(declaration) ? [{ old, new: next, property }] : [];
  });
