import path from 'node:path';
import ts from 'typescript';

export interface UiComponent {
  readonly name: string;
  readonly source: string;
  readonly isPublic: boolean;
  readonly variants: Readonly<Record<string, readonly string[]>>;
  readonly symbol: ts.Symbol;
  readonly declaration: ts.Declaration;
  /** The top-level declaration it stands in: that of the parent for a part such as `Table.Row`. */
  readonly top: ts.Declaration;
}

export interface UiSource {
  readonly root: string;
  readonly checker: ts.TypeChecker;
  readonly files: readonly ts.SourceFile[];
  readonly components: readonly UiComponent[];
  readonly errors: readonly string[];
}

export function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

export function isUiFile(file: string): boolean {
  return /^(src\/core\/web\/ui|src\/web\/ui)\//.test(file);
}

export function canonical(checker: ts.TypeChecker, symbol: ts.Symbol | undefined): ts.Symbol | undefined {
  return symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol)
    : symbol;
}

const APP_BARREL = 'src/web/ui/index.ts';
const KIT_BARREL = 'src/web/ui/kit.ts';

/** What a file of the source exports; undefined when the source does not have the file. */
function fileExports(source: UiSource, rel: string): ts.Symbol[] | undefined {
  const file = source.files.find((item) => relativeFile(source.root, item.fileName) === rel);
  if (file === undefined) return undefined;
  const module = source.checker.getSymbolAtLocation(file);
  return module === undefined ? [] : source.checker.getExportsOfModule(module);
}

function namesPerSymbol(source: UiSource, exported: readonly ts.Symbol[]): Map<ts.Symbol, string[]> {
  const names = new Map<ts.Symbol, string[]>();
  for (const item of exported) {
    const symbol = canonical(source.checker, item);
    if (symbol !== undefined) exportedNames(symbol, item.name, { source, names });
  }
  return names;
}

export function barrelExports(source: UiSource): Map<ts.Symbol, string[]> {
  return namesPerSymbol(source, fileExports(source, APP_BARREL) ?? []);
}

/** The names that an own export of index.ts hides from kit.ts; empty without kit.ts. */
export function hiddenKitNames(source: UiSource): string[] {
  const app = new Map((fileExports(source, APP_BARREL) ?? []).map((item) => [item.name, item]));
  return (fileExports(source, KIT_BARREL) ?? []).flatMap((item) => {
    const own = app.get(item.name);
    // `export *` never passes `default` on, so two default exports hide nothing.
    if (item.name === 'default' || own === undefined) return [];
    return canonical(source.checker, own) === canonical(source.checker, item) ? [] : [item.name];
  });
}

/** The exports of kit.ts, as barrelExports gives those of index.ts; undefined without kit.ts. */
export function kitExports(source: UiSource): Map<ts.Symbol, string[]> | undefined {
  const exported = fileExports(source, KIT_BARREL);
  return exported === undefined ? undefined : namesPerSymbol(source, exported);
}

export function walk(node: ts.Node, visit: (child: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => {
    walk(child, visit);
  });
}

function exportedNames(
  symbol: ts.Symbol,
  name: string,
  state: { source: UiSource; names: Map<ts.Symbol, string[]>; ancestors?: ReadonlySet<ts.Symbol> },
): void {
  if (state.ancestors?.has(symbol)) return;
  const previous = state.names.get(symbol) ?? [];
  if (previous.includes(name)) return;
  state.names.set(symbol, [...previous, name]);
  const declaration = symbol.valueDeclaration;
  if (declaration === undefined) return;
  const type = state.source.checker.getTypeOfSymbolAtLocation(symbol, declaration);
  for (const property of type.getProperties()) {
    const node = property.valueDeclaration;
    if (
      node !== undefined &&
      isUiFile(relativeFile(state.source.root, node.getSourceFile().fileName)) &&
      /^[A-Z]/.test(property.name)
    ) {
      exportedNames(property, `${name}.${property.name}`, {
        ...state,
        ancestors: new Set([...(state.ancestors ?? []), symbol]),
      });
    }
  }
}

/** `all`: also every other file of the frontend, for the component search, so that a screen without a route counts. */
export function uiSource(directory = '.', { all = false } = {}): UiSource {
  const root = path.resolve(directory);
  const rootNames = [
    'src/core/web/ui',
    'src/web/ui',
    'src/web/features/design-system',
    'src/web/features/layout',
    ...(all ? ['src/web', 'src/core/web'] : []),
  ].flatMap((directory) =>
    ts.sys.readDirectory(path.join(root, directory), ['.ts', '.tsx'], ['**/*.test.*', '**/*.gen.ts']),
  );
  const main = path.join(root, 'src/web/main.tsx');
  if (ts.sys.fileExists(main)) rootNames.push(main);
  const options = compilerOptions(root);
  const program = ts.createProgram(rootNames, options);
  const checker = program.getTypeChecker();
  const files = program.getSourceFiles().filter((file) => relativeFile(root, file.fileName).startsWith('src/'));
  const components = files
    .filter((file) => isUiFile(relativeFile(root, file.fileName)))
    .flatMap((file) => discover({ root, checker, file }));
  const errors = program
    .getSyntacticDiagnostics()
    .map(
      (diagnostic) =>
        `${relativeFile(root, diagnostic.file.fileName)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`,
    );
  return { root, checker, files, components, errors };
}

