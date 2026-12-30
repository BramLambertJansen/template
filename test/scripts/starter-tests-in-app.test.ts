// Spec starter-release, "Tests in an app": an app has files of its own without a class in the starter manifest, so every
// test that assembles the real repository returns at once there (`inTemplate`). It is not skipped: CI refuses that (ADR 0088).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

const REPO = path.join(import.meta.dirname, '../..');
const ELEVEN = [
  ...[
    'build-design-skill',
    'deliver-starter',
    'shared-skills',
    'sharper-reviewer',
    'skill-credit',
    'skill-trial',
    'tdd-skill',
  ].map((name) => `test/rails/${name}.test.ts`),
  ...['starter-assemble', 'starter-classes', 'starter-started-scripts', 'starter-versions'].map(
    (name) => `test/scripts/${name}.test.ts`,
  ),
];
/** Reads the real manifest and passes in an app as it is. */
const WITHOUT = 'test/scripts/starter-manifest.test.ts';

// The limit of this scan: it sees a root written as `path.join(import.meta.dirname, '../..')`, a direct import of
// starter-assemble.mjs and calls by the names `plan`, `assemble` and `manifestFiles`; it does not see a renamed import,
// another way to the root or the assembler run as a command line.
/** The names that stand for the root of this repository. */
function realRoots(source: ts.SourceFile): Set<string> {
  const text = source.getFullText();
  const found = text.matchAll(/const (\w+) = path\.join\(import\.meta\.dirname, '\.\.\/\.\.'\)/g);
  return new Set([...found].map(([, name = '']) => name));
}

/** Whether the options name a `repo` in place. When this scan cannot see one, the call counts as the real repository. */
function namesRepo(options: ts.Expression): boolean {
  if (!ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some((entry) => entry.name?.getText() === 'repo');
}

/** Whether this call of `plan`, `assemble` or `manifestFiles` works on the real root. */
function onRealRoot(call: ts.CallExpression, roots: Set<string>): boolean {
  const name = call.expression.getText();
  const [first, second] = call.arguments;
  if (name === 'plan' || name === 'manifestFiles') return roots.has(first?.getText() ?? '');
  if (name !== 'assemble') return false;
  if (second === undefined || !namesRepo(second)) return true;
  return [...roots].some((root) => new RegExp(`repo: ${root}\\b`).test(second.getText()));
}

const CONDITION = /^inTemplate\(\w+\)$/;

/** Whether `node` is a body that starts with `if (!inTemplate(…)) return;`, or the true side of `inTemplate(…) ? :`. */
function underCondition(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isConditionalExpression(parent) && parent.whenTrue === node && CONDITION.test(parent.condition.getText()))
    return true;
  return ts.isBlock(node) && /^if \(!inTemplate\(\w+\)\) return;$/.test(node.statements[0]?.getText() ?? '');
}

/** The name of a function declaration or of `const name = () => …`. */
function nameOf(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  if (ts.isArrowFunction(node) && ts.isVariableDeclaration(node.parent)) return node.parent.name.getText();
  return undefined;
}

function nodes(source: ts.Node): ts.Node[] {
  const all: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    all.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return all;
}

/** A node does not run in an app when it is under the condition, or in a helper of which every use is. */
function guarded(node: ts.Node, source: ts.SourceFile, seen = new Set<string>()): boolean {
  for (let current = node; !ts.isSourceFile(current); current = current.parent) {
    if (underCondition(current)) return true;
    const name = nameOf(current);
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const uses = nodes(source).filter(
      (use) => ts.isIdentifier(use) && use.text === name && use.parent !== current && use.parent !== current.parent,
    );
    return uses.length > 0 && uses.every((use) => guarded(use, source, seen));
  }
  return false;
}

/** The calls on the real root in a test file; `open` are those that also run in an app. */
function calls(text: string): { all: string[]; open: string[] } {
  const source = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
  const roots = realRoots(source);
  const found = nodes(source)
    .filter((node): node is ts.CallExpression => ts.isCallExpression(node))
    .filter((call) => onRealRoot(call, roots));
  const open = found.filter((call) => call.expression.getText() !== 'manifestFiles' && !guarded(call, source));
  return { all: found.map((call) => call.getText()), open: open.map((call) => call.getText()) };
}

