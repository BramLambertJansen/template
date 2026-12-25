// The scans of spec kit-and-app-parts, AC-42 and AC-91, on the syntax tree of an e2e source. A kit spec ships to every
// app, so it may not name what an app can replace: its headings, its own texts and its menu.
// Limit (spec): a text of the app that other kit code or core's ui.ts also writes is only seen in a heading or link
// locator; a template with `${}` and a part of a text are not seen.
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

/** A regular expression counts as its plain text: without flags, anchors and escapes of punctuation. */
function plainText(literal: Literal): string {
  if (!ts.isRegularExpressionLiteral(literal)) return literal.text;
  const body = literal.text.slice(1, literal.text.lastIndexOf('/'));
  return body.replace(/^\^|\$$/g, '').replace(/\\(\W)/g, '$1');
}

type Literal = ts.StringLiteralLike | ts.RegularExpressionLiteral;

const isLiteral = (node: ts.Node): node is Literal =>
  ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node);

// A lookup on the whole page or in `main` can find the title of the page; one inside a section finds an example.
const PAGE_WIDE = /(?:^|\.)\w*[pP]age$|getByRole\('main'\)$/;

/**
 * `'heading'`: the title of a page, by level 1 or by a page-wide lookup without a level. `'example'`: a heading without a
 * level inside a part of the page, where kit code may write the text itself. `'link'`: a link locator.
 */
function locatorOf(literal: Literal): 'heading' | 'example' | 'link' | null {
  const assignment = literal.parent;
  if (!ts.isPropertyAssignment(assignment) || assignment.name.getText() !== 'name') return null;
  const options = assignment.parent;
  const call = options.parent;
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return null;
  const [role] = call.arguments;
  if (call.expression.name.text !== 'getByRole' || role === undefined || !ts.isStringLiteralLike(role)) return null;
  if (role.text === 'link') return 'link';
  if (role.text !== 'heading') return null;
  const level = property(options, 'level')?.getText();
  if (level !== undefined) return level === '1' ? 'heading' : null;
  return PAGE_WIDE.test(call.expression.expression.getText()) ? 'heading' : 'example';
}

function finding(literal: Literal, texts: AppTexts): string | null {
  const text = plainText(literal);
  const locator = locatorOf(literal);
  if (locator === 'heading' && texts.copy.has(text)) return `heading locator with the app text '${text}'`;
  if (locator === 'link' && texts.nav.has(text)) return `link locator with the menu text '${text}'`;
  const appText = texts.copy.has(text) || texts.errors.has(text);
  return appText && !texts.kitWritten.has(text) ? `literal that only the app writes: '${text}'` : null;
}

/** `file:line: what` for every literal in the source that names app content. */
export function appContent(file: string, text: string, texts: AppTexts): string[] {
  const source = parse(file, text);
  return nodesOf(source).flatMap((node) => {
    if (!isLiteral(node)) return [];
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
