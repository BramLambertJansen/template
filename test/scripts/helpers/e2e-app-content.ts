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
const OVERRIDABLE = [
  ...['account', 'errors'].flatMap((set) => [`${set}.ts`, `${set}.en.ts`, `${set}.nl.ts`]),
  'design-system.ts',
].map((file) => `src/core/web/copy/${file}`);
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

/** What a test of the account module may not write out (spec account-module, "Closing (PR 7)"). */
export interface AccountRules {
  /** The default paths of the module, without `home`. */
  readonly paths: readonly string[];
  /** The texts of the module and the role labels; empty where the texts are not checked. */
  readonly texts: ReadonlySet<string>;
  /** The fixed parts of the text functions. */
  readonly fragments: readonly string[];
}

export interface AccountFinding {
  readonly file: string;
  readonly line: number;
  /** A default path, a text of the module, a group of `copy` of the app, or a route of the app that is opened. */
  readonly kind: 'path' | 'text' | 'group' | 'route';
  readonly text: string;
}

const APP_GROUPS = new Set(['nav', 'menu', 'home', 'dashboard', 'files']);
const FRAGMENT_LENGTH = 8;
const SENTINEL = '\u0000';

/** The fixed parts of every text function, at any depth, from the length at which they tell a text apart. */
export function textFragments(value: unknown): string[] {
  if (typeof value === 'function') {
    const all = Array.from({ length: value.length }, () => SENTINEL);
    // A second call with the later arguments empty reaches the branch that a flag adds nothing in.
    const calls = [all, all.map((arg, index) => (index === 0 ? arg : ''))];
    const parts = calls.flatMap((args) => String(Reflect.apply(value, undefined, args)).split(SENTINEL));
    return [...new Set(parts.filter((part) => part.length >= FRAGMENT_LENGTH))];
  }
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textFragments) : [];
}

/** True for the title of a test or a group: the first argument of `test`, `it` or `describe`, however it is chained. */
function isTitle(node: ts.Node): boolean {
  let expression: ts.Node = node;
  while (ts.isTemplateSpan(expression.parent) || ts.isTemplateExpression(expression.parent))
    expression = expression.parent;
  if (ts.isTemplateHead(node)) expression = node.parent;
  const call = expression.parent;
  if (!ts.isCallExpression(call) || call.arguments[0] !== expression) return false;
  let callee: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) callee = callee.expression;
  return ts.isIdentifier(callee) && ['test', 'it', 'describe'].includes(callee.text);
}

type Written =
  ts.StringLiteralLike | ts.RegularExpressionLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail;

/** A string literal, a fixed part of a template, or a pattern. */
const isWritten = (node: ts.Node): node is Written =>
  ts.isStringLiteralLike(node) ||
  ts.isRegularExpressionLiteral(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddle(node) ||
  ts.isTemplateTail(node);

const writtenText = (node: Written): string => (ts.isRegularExpressionLiteral(node) ? plainText(node) : node.text);

// What can follow a path without making it a longer one: the end, the next part of a URL, or in the source of a pattern
// an anchor, a group, a choice, a class, an escape or any run of characters.
const PATH_END = String.raw`(?=$|[/?#$|()[\\]|\.[*+?])`;

/**
 * A path in whole segments. A pattern holds it anywhere; other text, also the source of a RegExp, begins with it.
 */
function holdsPath(node: Written, value: string): boolean {
  if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return false;
  const pattern = ts.isRegularExpressionLiteral(node);
  const source = pattern ? node.text.slice(1, node.text.lastIndexOf('/')) : node.text;
  // `\/` and `\-` are the character itself, so `\-` goes on with the segment.
  const plain = source.replace(/\\([/-])/g, '$1');
  return new RegExp(`${pattern ? '' : String.raw`^\^?`}${value}${PATH_END}`).test(plain);
}

function holdsText(node: Written, { texts, fragments }: AccountRules): boolean {
  if (texts.size === 0) return false;
  const value = writtenText(node);
  if (fragments.some((fragment) => value.includes(fragment))) return true;
  // The fixed parts of the text functions count as texts too: `is ingetrokken` and `/^Acties voor/` are parts of one.
  const partOfOne = (): boolean => [...texts, ...fragments].some((known) => known.includes(value));
  if (ts.isRegularExpressionLiteral(node)) return (value.match(/\p{L}/gu)?.length ?? 0) >= 4 && partOfOne();
  return texts.has(value) || (value.length >= FRAGMENT_LENGTH && value.includes(' ') && partOfOne());
}

/** `/` as a whole value, or the files screen of the app. */
function opensAppRoute(node: Written): boolean {
  if (holdsPath(node, '/bestanden')) return true;
  return ts.isStringLiteralLike(node) && /^\/(?:$|[?#])/.test(node.text);
}

function writtenKinds(node: Written, rules: AccountRules): AccountFinding['kind'][] {
  const kinds: AccountFinding['kind'][] = [];
  if (rules.paths.some((value) => holdsPath(node, value))) kinds.push('path');
  if (holdsText(node, rules)) kinds.push('text');
  if (opensAppRoute(node)) kinds.push('route');
  return kinds;
}

/** `copy.menu`, `copy['menu']` and `const { menu } = copy`: the group of the app that is read, or null. */
function appGroup(node: ts.Node): string | null {
  let name: string | null = null;
  let object: ts.Node | undefined;
  if (ts.isPropertyAccessExpression(node)) [object, name] = [node.expression, node.name.text];
  else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    [object, name] = [node.expression, node.argumentExpression.text];
  else if (ts.isBindingElement(node) && ts.isVariableDeclaration(node.parent.parent))
    [object, name] = [node.parent.parent.initializer, (node.propertyName ?? node.name).getText()];
  const isCopy = object !== undefined && ts.isIdentifier(object) && object.text === 'copy';
  return isCopy && name !== null && APP_GROUPS.has(name) ? `copy.${name}` : null;
}

/** Every place in a test where it writes out what an app can change. Comments and test titles do not count. */
export function accountContent(file: string, text: string, rules: AccountRules): AccountFinding[] {
  const source = parse(file, text);
  return nodesOf(source).flatMap((node) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const group = appGroup(node);
    if (group !== null) return [{ file, line, kind: 'group' as const, text: group }];
    if (!isWritten(node) || isTitle(node)) return [];
    return writtenKinds(node, rules).map((kind) => ({ file, line, kind, text: writtenText(node) }));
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
