import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

// Static test of three ACs that were in the baseline until #824 (lesson #828): kooi/AC-6 (existing fragments through
// the cage) and tests-naar-vermogen/AC-3 and AC-4 (the condition `kooi` in the test file itself). Through the AST of
// TypeScript, not with regex over the source (R-CODE-01), like test/rails/contract-template-cursor-keys.test.ts.
const ROOT = path.resolve(import.meta.dirname, '../..');
const THIS_FILE = 'test/rails/cage-condition.test.ts';
const MISSING = "capability('cage').missing";
const MESSAGE = "capability('cage').message";

function source(text: string, name = 'fixture.test.ts'): ts.SourceFile {
  return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
}

function read(file: string): ts.SourceFile {
  return source(readFileSync(path.join(ROOT, file), 'utf8'), file);
}

function testFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', '*.test.ts', '*.test.tsx'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter((file) => file !== '' && file !== THIS_FILE);
}

function nodes(rootNode: ts.Node): ts.Node[] {
  const out: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(rootNode);
  return out;
}

function calls(rootNode: ts.Node): ts.CallExpression[] {
  return nodes(rootNode).filter(ts.isCallExpression);
}

/** The leftmost name in a call chain: `test` for `test.skipIf(a).each(b)(c)`. */
function root(expression: ts.Expression): string | undefined {
  let part = expression;
  while (ts.isPropertyAccessExpression(part) || ts.isCallExpression(part)) part = part.expression;
  return ts.isIdentifier(part) ? part.text : undefined;
}

/** The name of the called function or method: `skip` for `ctx.skip(…)`, `inKooi` for `inKooi(…)`. */
function called(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
}

// Form a and c: `<ontvanger>.skip(capability('cage').missing, capability('cage').message)`; form b:
// `.skipIf(capability('cage').missing)`.
function isCondition(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const args = node.arguments.map((argument) => argument.getText().replace(/\s+/g, ''));
  if (node.expression.name.text === 'skip') {
    return args.length === 2 && args[0] === MISSING && args[1] === MESSAGE;
  }
  return node.expression.name.text === 'skipIf' && args.length === 1 && args[0] === MISSING;
}

function hasCondition(node: ts.Node, before = Number.POSITIVE_INFINITY): boolean {
  return nodes(node).some((part) => isCondition(part) && part.getStart() < before);
}

type SqlFunction = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration;

function isFunction(node: ts.Node): node is SqlFunction {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node);
}

/** The call of which this function is the callback, if that call starts with `name` (`test`, `it`, `describe`). */
function callbackOf(fn: SqlFunction, names: readonly string[]): ts.CallExpression | undefined {
  const parent = fn.parent;
  if (!ts.isCallExpression(parent) || !parent.arguments.some((argument) => argument === fn)) return undefined;
  const name = root(parent.expression);
  return name !== undefined && names.includes(name) ? parent : undefined;
}

/** The name of a helper function: `function draai()` or `const draai = () => …`. */
function helperName(fn: SqlFunction): ts.Identifier | undefined {
  if (ts.isFunctionDeclaration(fn)) return fn.name;
  const parent = fn.parent;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name : undefined;
}

/** A beforeEach with the condition in an enclosing describe block (an outer one too). */
function describeCovered(testCall: ts.CallExpression): boolean {
  for (let node: ts.Node = testCall.parent; !ts.isSourceFile(node); node = node.parent) {
    if (!isFunction(node) || callbackOf(node, ['describe']) === undefined || node.body === undefined) continue;
    const statements = ts.isBlock(node.body) ? node.body.statements : [];
    const covered = statements.some(
      (command) =>
        ts.isExpressionStatement(command) &&
        ts.isCallExpression(command.expression) &&
        root(command.expression.expression) === 'beforeEach' &&
        hasCondition(command.expression),
    );
    if (covered) return true;
  }
  return false;
}