function compilerOptions(root: string): ts.CompilerOptions {
  return {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    types: [],
    skipLibCheck: true,
    paths: {
      '#core/*': [path.join(root, 'src/core/*')],
      '#web/*': [path.join(root, 'src/web/*')],
      '#shared/*': [path.join(root, 'src/shared/*')],
    },
  };
}

/** The components that a file declares at its top level, exported or not, with their parts. */
export function discover({
  root,
  checker,
  file,
}: {
  root: string;
  checker: ts.TypeChecker;
  file: ts.SourceFile;
}): UiComponent[] {
  const module = checker.getSymbolAtLocation(file);
  const exports = new Set(
    module === undefined ? [] : checker.getExportsOfModule(module).map((s) => canonical(checker, s)),
  );
  const result: UiComponent[] = [];
  for (const statement of file.statements) {
    const declarations = ts.isVariableStatement(statement) ? statement.declarationList.declarations : [statement];
    for (const declaration of declarations) {
      const candidate = componentCandidate(declaration, { checker, file });
      if (candidate === undefined) continue;
      const isPublic = exports.has(candidate.symbol);
      result.push(...componentTree(candidate, { root, checker, file, isPublic, top: candidate.node }));
    }
  }
  return result;
}

interface Candidate {
  readonly symbol: ts.Symbol;
  readonly name: string;
  readonly type: ts.Type;
  readonly node: ts.Declaration;
}

function componentTree(
  candidate: Candidate,
  context: {
    root: string;
    checker: ts.TypeChecker;
    file: ts.SourceFile;
    isPublic: boolean;
    top: ts.Declaration;
    ancestors?: ReadonlySet<ts.Symbol>;
  },
): UiComponent[] {
  const { symbol, name, type, node } = candidate;
  if (!/^[A-Z]/.test(name.split('.').at(-1) ?? '')) return [];
  if (context.ancestors?.has(symbol)) return [];
  const contextType = type.getSymbol();
  if (
    contextType?.name === 'Context' &&
    contextType.declarations?.some((item) => /node_modules\/@types\/react\//.test(item.getSourceFile().fileName))
  )
    return [];
  const own = type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0;
  const current: UiComponent[] = own
    ? [
        {
          name,
          source: relativeFile(context.root, context.file.fileName),
          isPublic: context.isPublic,
          variants: variants({ root: context.root, checker: context.checker, declaration: node, type }),
          symbol,
          declaration: node,
          top: context.top,
        },
      ]
    : [];
  const children = type.getProperties().flatMap((property) => {
    const declaration = property.valueDeclaration;
    if (declaration === undefined || declaration.getSourceFile() !== context.file || property === symbol) return [];
    return componentTree(
      {
        symbol: property,
        name: `${name}.${property.name}`,
        type: context.checker.getTypeOfSymbolAtLocation(property, declaration),
        node: declaration,
      },
      { ...context, ancestors: new Set([...(context.ancestors ?? []), symbol]) },
    );
  });
  return [...current, ...children];
}

function componentCandidate(node: ts.Node, { checker, file }: { checker: ts.TypeChecker; file: ts.SourceFile }) {
  if (
    !ts.isFunctionDeclaration(node) &&
    !ts.isVariableDeclaration(node) &&
    !ts.isClassDeclaration(node) &&
    !ts.isModuleDeclaration(node) &&
    !ts.isExportAssignment(node)
  )
    return undefined;
  const module = checker.getSymbolAtLocation(file);
  const name = ts.isExportAssignment(node) ? undefined : node.name;
  const symbol =
    name === undefined
      ? module === undefined
        ? undefined
        : checker.getExportsOfModule(module).find((item) => item.name === 'default')
      : checker.getSymbolAtLocation(name);
  if (symbol === undefined) return undefined;
  const label =
    name?.getText() ??
    path
      .basename(file.fileName)
      .replace(/\.[^.]+$/, '')
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('');
  const type =
    ts.isClassDeclaration(node) || ts.isModuleDeclaration(node)
      ? checker.getTypeOfSymbolAtLocation(symbol, node)
      : checker.getTypeAtLocation(ts.isExportAssignment(node) ? node.expression : node);
  return { symbol, name: label, type, node };
}

export function literals(type: ts.Type): string[] {
  const members = type.isUnion() ? type.types : [type];
  if (
    members.some(
      (member) => (member.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.Undefined | ts.TypeFlags.Null)) === 0,
    )
  )
    return [];
  return members.flatMap((member) => (member.isStringLiteral() ? [member.value] : [])).sort();
}

function variants({
  root,
  checker,
  declaration,
  type,
}: {
  root: string;
  checker: ts.TypeChecker;
  declaration: ts.Declaration;
  type: ts.Type;
}) {
  const signature = type.getCallSignatures()[0] ?? type.getConstructSignatures()[0];
  const parameter = signature?.parameters[0];
  if (parameter === undefined) return {};
  const props = checker.getTypeOfSymbolAtLocation(parameter, declaration);
  // The order of the checker depends on which file it read first; the place in the source does not.
  const place = (property: ts.Symbol) => property.declarations?.[0]?.pos ?? 0;
  const properties = props.getProperties().toSorted((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
  return Object.fromEntries(
    properties.flatMap((property) => {
      // Platform props (HTML/ARIA) are no component variants. For own props, also follow imported and mapped types.
      if (
        property.declarations?.every((node) =>
          /node_modules\/@types\/react\//.test(relativeFile(root, node.getSourceFile().fileName)),
        )
      )
        return [];
      const values = literals(checker.getTypeOfSymbolAtLocation(property, declaration));
      return values.length > 1 ? [[property.name, values]] : [];
    }),
  );
}
