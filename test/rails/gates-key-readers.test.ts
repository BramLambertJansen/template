import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { KEY_PAREN } from '../../rails/hooks/lib/path-table.mjs';

// Lesson #1379, case 3 (it happened in #1631): a script reads a renamed key of `.claude/gates.json` from the raw
// object, so a file written with the other name is read as if the key were missing. A test over the syntax tree, per
// tracked script in scripts/ and rails/ that names gates.json. It does not see: a value that another file hands over,
// code in a file that does not name gates.json, a key held in a constant, a callback parameter, a `for…of` variable, an
// assignment to a property, a method of an own object or class, and a variable, function or object that holds the
// translated value in one place and the raw one in another (that counts as translated, on purpose). It goes away with the
// Dutch names in stage H.
const ROOT = path.resolve(import.meta.dirname, '../..');
const RENAMED = new Set<string>(KEY_PAREN.flat());
const TRANSLATORS = new Set(['dutchGates', 'loadConfig']);
const GATES_PATH = /(^|\/)gates\.json$/;
const JSON_PATH = /\.json$/;

type Source = 'raw' | 'translated' | undefined;
type FunctionNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

interface Read {
  file: string;
  line: number;
  key: string;
  source: Source;
}

interface Script {
  tree: ts.SourceFile;
  checker: ts.TypeChecker;
  nodes: ts.Node[];
  uses: Map<ts.Symbol, ts.Identifier[]>;
}

/** One walk back from a value: what parameters are bound to, and what was already visited. */
interface Walk {
  script: Script;
  bound: ReadonlyMap<ts.Declaration, ts.Expression>;
  seen: Set<ts.Node>;
  inside: ReadonlySet<FunctionNode>;
}

const isFunctionNode = (node: ts.Node): node is FunctionNode =>
  ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node);