// Per place: the condition is before the place in an enclosing function (the test, or a helper function: form c), in
// the call chain of the test (`test.skipIf(…)`: form b) or in a beforeEach of an enclosing describe. A place in a named
// helper function is covered if every reference to that name elsewhere in the file is covered (also `.map(run)`).
// Limits: names are compared per file, not per scope; depth of helper functions at most three; every enclosing
// describe counts (the spec names the smallest); a skip in a nested closure before the place counts; a beforeEach at
// the top level or `describe.skipIf(…)` does not count (false red, the safe side).
function covered(spot: ts.Node, depth = 0): boolean {
  for (let node: ts.Node = spot.parent; !ts.isSourceFile(node); node = node.parent) {
    if (!isFunction(node)) continue;
    // A describe callback is not a test: what runs there (body, beforeAll) is never skipped, and a skip in a
    // neighbouring test inside it does not cover it.
    if (callbackOf(node, ['describe']) !== undefined) return false;
    if (hasCondition(node, spot.getStart())) return true;
    const testCall = callbackOf(node, ['test', 'it']);
    if (testCall !== undefined) return hasCondition(testCall.expression) || describeCovered(testCall);
    const name = helperName(node);
    if (name !== undefined) return depth < 3 && referencesCovered(name, depth + 1);
  }
  return false;
}

function referencesCovered(name: ts.Identifier, depth: number): boolean {
  const references = nodes(name.getSourceFile()).filter(
    (node) => ts.isIdentifier(node) && node.text === name.text && node !== name,
  );
  return references.length > 0 && references.every((reference) => covered(reference, depth));
}

/** The line numbers of every call of inKooi without a condition. */
function uncovered(file: ts.SourceFile): number[] {
  return calls(file)
    .filter((call) => called(call) === 'inKooi')
    .filter((call) => !covered(call))
    .map((call) => file.getLineAndCharacterOfPosition(call.getStart()).line + 1);
}

const SKIP_NAMES = ['skip', 'skipIf', 'runIf', 'todo'];

function skipCalls(file: ts.SourceFile): ts.CallExpression[] {
  return calls(file).filter((call) => SKIP_NAMES.includes(called(call) ?? ''));
}