const read = (file: string): string => readFileSync(path.join(REPO, file), 'utf8');

/** The test files that import the assembler and call it on the real root. */
function assembling(): string[] {
  return readdirSync(path.join(REPO, 'test'), { recursive: true, encoding: 'utf8' })
    .map((name) => `test/${name.split(path.sep).join('/')}`)
    .filter((file) => file.endsWith('.ts') && !file.includes('/fixtures/'))
    .filter((file) => /from '[./]*scripts\/kit\/starter-assemble\.mjs'/.test(read(file)))
    .filter((file) => calls(read(file)).all.length > 0)
    .sort();
}

const HEAD = "const ROOT = path.join(import.meta.dirname, '../..');\n";

test('starter-release/AC-25: the condition is false in an app and true in the kit', () => {
  const app = mkdtempSync(path.join(tmpdir(), 'starter-tests-in-app-'));
  mkdirSync(path.join(app, '.claude'));
  writeFileSync(path.join(app, '.claude/gates.json'), '{ "paden": {} }\n');
  expect(inTemplate(app)).toBe(false);
  // A copy with the key, not this repository: an app keeps this file too.
  writeFileSync(path.join(app, '.claude/gates.json'), '{ "paden": {}, "maintenance": { "repository": "a/b" } }\n');
  expect(inTemplate(app)).toBe(true);
  rmSync(app, { recursive: true, force: true });
});

test('app-knows-its-kit/AC-19: options without a repo stand for the real repository, a fixture does not', () => {
  for (const real of [
    'assemble(root)',
    'assemble(root, { trial: true })',
    'assemble(root, { trial: true, repo: ROOT })',
    'assemble(root, options)',
    'assemble(root, { ...options, trial: true })',
  ])
    expect(calls(`${HEAD}${real};`).open, real).toStrictEqual([real]);
  for (const fixture of ['assemble(out, { repo, trial: true })', 'assemble(out, { repo: fakeRepo(), trial: true })'])
    expect(calls(`${HEAD}${fixture};`).all, fixture).toStrictEqual([]);
  expect(assembling()).toContain('test/scripts/starter-generator.test.ts');
});

test('starter-release/AC-25: no test assembles the real repository in an app', () => {
  const open = [
    'plan(ROOT);',
    "describe('a', () => { const x = plan(ROOT); });",
    "test('a', () => { if (!inTemplate(ROOT)) return; }); test('b', () => assemble(out, { repo: ROOT }));",
    "const helper = () => plan(ROOT); test('a', () => { if (!inTemplate(ROOT)) return; helper(); }); test('b', () => helper());",
    "test('a', () => { plan(ROOT); if (!inTemplate(ROOT)) return; });",
    // A skipped test is red in the CI of an app (ADR 0088).
    "test.skipIf(!inTemplate(ROOT))('a', () => { plan(ROOT); });",
  ];
  for (const sample of open) expect(calls(`${HEAD}${sample}`).open, sample).toHaveLength(1);
  const closed = [
    'beforeAll(() => { if (!inTemplate(ROOT)) return; assemble(out, { repo: ROOT }); });',
    "const helper = () => plan(ROOT); test('a', () => { if (!inTemplate(ROOT)) return; helper(); });",
    'const x = inTemplate(ROOT) ? plan(ROOT) : undefined;',
  ];
  for (const sample of closed) expect(calls(`${HEAD}${sample}`).open, sample).toStrictEqual([]);

  const found = assembling().filter((file) => file !== WITHOUT);
  expect(found.flatMap((file) => calls(read(file)).open.map((call) => `${file}: ${call}`))).toStrictEqual([]);
});

test('starter-release/AC-26: the scan finds each of the eleven measured files and each uses the condition', () => {
  expect(ELEVEN).toHaveLength(11);
  const found = assembling();
  expect(ELEVEN.filter((file) => !found.includes(file))).toStrictEqual([]);
  expect(found).toContain(WITHOUT);
  expect(ELEVEN.filter((file) => !/\binTemplate\(\w+\)/.test(read(file)))).toStrictEqual([]);
});