function descendants(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

/** A type checker over this one file, only to know which names belong together. */
function checkerFor(tree: ts.SourceFile): ts.TypeChecker {
  const name = tree.fileName;
  const host: ts.CompilerHost = {
    getSourceFile: (file) => (file === name ? tree : undefined),
    getDefaultLibFileName: () => '',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (file) => file === name,
    readFile: () => undefined,
  };
  return ts.createProgram([name], { allowJs: true, noResolve: true, noLib: true }, host).getTypeChecker();
}

function symbolOf(checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined {
  if (ts.isShorthandPropertyAssignment(node.parent)) return checker.getShorthandAssignmentValueSymbol(node.parent);
  return checker.getSymbolAtLocation(node);
}

function parsed(file: string, text: string): Script {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const checker = checkerFor(tree);
  const nodes = descendants(tree);
  const uses = new Map<ts.Symbol, ts.Identifier[]>();
  for (const node of nodes.filter(ts.isIdentifier)) {
    const symbol = symbolOf(checker, node);
    if (symbol !== undefined) uses.set(symbol, [...(uses.get(symbol) ?? []), node]);
  }
  return { tree, checker, nodes, uses };
}

const freshWalk = (script: Script): Walk => ({ script, bound: new Map(), seen: new Set(), inside: new Set() });

/** The function a declaration names: `function f()` or `const f = () => …`. */
function functionOf(declaration: ts.Declaration): FunctionNode | undefined {
  if (isFunctionNode(declaration)) return declaration;
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return undefined;
  return isFunctionNode(declaration.initializer) ? declaration.initializer : undefined;
}

function calledFunction(script: Script, call: ts.CallExpression): FunctionNode | undefined {
  const declarations = symbolOf(script.checker, call.expression)?.declarations ?? [];
  return declarations.map(functionOf).find((found) => found !== undefined);
}

/** What the calls in this file give to this parameter. */
function argumentsFor(script: Script, parameter: ts.ParameterDeclaration): ts.Expression[] {
  const owner = parameter.parent;
  if (!isFunctionNode(owner)) return [];
  const named = owner.name ?? (ts.isVariableDeclaration(owner.parent) ? owner.parent.name : undefined);
  const symbol = named === undefined ? undefined : symbolOf(script.checker, named);
  const index = owner.parameters.indexOf(parameter);
  return (symbol === undefined ? [] : (script.uses.get(symbol) ?? [])).flatMap((use) => {
    if (!ts.isCallExpression(use.parent) || use.parent.expression !== use) return [];
    const argument = use.parent.arguments[index];
    return argument === undefined ? [] : [argument];
  });
}

function declaredValues(walk: Walk, declaration: ts.Declaration): ts.Expression[] {
  // A destructured name takes its value from the variable, parameter or outer pattern around it.
  if (ts.isBindingElement(declaration)) return declaredValues(walk, declaration.parent.parent);
  if (ts.isVariableDeclaration(declaration))
    return declaration.initializer === undefined ? [] : [declaration.initializer];
  if (!ts.isParameter(declaration)) return [];
  const bound = walk.bound.get(declaration);
  return bound === undefined ? argumentsFor(walk.script, declaration) : [bound];
}

const declaredFor = (walk: Walk, symbol: ts.Symbol): ts.Expression[] =>
  (symbol.declarations ?? []).flatMap((declaration) => declaredValues(walk, declaration));

const assignedTo = (script: Script, symbol: ts.Symbol): ts.Expression[] =>
  (script.uses.get(symbol) ?? []).flatMap((use) => {
    const parent = use.parent;
    const assigns = ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    return assigns ? [parent.right] : [];
  });

/** Every value a name can get: its declaration, the calls of a parameter and later assignments. */
const valuesOf = (walk: Walk, symbol: ts.Symbol): ts.Expression[] => [
  ...declaredFor(walk, symbol),
  ...assignedTo(walk.script, symbol),
];

/** Of separate calls each one counts: one raw caller is a raw read, whatever the other callers give. */
function strictest(walk: Walk, nodes: readonly ts.Node[]): Source {
  const found = nodes.map((node) => sourceOf(walk, node));
  return found.includes('raw') ? 'raw' : found.find((source) => source !== undefined);
}

/** A name: what its callers or its declaration give, unless a later assignment translates it. */
function nameSource(walk: Walk, symbol: ts.Symbol): Source {
  const assigned = combined(walk, assignedTo(walk.script, symbol));
  return assigned === 'translated' ? assigned : (strictest(walk, declaredFor(walk, symbol)) ?? assigned);
}

/** Within one variable or function the translated value wins over the raw one. */
function combined(walk: Walk, nodes: readonly ts.Node[]): Source {
  const found = nodes.map((node) => sourceOf(walk, node));
  if (found.includes('translated')) return 'translated';
  return found.includes('raw') ? 'raw' : undefined;
}

/** Is the path of gates.json in this argument: as a text or a constant, also in `path.join` or in an object? */
function holdsPath(walk: Walk, node: ts.Node, seen = new Set<ts.Node>()): boolean {
  if (seen.has(node) || isFunctionNode(node)) return false;
  seen.add(node);
  if (ts.isStringLiteralLike(node) || ts.isTemplateTail(node)) return GATES_PATH.test(node.text);
  if (ts.isCallExpression(node) && !/^path\.(join|resolve)$/.test(node.expression.getText())) return false;
  if (ts.isIdentifier(node)) {
    const symbol = symbolOf(walk.script.checker, node);
    return symbol !== undefined && valuesOf(walk, symbol).some((value) => holdsPath(walk, value, seen));
  }
  return ts.forEachChild(node, (child) => holdsPath(walk, child, seen) || undefined) === true;
}

function returned(owner: FunctionNode): ts.Expression[] {
  const body = owner.body;
  if (body === undefined) return [];
  if (!ts.isBlock(body)) return [body];
  return descendants(body).flatMap((node) => {
    if (!ts.isReturnStatement(node) || node.expression === undefined) return [];
    return ts.findAncestor(node, isFunctionNode) === owner ? [node.expression] : [];
  });
}

/** What an own function returns for this call: its parameters stand for the arguments of this call only. */
function returnSource(walk: Walk, call: ts.CallExpression): Source {
  const own = calledFunction(walk.script, call);
  if (own === undefined || walk.inside.has(own)) return undefined;
  const bound = new Map(walk.bound);
  own.parameters.forEach((parameter, index) => {
    const argument = call.arguments[index];
    if (argument !== undefined) bound.set(parameter, argument);
  });
  return combined({ ...walk, bound, seen: new Set(), inside: new Set([...walk.inside, own]) }, returned(own));
}

function callName(call: ts.CallExpression): string {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
}

/** Does this call name another JSON file, as in `JSON.parse(readFileSync('package.json', 'utf8'))`? */
const namesOtherJson = (call: ts.CallExpression): boolean =>
  descendants(call).some(
    (node) =>
      (ts.isStringLiteralLike(node) || ts.isTemplateTail(node)) &&
      JSON_PATH.test(node.text) &&
      !GATES_PATH.test(node.text),
  );

function callSource(walk: Walk, call: ts.CallExpression): Source {
  if (TRANSLATORS.has(callName(call))) return 'translated';
  // Without an app file `combined` returns its first argument as it is.
  if (callName(call) === 'combined') return combined(walk, call.arguments.slice(0, 1));
  if (call.expression.getText() === 'JSON.parse') return namesOtherJson(call) ? undefined : 'raw';
  const own = returnSource(walk, call);
  if (own !== undefined) return own;
  if (call.arguments.some((argument) => holdsPath(walk, argument))) return 'raw';
  return combined(walk, [call.expression, ...call.arguments]);
}

/** Where a value comes from, as far as this file shows it. */
function sourceOf(walk: Walk, node: ts.Node): Source {
  if (walk.seen.has(node) || isFunctionNode(node)) return undefined;
  walk.seen.add(node);
  if (ts.isCallExpression(node)) return callSource(walk, node);
  if (ts.isIdentifier(node)) {
    const symbol = symbolOf(walk.script.checker, node);
    return symbol === undefined ? undefined : nameSource(walk, symbol);
  }
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => void children.push(child));
  return combined(walk, children);
}

/** The object of `Object.keys(x)` or `Object.entries(x)` in this expression, also through a name. */
function listedObject(script: Script, node: ts.Node, seen = new Set<ts.Node>()): ts.Expression | undefined {
  if (seen.has(node)) return undefined;
  seen.add(node);
  for (const part of descendants(node)) {
    if (ts.isCallExpression(part) && /^Object\.(keys|entries)$/.test(part.expression.getText()))
      return part.arguments[0];
    const symbol = ts.isIdentifier(part) ? symbolOf(script.checker, part) : undefined;
    const values = symbol === undefined ? [] : valuesOf(freshWalk(script), symbol);
    const found = values.map((value) => listedObject(script, value, seen)).find((object) => object !== undefined);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** `x.find(([name]) => name === 'key')`: the key is looked up in the keys or entries of an object. */
function searchedObject(script: Script, comparison: ts.BinaryExpression): ts.Expression[] {
  const operator = comparison.operatorToken.kind;
  if (operator !== ts.SyntaxKind.EqualsEqualsEqualsToken && operator !== ts.SyntaxKind.EqualsEqualsToken) return [];
  const callback = ts.findAncestor(comparison, isFunctionNode);
  const call = callback?.parent;
  if (call === undefined || !ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return [];
  const object = listedObject(script, call.expression.expression);
  return object === undefined ? [] : [object];
}

interface Access {
  key: string;
  subjects: ts.Node[];
  /** How the subjects count together; without it the first one with a known source decides. */
  judge?: typeof combined;
}

/** An own function that gets only the key reads it from a value of its own. */
function bodyOfCalled(script: Script, call: ts.CallExpression): Omit<Access, 'key'> {
  const body = calledFunction(script, call)?.body;
  const values = (node: ts.Node): boolean => ts.isIdentifier(node) || ts.isCallExpression(node);
  return { subjects: body === undefined ? [] : descendants(body).filter(values), judge: combined };
}

/** What a call with the key can read from: the receiver and the other arguments, in that order. */
function calledOn(script: Script, call: ts.CallExpression, key: ts.Node): Omit<Access, 'key'> {
  const callee = call.expression;
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'includes') {
    const object = listedObject(script, callee.expression);
    return { subjects: object === undefined ? [] : [object] };
  }
  const receiver = ts.isPropertyAccessExpression(callee) ? [callee.expression] : [];
  const others = call.arguments.filter((argument) => argument !== key && !ts.isStringLiteralLike(argument));
  const subjects = [...receiver, ...others];
  return subjects.length > 0 ? { subjects } : bodyOfCalled(script, call);
}

/** The values that this text of a key is read from. */
function literalAccess(script: Script, literal: ts.StringLiteralLike): Omit<Access, 'key'> {
  const parent = literal.parent;
  if (ts.isElementAccessExpression(parent)) return { subjects: [parent.expression] };
  if (ts.isCallExpression(parent)) return calledOn(script, parent, literal);
  if (!ts.isBinaryExpression(parent)) return { subjects: [] };
  if (parent.operatorToken.kind === ts.SyntaxKind.InKeyword) return { subjects: [parent.right] };
  return { subjects: searchedObject(script, parent) };
}

/** The key this node reads and the values it can read it from, or nothing. */
function accessAt(script: Script, node: ts.Node): Access | undefined {
  if (ts.isPropertyAccessExpression(node)) return { key: node.name.text, subjects: [node.expression] };
  if (ts.isStringLiteralLike(node)) return { key: node.text, ...literalAccess(script, node) };
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) return undefined;
  const key = (node.propertyName ?? node.name).getText();
  return { key, subjects: declaredValues(freshWalk(script), node), judge: strictest };
}

/** Every read of a key of `keys`, with the source of the first value that has a known one. */
function readsIn(file: string, text: string, keys: ReadonlySet<string> = RENAMED): Read[] {
  const script = parsed(file, text);
  return script.nodes.flatMap((node) => {
    const access = accessAt(script, node);
    if (access === undefined || !keys.has(access.key) || access.subjects.length === 0) return [];
    const source = access.judge
      ? access.judge(freshWalk(script), access.subjects)
      : access.subjects.map((subject) => sourceOf(freshWalk(script), subject)).find((found) => found !== undefined);
    const line = script.tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    return [{ file, line, key: access.key, source }];
  });
}

const message = ({ file, line, key }: Omit<Read, 'source'>): string =>
  `${file}:${String(line)} reads "${key}" of gates.json raw: translate it first with dutchGates (another JSON file? name its path inside JSON.parse(…))`;

const rawReads = (text: string, file = 'sample.mjs'): string[] =>
  readsIn(file, text)
    .filter((read) => read.source === 'raw')
    .map(message);

const expected = (line: number, key: string): string => message({ file: 'sample.mjs', line, key });

function namingScripts(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', 'scripts', 'rails'], { cwd: ROOT, encoding: 'utf8' });
  return out
    .split('\0')
    .filter((file) => file.endsWith('.mjs') && readFileSync(path.join(ROOT, file), 'utf8').includes('gates.json'));
}

let repository: Read[] | undefined;
const repositoryReads = (): Read[] =>
  (repository ??= namingScripts().flatMap((file) => readsIn(file, readFileSync(path.join(ROOT, file), 'utf8'))));

// `scripts/kit/pr-merge.mjs` at 5e51b6d2^, before its repair.
const BEFORE_REPAIR = `/** The ids of \`leerpunt.accounts\` in \`.claude/gates.json\` on the tip of main; throws when they cannot be read. */
function answeringAccounts(/** @type {Api} */ api, /** @type {string} */ repo) {
  const mainSha = tekst(pad(api(\`repos/\${repo}/branches/main\`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) throw new Error('tip of main unreadable');
  const accounts = pad(fileAt(api, { repo, sha: mainSha, bestand: '.claude/gates.json' }), 'leerpunt', 'accounts');
  if (!Array.isArray(accounts)) throw new Error('no accounts');
  return new Set(accounts.map((account) => veld(account, 'id')).filter((id) => typeof id === 'number'));
}
`;

// Line 1 gives the value, line 2 reads it.
const RAW = 'const gates = JSON.parse(text);\n';
const FORMS: [form: string, read: string][] = [
  ['an own helper', "function field(o, k) { return o[k]; } field(gates, 'leerpunt');"],
  ['an imported helper', "import { field } from './x.mjs'; field(gates, 'leerpunt');"],
  ['a property', 'gates.leerpunt;'],
  ['an index', "gates['leerpunt'];"],
  ['in', "'leerpunt' in gates;"],
  ['destructuring', 'const { leerpunt } = gates;'],
  ['destructuring with a new name', 'const { leerpunt: lesson } = gates;'],
  ['nested destructuring', 'const { a: { leerpunt } } = gates;'],
  ['destructured parameter', 'function f({ leerpunt }) {} f(gates);'],
  ['Object.entries find', "Object.entries(gates).find(([name]) => name === 'leerpunt');"],
  ['Object.entries find with ==', "Object.entries(gates).find(([name]) => name == 'leerpunt');"],
  ['Object.keys includes', "Object.keys(gates).includes('leerpunt');"],
  ['Object.keys includes through a name', "const names = Object.keys(gates); names.includes('leerpunt');"],
  ['Object.hasOwn', "Object.hasOwn(gates, 'leerpunt');"],
  ['a helper that gets only the key', "const value = (k) => gates[k]; value('leerpunt');"],
  ['a raw object beside a translated argument', "pick(gates, 'leerpunt', dutchGates(other));"],
  ['a raw result of an own helper', 'const f = (o) => o.a; f(dutchGates(x)); f(gates).leerpunt;'],
  ['nested destructured parameter', 'function f({ a: { leerpunt } }) {} f(gates);'],
  ['a method of the raw value', "gates.get('leerpunt');"],
  ['a helper that gets the key and a text', "const value = (k, d) => gates[k]; value('leerpunt', 'none');"],
];

const SOURCES: [source: string, text: string][] = [
  ['JSON.parse', 'const gates = JSON.parse(text);\ngates.leerpunt;'],
  [
    'JSON.parse with the path in it',
    "const gates = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));\ngates.leerpunt;",
  ],
  ['a path as text', "const gates = load('.claude/gates.json');\ngates.leerpunt;"],
  ['a path as constant', "const GATES = '.claude/gates.json'; const gates = load(GATES);\ngates.leerpunt;"],
  ['a path inside path.join', "const gates = load(path.join(root, '.claude', 'gates.json'));\ngates.leerpunt;"],
  ['a path beside a translated argument', "const base = dutchGates(x);\nload(base, '.claude/gates.json').leerpunt;"],
  [
    'a path inside path.join beside a translated argument',
    "const base = dutchGates(x);\nload(base, path.join(root, '.claude', 'gates.json')).leerpunt;",
  ],
  ['a path at the end of a template', 'const gates = load(`${root}/.claude/gates.json`);\ngates.leerpunt;'],
  [
    'a path inside path.resolve beside a translated argument',
    "const base = dutchGates(x);\nload(base, path.resolve('.claude/gates.json')).leerpunt;",
  ],
  [
    'a path given to an own function without a known return',
    "const load = (file) => read(file); const gates = load('.claude/gates.json');\ngates.leerpunt;",
  ],
];

const FOLLOWED: [way: string, text: string][] = [
  ['a constant', 'const gates = JSON.parse(text); const copy = gates;\ncopy.leerpunt;'],
  ['a later assignment', 'let gates; gates = JSON.parse(text);\ngates.leerpunt;'],
  ['a parameter', 'function f(gates) {\ngates.leerpunt; } f(JSON.parse(text));'],
  ['a parameter of an arrow function', 'const f = (gates) =>\ngates.leerpunt; f(JSON.parse(text));'],
  ['a returned value', 'function load() { return JSON.parse(text); }\nload().leerpunt;'],
  ['shorthand in an object', 'const gates = JSON.parse(text); const box = { gates };\nbox.gates.leerpunt;'],
  ['a raw caller after a translated one', 'function f(gates) {\ngates.leerpunt; } f(dutchGates(a)); f(JSON.parse(b));'],
  [
    'a raw caller of a destructured parameter after a translated one',
    'function f(\n{ leerpunt }) {} f(dutchGates(a)); f(JSON.parse(b));',
  ],
  ['combined without an app file', 'const gates = combined(JSON.parse(text), null);\ngates.leerpunt;'],
  [
    'combined with a translated app file',
    'const gates = combined(JSON.parse(text), dutchGates(app));\ngates.leerpunt;',
  ],
  ['a second parameter', 'function f(a, gates) {\ngates.leerpunt; } f(1, JSON.parse(text));'],
  ['a method of the value', 'const gates = JSON.parse(text);\ngates.valueOf().leerpunt;'],
  [
    'a helper called twice in one value',
    'const second = (a, b) => b;\nmerge(second(x, y), second(dutchGates(o), JSON.parse(text))).leerpunt;',
  ],
  ['beside a callback that translates', 'const gates = pick(JSON.parse(text), (x) => dutchGates(x));\ngates.leerpunt;'],
  [
    'a function with a translating callback that returns',
    'function load(t) { t.map(() => { return dutchGates(t); }); return JSON.parse(t); }\nload(text).leerpunt;',
  ],
];

const TRANSLATED: [way: string, value: string][] = [
  ['dutchGates', 'const gates = dutchGates(JSON.parse(text));'],
  ['combined', 'const gates = combined(dutchGates(JSON.parse(text)), JSON.parse(app));'],
  ['loadConfig', "const gates = loadConfig(read('.claude/gates.json'));"],
  ['an own function', 'const load = () => dutchGates(JSON.parse(text)); const gates = load();'],
  [
    'an own function that returns a parameter',
    'const same = (value) => value; const gates = same(dutchGates(JSON.parse(text)));',
  ],
  ['a translator as a member', 'const gates = shared.dutchGates(JSON.parse(text));'],
];

// Line 2 reads what line 1 gives.
const FALLBACKS: [way: string, text: string][] = [
  ['one variable', 'let gates = JSON.parse(text); gates = dutchGates(gates);\ngates.leerpunt;'],
  [
    'one function',
    'function load(t) { try { return dutchGates(JSON.parse(t)); } catch { return JSON.parse(t); } }\nload(text).leerpunt;',
  ],
  ['a parameter', 'function f(gates) { gates = dutchGates(gates);\ngates.leerpunt; } f(JSON.parse(text));'],
  ['one expression', 'const gates = dutchGates(JSON.parse(text)) ?? JSON.parse(text);\ngates.leerpunt;'],
  [
    'one helper that gets only the key',
    "const value = (k) => { const raw = JSON.parse(text); return dutchGates(raw)[k]; };\nvalue('leerpunt');",
  ],
];

const UNREPORTED: [what: string, text: string][] = [
  ['a key that was not renamed', 'const gates = JSON.parse(text); gates.template; field(gates, "jsonGates");'],
  ['a label in a list', "const g = JSON.parse(text); g.labels.includes('leerpunt');"],
  ['a label searched in a list', "const g = JSON.parse(text); g.labels.some((label) => label === 'leerpunt');"],
  ['a comparison that is not equality', "Object.keys(JSON.parse(text)).filter((name) => name !== 'leerpunt');"],
  ['a raw value handed to an imported helper', 'const gates = JSON.parse(text); check(gates, "accounts");'],
  ['a value from outside the file', 'export function f(gates) { return gates.leerpunt; }'],
  ['the app file', "const app = load('.claude/gates.app.json'); app.leerpunt;"],
  ['an own function that calls itself', 'const walk = (node) => walk(node.next); walk(start).leerpunt;'],
  ['another JSON file', "const x = JSON.parse(readFileSync('plugins/sources.json', 'utf8')); x.paths;"],
  ['another JSON file in a template', 'const x = JSON.parse(read(`${root}/sources.json`)); x.paths;'],
  ['another file whose name ends the same', "const x = load('docs/my-gates.json'); x.leerpunt;"],
  ['a function handed over, not called', 'function show(gates) { gates.leerpunt; } use(JSON.parse(text), show);'],
  ['a comparison is not an assignment', 'let gates; gates === JSON.parse(text); gates.leerpunt;'],
];

// Made by hand from the code (a search for dutchGates and the key names), not from the output of the scan. A reader that
// moves to another file or goes away is a reason to change its line here.
const KNOWN_READERS: Record<string, string[]> = {
  'rails/hooks/lib/path-table.mjs': ['paden'],
  'rails/hooks/lib/role-gate.mjs': [
    'testpaden',
    'gegenereerd',
    'migraties',
    'mcpLezen',
    'schrijfrecht',
    'zelfladend',
    'onderhoud',
  ],
  'rails/hooks/lib/role-gate-context.mjs': ['onderhoud'],
  'rails/hooks/lib/runner-authority.mjs': ['onderhoud'],
  'rails/hooks/lib/worktree-changes.mjs': ['werkmapNegeer'],
  'scripts/kit/check-core.mjs': ['onderhoud'],
  'scripts/kit/check-docs.mjs': ['onderhoud', 'paden', 'leerpunt', 'werkmapNegeer', 'testpaden', 'schrijfrecht'],
  // CHANGED (roadmap-removed, ADR 0134): check-roadmap.mjs is removed.
  'scripts/kit/codeowners.mjs': ['goedkeurders'],
  // CHANGED (old-app-route-removed, ADR 0133): run-trial.mjs no longer reads gates.json.
  'scripts/kit/issue-lesson.mjs': ['leerpunt'],
  'scripts/kit/lesson-check.mjs': ['onderhoud', 'leerpunt'],
  'scripts/kit/merge-door.mjs': ['migraties', 'onderhoud'],
  'scripts/kit/own-skills.mjs': ['onderhoud'],
  'scripts/kit/pr-merge.mjs': ['leerpunt'],
  'scripts/kit/review-package.mjs': ['gegenereerd'],
  'scripts/kit/route.mjs': ['migraties', 'schrijfrecht', 'testpaden'],
  'scripts/kit/starter-release.mjs': ['onderhoud'],
  'scripts/kit/template-release.mjs': ['onderhoud'],
};

describe('a renamed key of gates.json is read through the translation (#1379)', () => {
  test('the reader of #1631 before its repair (its text frozen in the test, from 5e51b6d2^) is reported with file, line, key and the name of the helper to use', () => {
    expect(rawReads(BEFORE_REPAIR, 'scripts/kit/pr-merge.mjs')).toEqual([
      'scripts/kit/pr-merge.mjs:5 reads "leerpunt" of gates.json raw: translate it first with dutchGates (another JSON file? name its path inside JSON.parse(…))',
    ]);
  });

  test('each source counts as raw: `JSON.parse`, and any other call that gets the path of gates.json as a text or as a constant', () => {
    const found = SOURCES.map(([source, text]) => [source, rawReads(text)]);
    expect(found).toEqual(SOURCES.map(([source]) => [source, [expected(2, 'leerpunt')]]));
  });

  test('each form of a raw read is reported: call of an own or an imported helper, property, index, `in`, destructuring, `Object.entries(…).find`, `Object.keys(…).includes`, a closure helper that gets only the key (one row per form)', () => {
    const found = FORMS.map(([form, read]) => [form, rawReads(RAW + read)]);
    expect(found).toEqual(FORMS.map(([form]) => [form, [expected(2, 'leerpunt')]]));
  });

  test('the raw value is followed through a constant, a later assignment and a parameter of a function in the same file', () => {
    const found = FOLLOWED.map(([way, text]) => [way, rawReads(text)]);
    expect(found).toEqual(FOLLOWED.map(([way]) => [way, [expected(2, 'leerpunt')]]));
  });

  test('every pair of `KEY_PAREN` is reported under its Dutch and its English name', () => {
    const names = KEY_PAREN.flat();
    expect(names).toContain('leerpunt');
    const found = names.map((name) => rawReads(`${RAW}gates.${name};`));
    expect(found).toEqual(names.map((name) => [expected(2, name)]));
  });

  test('a raw variable read next to a translated one in the same function is reported', () => {
    const text = `function f(a, b) {
  const clean = dutchGates(JSON.parse(a));
  const raw = JSON.parse(b);
  clean.leerpunt;
  raw.paden;
}`;
    expect(rawReads(text)).toEqual([expected(5, 'paden')]);
  });

  test('the same reads through `dutchGates`, `combined`, `loadConfig` or an own function that returns one of them are not reported', () => {
    const rows = TRANSLATED.flatMap(([way, value]) =>
      FORMS.filter(([form]) => !form.startsWith('a raw')).map(([form, read]) => ({
        way,
        form,
        text: `${value}\n${read}`,
      })),
    );
    expect(rows.length).toBeGreaterThan(60);
    const reported = rows.filter((row) => readsIn('sample.mjs', row.text).some((read) => read.source !== 'translated'));
    expect(reported.map(({ way, form }) => `${way}: ${form}`)).toEqual([]);
  });

  test('one variable or function that holds the translated value and falls back to the raw one is not reported', () => {
    const found = FALLBACKS.map(([way, text]) => [way, readsIn('sample.mjs', text)]);
    expect(found).toEqual(
      FALLBACKS.map(([way]) => [way, [{ file: 'sample.mjs', line: 2, key: 'leerpunt', source: 'translated' }]]),
    );
  });

  test('a key that was not renamed, a label named `leerpunt` in a list, and a raw value handed to an imported helper without a renamed key in the call are not reported', () => {
    const found = UNREPORTED.map(([what, text]) => [what, rawReads(text)]);
    expect(found).toEqual(UNREPORTED.map(([what]) => [what, []]));
  });

  test('no tracked script in scripts and rails that names gates.json reads a renamed key raw', () => {
    expect(
      repositoryReads()
        .filter((read) => read.source === 'raw')
        .map(message),
    ).toEqual([]);
  });

  test('the scan finds each reader of a list frozen by hand, by file and key, as a translated read', () => {
    const translated = new Set(
      repositoryReads()
        .filter((read) => read.source === 'translated')
        .map((read) => `${read.file}: ${read.key}`),
    );
    const known = Object.entries(KNOWN_READERS).flatMap(([file, keys]) => keys.map((key) => `${file}: ${key}`));
    expect(known.filter((reader) => !translated.has(reader))).toEqual([]);
  });
});

// english-conversion-contract/AC-1: `gatesFrom` (path-table.mjs) checks the closed list of keys, so a script that reads
// gates.json without it accepts an old or unknown key. The scan above, with `gatesFrom` and `loadConfig` as the only
// translators: `dutchGates` is renamed away in the text and `gatesFrom` is read as `loadConfig` for the scan, so this
// part does not depend on which name `TRANSLATORS` lists for the loader.
const CLOSED_KEYS = new Set([
  '$comment',
  'paths',
  'maintenance',
  'approvers',
  'worktreeIgnore',
  'lesson',
  'testPaths',
  'generated',
  'migrations',
  'mcpReadOnly',
  'writeAccess',
  'selfLoading',
  'merge',
  'jsonGates',
  'template',
  'ownSkills',
  'autoRunner',
  ...RENAMED,
]);
/** The frozen list of readers without the loader (spec, "One loader"); path-table.mjs holds the loader itself. */
const WITHOUT_LOADER = new Set([
  'rails/hooks/lib/path-table.mjs',
  'rails/hooks/lib/runner-authority.mjs',
  'scripts/kit/new-app.mjs',
  'scripts/kit/kit-card.mjs',
  'scripts/kit/check-docs-drift.mjs',
  'scripts/kit/read-gates.mjs',
]);
const LOADER_READERS = [
  'rails/hooks/lib/role-gate.mjs',
  'scripts/kit/codeowners.mjs',
  'scripts/kit/lesson-check.mjs',
  'scripts/kit/merge-door.mjs',
  'scripts/kit/own-skills.mjs',
];
const throughLoader = (file: string, text: string): Read[] =>
  readsIn(file, text.replaceAll('dutchGates', 'oldReader').replaceAll('gatesFrom', 'loadConfig'), CLOSED_KEYS);

describe('english-conversion-contract/AC-1: gates.json is read through gatesFrom', () => {
  const scan = (): Read[] =>
    namingScripts()
      .filter((file) => !WITHOUT_LOADER.has(file))
      .flatMap((file) => throughLoader(file, readFileSync(path.join(ROOT, file), 'utf8')));

  test('english-conversion-contract/AC-1: a read through the old dutchGates or none is reported, one through gatesFrom not', () => {
    const sources = (value: string) =>
      throughLoader('sample.mjs', `const gates = ${value};\ngates.ownSkills;`).map((read) => read.source);
    expect(sources('JSON.parse(text)')).toStrictEqual(['raw']);
    expect(sources('dutchGates(JSON.parse(text))')).not.toContain('translated');
    expect(sources('gatesFrom(JSON.parse(text))')).toStrictEqual(['translated']);
  });

  test('english-conversion-contract/AC-1: no script outside the frozen list reads a key of gates.json without gatesFrom', () => {
    const raw = scan()
      .filter((read) => read.source === 'raw')
      .map(({ file, line, key }) => `${file}:${String(line)} reads "${key}" of gates.json without gatesFrom`);
    expect(raw).toStrictEqual([]);
  });

  test('english-conversion-contract/AC-1: the known readers read through gatesFrom', () => {
    const loaded = new Set(
      scan()
        .filter((read) => read.source === 'translated')
        .map((read) => read.file),
    );
    expect(LOADER_READERS.filter((file) => !loaded.has(file))).toStrictEqual([]);
  });
});
