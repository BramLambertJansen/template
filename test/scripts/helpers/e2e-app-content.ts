// The scans of spec kit-and-app-parts, AC-42 and AC-91, on the syntax tree of an e2e source. A kit spec ships to every
// app, so it may not name what an app can replace: its headings, its own texts and its menu.
// Limit (spec): a text of the app that other kit code or core's ui.ts also writes is not seen.
import path from 'node:path';
import ts from 'typescript';

export interface AppTexts {
  /** Every text in `copy`. */
  readonly copy: ReadonlySet<string>;
  /** Every text in `errorTexts`. */
  readonly errors: ReadonlySet<string>;
  /** The menu texts, `copy.nav`. */
  readonly nav: ReadonlySet<string>;
  /** The texts that kit code in src/ writes itself. */
  readonly kitWritten: ReadonlySet<string>;
}

// An app can override the texts in these, so they do not count as texts that the kit writes itself.
const OVERRIDABLE = ['account.ts', 'design-system.ts', 'errors.ts'].map((file) => `src/core/web/copy/${file}`);
const NOT_KIT_CODE = /\.test\.tsx?$|\.test-helper\.|(?:^|\/)testing\.tsx$/;

export const writesKitTexts = (file: string): boolean =>
  file.startsWith('src/') && /\.tsx?$/.test(file) && !NOT_KIT_CODE.test(file) && !OVERRIDABLE.includes(file);

/** Every string value in a text object, at any depth; a text function has none. */
export function textValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textValues) : [];
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

function nodesOf(root: ts.Node): ts.Node[] {
  const all: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    all.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return all;
}

/** The texts a source writes: string literals and the text between JSX tags. */
export function writtenTexts(file: string, text: string): string[] {
  return nodesOf(parse(file, text)).flatMap((node) => {
    if (ts.isStringLiteralLike(node)) return [node.text];
    return ts.isJsxText(node) ? [node.text.trim()] : [];
  });
}

function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const found = object.properties.find(
    (entry): entry is ts.PropertyAssignment => ts.isPropertyAssignment(entry) && entry.name.getText() === name,
  );
  return found?.initializer;
}

/** `'h1'` or `'link'` when the literal is the name of a `getByRole` locator of that kind. */
function locatorOf(literal: ts.StringLiteralLike): 'h1' | 'link' | null {
  const assignment = literal.parent;
  if (!ts.isPropertyAssignment(assignment) || assignment.name.getText() !== 'name') return null;
  const options = assignment.parent;
  const call = options.parent;
  if (!ts.isCallExpression(call) || !call.expression.getText().endsWith('getByRole')) return null;
  const [role] = call.arguments;
  if (role === undefined || !ts.isStringLiteralLike(role)) return null;
  if (role.text === 'link') return 'link';
  return role.text === 'heading' && property(options, 'level')?.getText() === '1' ? 'h1' : null;
}

function finding(literal: ts.StringLiteralLike, texts: AppTexts): string | null {
  const { text } = literal;
  const locator = locatorOf(literal);
  if (locator === 'h1' && texts.copy.has(text)) return `h1 locator with the app text '${text}'`;
  if (locator === 'link' && texts.nav.has(text)) return `link locator with the menu text '${text}'`;
  const appText = texts.copy.has(text) || texts.errors.has(text);
  return appText && !texts.kitWritten.has(text) ? `literal that only the app writes: '${text}'` : null;
}

/** `file:line: what` for every literal in the source that names app content. */
export function appContent(file: string, text: string, texts: AppTexts): string[] {
  const source = parse(file, text);
  return nodesOf(source).flatMap((node) => {
    if (!ts.isStringLiteralLike(node)) return [];
    const found = finding(node, texts);
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    return found === null ? [] : [`${file}:${String(line)}: ${found}`];
  });
}

const reachesApp = (file: string, specifier: string): boolean => {
  if (specifier.startsWith('#')) return true;
  if (!specifier.startsWith('.')) return false;
  const target = path.posix.join(path.posix.dirname(file), specifier);
  return target.startsWith('src/') || target.startsWith('e2e/support/');
};

/** `file: imports <specifier>` for every import of a smoke spec from src/ or e2e/support/. */
export function smokeImports(file: string, text: string): string[] {
  return ts
    .preProcessFile(text, true, true)
    .importedFiles.filter(({ fileName }) => reachesApp(file, fileName))
    .map(({ fileName }) => `${file}: imports ${fileName}`);
}