describe('tests-naar-vermogen/AC-3: the condition is in the test file itself', () => {
  const skip = `ctx.skip(${MISSING}, ${MESSAGE});`;

  test('tests-naar-vermogen/AC-3: the condition recognizes the three forms and nothing else', () => {
    const good = [
      skip,
      `test.skipIf(${MISSING}).each(['a'])('x', () => {});`,
      `TestRunner.getCurrentTest()?.context.skip(${MISSING}, ${MESSAGE});`,
    ];
    const error = [
      "ctx.skip(!kooiWerkt, 'no cage');",
      "test.skipIf(!bwrap).each(['a'])('x', () => {});",
      'ctx.skip(true);',
    ];
    expect(good.filter((text) => !hasCondition(source(text)))).toEqual([]);
    expect(error.filter((text) => hasCondition(source(text)))).toEqual([]);
  });

  test('tests-naar-vermogen/AC-3: the per-call check finds a cage test without a condition (R-PRIN-04)', () => {
    const formC = `TestRunner.getCurrentTest()?.context.skip(${MISSING}, ${MESSAGE});`;
    const good = [
      `test('a', (ctx) => {\n  ${skip}\n  inKooi('x', o);\n});`,
      `describe('d', () => {\n  beforeEach((ctx) => {\n    ${skip}\n  });\n  test('a', () => {\n    inKooi('x', o);\n  });\n});`,
      `function draai() {\n  return inKooi('x', o);\n}\ntest('a', (ctx) => {\n  ${skip}\n  draai();\n});`,
      `test.skipIf(${MISSING}).each([1])('a', () => {\n  inKooi('x', o);\n});`,
      `function draai() {\n  ${formC}\n  return inKooi('x', o);\n}\ntest('a', () => {\n  draai();\n});`,
      `test('a', (ctx) => {\n  ${skip}\n  const draai = () => inKooi('x', o);\n  draai();\n});`,
      `describe('d', () => {\n  beforeEach((ctx) => {\n    ${skip}\n  });\n  describe('e', () => {\n    test('a', () => {\n      inKooi('x', o);\n    });\n  });\n});`,
      `test('a', (ctx) => {\n  ${skip}\n  kit.inKooi('x', o);\n});`,
    ];
    const error = [
      `test('a', () => {\n  inKooi('x', o);\n});`,
      `test('a', (ctx) => {\n  ${skip}\n});\ntest('b', () => {\n  inKooi('x', o);\n});`,
      `function draai() {\n  return inKooi('x', o);\n}\ntest('a', (ctx) => {\n  ${skip}\n  draai();\n});\ntest('b', () => {\n  draai();\n});`,
      `function draai() {\n  return inKooi('x', o);\n}`,
      `describe('d', () => {\n  beforeEach(() => {\n    reset();\n  });\n  test('a', (ctx) => {\n    ${skip}\n  });\n  test('b', () => {\n    inKooi('x', o);\n  });\n});`,
      `const draai = () => inKooi('x', o);\ntest('a', (ctx) => {\n  ${skip}\n});\ntest('b', () => {\n  [1].map(draai);\n});`,
      `test('a', (ctx) => {\n  inKooi('x', o);\n  ${skip}\n});`,
      `describe('d', () => {\n  test('a', (ctx) => {\n    ${skip}\n  });\n  beforeAll(() => {\n    inKooi('x', o);\n  });\n});`,
      `describe('d', () => {\n  test('a', (ctx) => {\n    ${skip}\n  });\n  const r = inKooi('x', o);\n});`,
      `test('a', () => {\n  kit.inKooi('x', o);\n});`,
    ];
    expect(good.map((text) => uncovered(source(text)))).toEqual(good.map(() => []));
    expect(error.filter((text) => uncovered(source(text)).length === 0)).toEqual([]);
  });

  test('tests-naar-vermogen/AC-3: every call of inKooi in a test file has the condition', () => {
    const files = testFiles().map((file) => read(file));
    const total = files.flatMap((file) => calls(file).filter((call) => called(call) === 'inKooi'));
    expect(total.length, 'calls of inKooi in test files').toBeGreaterThanOrEqual(5);
    const without = files.flatMap((file) => uncovered(file).map((line) => `${file.fileName}:${String(line)}`));
    expect(without).toEqual([]);
  });

  test('tests-naar-vermogen/AC-3: a skip that names the cage takes its values only from capability(cage)', () => {
    const named = testFiles().flatMap((file) =>
      skipCalls(read(file))
        .filter((call) => call.arguments.some((argument) => /kooi|cage/i.test(argument.getText())))
        .map((call) => ({ call, text: `${file}: ${call.getText()}` })),
    );
    expect(named.length, 'skips that name the cage').toBeGreaterThanOrEqual(5);
    expect(named.filter(({ call }) => !isCondition(call)).map(({ text }) => text)).toEqual([]);
  });

  test('tests-naar-vermogen/AC-3: no skip in a shared helper under test/setup/', () => {
    const recognized = [
      'ctx.skip(true);',
      "test.skipIf(a)('x', () => {});",
      'TestRunner.getCurrentTest()?.context.skip(true);',
      "describe.runIf(a)('x', () => {});",
    ];
    expect(recognized.filter((text) => skipCalls(source(text)).length === 0)).toEqual([]);
    const helpers = execFileSync('git', ['ls-files', '-z', '--', 'test/setup'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0')
      .filter((file) => /\.(ts|mjs)$/.test(file) && !/\.test\.ts$/.test(file));
    expect(helpers).toContain('test/setup/capability.ts');
    const found = helpers.flatMap((file) => skipCalls(read(file)).map((call) => `${file}: ${call.getText()}`));
    expect(found).toEqual([]);
  });
});

function tmpdirProperties(node: ts.Node): ts.PropertyAssignment[] {
  return nodes(node).filter(
    (part): part is ts.PropertyAssignment =>
      ts.isPropertyAssignment(part) && part.name.getText() === 'TMPDIR' && part.initializer.getText() === 'tmpdir()',
  );
}

describe('tests-naar-vermogen/AC-4: the condition in the cage files and TMPDIR in the two exceptions', () => {
  // The other five files from the AC are removed (ADR 0091, ADR 0089) and are in the spec as withdrawn.
  const WITH_CONDITION = [
    'test/hooks/role-gate-gh-allowlist.test.ts',
    'test/docs/start-new-app.test.ts',
    'test/rails/ci-scan.test.ts',
    'test/scripts/runner-trusted-base.test.ts',
    'test/scripts/cage.test.ts',
  ];

  test.each(WITH_CONDITION)('tests-naar-vermogen/AC-4: %s sets the condition kooi', (file) => {
    expect(hasCondition(read(file))).toBe(true);
  });

  test('tests-naar-vermogen/AC-4: cloud-setup passes TMPDIR to the child process, without a condition', () => {
    const file = read('test/scripts/cloud-setup.test.ts');
    expect(tmpdirProperties(file).length).toBeGreaterThan(0);
    expect(hasCondition(file)).toBe(false);
  });

  test('tests-naar-vermogen/AC-4: the cage test "without bubblewrap" passes TMPDIR, without a condition', () => {
    const test = calls(read('test/scripts/cage.test.ts')).filter((call) => {
      const name = call.arguments[0];
      return (
        root(call.expression) === 'test' &&
        name !== undefined &&
        ts.isStringLiteral(name) &&
        name.text.startsWith('without bubblewrap')
      );
    });
    expect(test).toHaveLength(1);
    const [cageTest] = test;
    expect(cageTest === undefined ? 0 : tmpdirProperties(cageTest).length).toBeGreaterThan(0);
    expect(cageTest === undefined ? true : hasCondition(cageTest)).toBe(false);
  });
});

const SHELL = /^(\/bin\/|\/usr\/bin\/)?(ba|da|z)?sh$/;
const OPTION_C = /^-[a-z]*c[a-z]*$/;
const SPAWN = ['spawn', 'spawnSync', 'execFile', 'execFileSync'];

/**
 * A shell with an option with `c` as the command (`sh -c`, `bash -eu -c`), like the lint rule of kooi/AC-5, or `shell:`
 * other than `false`.
 */
function shellCalls(file: ts.SourceFile): string[] {
  const viaArgs = calls(file).filter((call) => {
    const [command, args] = call.arguments;
    if (!SPAWN.includes(called(call) ?? '') || command === undefined || !ts.isStringLiteralLike(command)) return false;
    if (!SHELL.test(command.text) || args === undefined || !ts.isArrayLiteralExpression(args)) return false;
    return args.elements.some((element) => ts.isStringLiteralLike(element) && OPTION_C.test(element.text));
  });
  const viaOption = nodes(file).filter(
    (node) =>
      ts.isPropertyAssignment(node) &&
      node.name.getText() === 'shell' &&
      node.initializer.kind !== ts.SyntaxKind.FalseKeyword,
  );
  return [...viaArgs, ...viaOption].map((node) => node.getText());
}

function inKooiArgument(file: ts.SourceFile): ts.Expression[] {
  return calls(file)
    .filter((call) => called(call) === 'inKooi')
    .flatMap((call) => (call.arguments[0] === undefined ? [] : [call.arguments[0]]));
}

describe('kooi/AC-6: existing fragments run via inKooi, without a shell', () => {
  test('kooi/AC-6: the shell check recognizes sh -c and shell: true, not a script as a file (R-PRIN-04)', () => {
    const recognized = [
      "spawnSync('sh', ['-c', x]);",
      'execFileSync("bash", ["-eu", "-c", x]);',
      "spawn('/bin/sh', ['-ec', x]);",
      'f({ shell: true });',
      "f({ shell: '/bin/bash' });",
    ];
    const permitted = [
      "spawnSync('git', ['init']);",
      "spawnSync('bash', ['scripts/runner.sh', 'ui']);",
      'f({ shell: false });',
    ];
    expect(recognized.filter((text) => shellCalls(source(text)).length === 0)).toEqual([]);
    expect(permitted.flatMap((text) => shellCalls(source(text)))).toEqual([]);
  });

  test('kooi/AC-6: the sh -c fragment from compose.yaml in runner-trusted-base runs via inKooi', () => {
    const file = read('test/scripts/runner-trusted-base.test.ts');
    const snippet = nodes(file).find(
      (node): node is ts.VariableDeclaration => ts.isVariableDeclaration(node) && node.name.getText() === 'snippet',
    );
    expect(snippet?.initializer?.getText()).toMatch(/^COMPOSE\.slice\(/);
    expect(inKooiArgument(file).map((argument) => argument.getText())).toContain('snippet');
    expect(shellCalls(file)).toEqual([]);
  });

  test('kooi/AC-6: the bash -eu -c fragment from ci.yml in ci-scan runs via inKooi', () => {
    const file = read('test/rails/ci-scan.test.ts');
    // `bash -eu -c` in ci.yml: the cage runs the fragment with `set -eu` before it, and then the run block itself.
    const withRunBlock = inKooiArgument(file).filter((argument) => {
      if (!ts.isTemplateExpression(argument) || argument.head.text !== 'set -eu\n') return false;
      const [first] = argument.templateSpans;
      return first !== undefined && ts.isCallExpression(first.expression) && called(first.expression) === 'runBlock';
    });
    expect(withRunBlock).toHaveLength(1);
    expect(shellCalls(file)).toEqual([]);
  });

  test('kooi/AC-6: statusregel looks up git on PATH without a shell', () => {
    const file = read('test/hooks/status-line.test.ts');
    const onPath = calls(file).filter((call) => called(call) === 'onPath');
    expect(onPath.map((call) => call.arguments.map((argument) => argument.getText()))).toContainEqual(["'git'"]);
    expect(shellCalls(file)).toEqual([]);
  });
});
