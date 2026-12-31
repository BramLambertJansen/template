import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from 'tailwindcss';
import ts from 'typescript';
import { components } from '../../scripts/kit/catalog.mjs';

// Spec app-thema, part D: the record of the default look, derived from the source. Per file of the kit's UI one line for
// the file, one per string that holds a class, one per name that cn(), cva() or a className gets and one per number
// or boolean choice; then the four core style files, one line per block and declaration.
// Template only: neither this helper nor its test or record goes to the starter.
const ROOT = path.join(import.meta.dirname, '../..');
const UI_DIR = 'src/core/web/ui';
const STYLE_DIR = 'src/core/web/styles';
const STYLE_FILES = ['primitives.css', 'semantic.css', 'components.css', 'index.css'];
export const RECORD = 'test/ui/fixtures/default-look.txt';
export const RECORD_MESSAGE =
  'The default look changes. Name the component and the value in a changelog fragment (docs/template-changelog.d/), ' +
  'then record anew: pnpm exec vitest run test/ui/default-look-template.test.ts -u';

/** Path to content, both parts in the order of the record. */
export interface Sources {
  readonly ui: Readonly<Record<string, string>>;
  readonly styles: Readonly<Record<string, string>>;
}

export interface LookRules {
  // Tailwind's own answer (with index.css), plus the markers group and peer.
  readonly isClass: (word: string) => boolean;
  // Every variant value of the source index (components() in scripts/kit/catalog.mjs).
  readonly variantValues: ReadonlySet<string>;
}

const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const contents = (files: readonly string[]) => Object.fromEntries(files.map((file) => [file, read(file)]));

export function coreSources(): Sources {
  const ui = readdirSync(path.join(ROOT, UI_DIR), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .sort();
  return {
    ui: contents(ui.map((name) => `${UI_DIR}/${name}`)),
    styles: contents(STYLE_FILES.map((name) => `${STYLE_DIR}/${name}`)),
  };
}

function stylesheetFile(id: string, base: string): string {
  if (id === 'tailwindcss') return path.join(ROOT, 'node_modules/tailwindcss/index.css');
  return path.join(base, id);
}

async function tailwindKnows(): Promise<(word: string) => boolean> {
  const index = `${STYLE_DIR}/index.css`;
  const compiler = await compile(read(index), {
    base: path.join(ROOT, STYLE_DIR),
    from: path.join(ROOT, index),
    loadStylesheet: async (id, base) => {
      const file = stylesheetFile(id, base);
      return Promise.resolve({ path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') });
    },
  });
  // build() is cumulative: a word is a class when adding it changes the output.
  let output = compiler.build([]);
  const answers = new Map<string, boolean>();
  return (word) => {
    const known = answers.get(word);
    if (known !== undefined) return known;
    const next = compiler.build([word]);
    const answer = next !== output;
    output = next;
    answers.set(word, answer);
    return answer;
  };
}

const MARKER = /^(group|peer)(\/[\w-]+)?$/;

export async function lookRules(): Promise<LookRules> {
  const knows = await tailwindKnows();
  return {
    isClass: (word) => MARKER.test(word) || knows(word),
    variantValues: new Set(components(ROOT).flatMap((component) => Object.values(component.variants).flat())),
  };
}

function isText(node: ts.Node): node is ts.LiteralLikeNode {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  );
}

// The property whose value this string is, also as part of a joined or template string.
function propertyOf(node: ts.Node): string | undefined {
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent)) return parent.initializer === node ? parent.name.getText() : undefined;
  const joins = ts.isBinaryExpression(parent) || ts.isTemplateExpression(parent) || ts.isTemplateSpan(parent);
  return joins || ts.isParenthesizedExpression(parent) ? propertyOf(parent) : undefined;
}

// Part of what cn(), cva() or a className gets: a constant, prop, recipe or variant map, also behind a condition.
function isPassed(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isSourceFile(parent) || (ts.isPropertyAssignment(parent) && parent.name === node)) return false;
  if (ts.isJsxAttribute(parent)) return parent.name.getText() === 'className' && parent.name !== node;
  if (ts.isCallExpression(parent) && parent.expression !== node && ['cn', 'cva'].includes(parent.expression.getText()))
    return true;
  return isPassed(parent);
}

// A number or boolean as written, or undefined.
function fixedValue(node: ts.Expression): string | undefined {
  const value = ts.isPrefixUnaryExpression(node) ? node.operand : node;
  const boolean = value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword;
  return boolean || ts.isNumericLiteral(value) ? node.getText() : undefined;
}

// `name = value` for a number or boolean as JSX attribute or as default of a prop or parameter.
function choice(node: ts.Node): string | undefined {
  let value: string | undefined;
  if (ts.isJsxAttribute(node)) {
    const { initializer } = node;
    if (initializer === undefined) value = 'true';
    else if (ts.isJsxExpression(initializer) && initializer.expression !== undefined)
      value = fixedValue(initializer.expression);
  } else if ((ts.isBindingElement(node) || ts.isParameter(node)) && node.initializer !== undefined) {
    value = fixedValue(node.initializer);
  } else return undefined;
  return value === undefined ? undefined : `${node.name.getText()} = ${value}`;
}

// What one node adds to the record, without the file name.
function entry(node: ts.Node, rules: LookRules): string | undefined {
  if (ts.isIdentifier(node)) return node.text !== 'undefined' && isPassed(node) ? `uses ${node.text}` : undefined;
  if (!isText(node)) return choice(node);
  const words = rules.variantValues.has(node.text)
    ? [node.text]
    : node.text.split(/\s+/).filter((word) => word !== '' && rules.isClass(word));
  if (words.length === 0) return undefined;
  const property = propertyOf(node);
  return `${property === undefined ? '' : `${property} = `}${words.join(' ')}`;
}

function uiLines(file: string, source: string, rules: LookRules): string[] {
  const lines = [file];
  const visit = (node: ts.Node) => {
    const text = entry(node, rules);
    if (text !== undefined) lines.push(`${file}: ${text}`);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return lines;
}

// Without comments and with white space collapsed; every line carries the blocks it stands in.
function styleLines(file: string, css: string): string[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: string[] = [];
  const lines: string[] = [];
  let current = '';
  const take = () => {
    const text = current.replace(/\s+/g, ' ').trim();
    current = '';
    return text;
  };
  const statement = () => {
    const text = take();
    if (text !== '') lines.push(`${file}: ${blocks.join(' > ')} | ${text};`);
  };
  for (const [token] of plain.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^"'{};]+/g)) {
    if (token === '{') {
      blocks.push(take());
      lines.push(`${file}: ${blocks.join(' > ')} {`);
    } else if (token === ';') statement();
    else if (token === '}') {
      statement();
      blocks.pop();
    } else current += token;
  }
  return lines;
}

export function deriveLook({ ui, styles }: Sources, rules: LookRules): string {
  const lines = [
    ...Object.entries(ui).flatMap(([file, source]) => uiLines(file, source, rules)),
    ...Object.entries(styles).flatMap(([file, css]) => styleLines(file, css)),
  ];
  return `${lines.join('\n')}\n`;
}
