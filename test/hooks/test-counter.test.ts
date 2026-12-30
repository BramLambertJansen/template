// Lesson #424: count test cases and skips via a lexer without a dependency, not via regexes over the source (R-CODE-01).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { testChangeRisk } from '../../rails/hooks/lib/functional-ui.mjs';
import { telTests } from '../../rails/hooks/lib/test-counter.mjs';

const FILE = 'src/core/web/ui/knop.test.ts';
const lines = (...textLines: string[]) => `${textLines.join('\n')}\n`;

const LOOSE_A = "test('a', () => { expect(1).toBe(1); });";
const LOOSE_B = "test('b', () => { expect(2).toBe(2); });";

describe('testteller: test.each tables', () => {
  test('testteller: an added table row with a comment with ) is not a removal (#423)', () => {
    const before = lines(
      'test.each([',
      "  ['maintenance', true],",
      "])('role %s', (role, expected) => { expect(role.length > 0).toBe(expected); });",
    );
    const after = lines(
      'test.each([',
      "  ['maintenance', true],",
      '  // released for (ADR 0064 point 2).',
      "  ['workflow', true],",
      "])('role %s', (role, expected) => { expect(role.length > 0).toBe(expected); });",
    );
    expect(testChangeRisk(before, after, FILE)).toBeNull();
  });

  test('testteller: an added table row with ) in a string is not a removal', () => {
    const before = lines("test.each([['a', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });");
    const after = lines("test.each([['a', 1], ['b)', 2]])('value %s', (s, n) => { expect(s).toBeTruthy(); });");
    expect(testChangeRisk(before, after, FILE)).toBeNull();
  });

  test('testteller: ) in a table string hides no removed standalone case', () => {
    const table = "test.each([['a)', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });";
    expect(testChangeRisk(lines(table, LOOSE_A, LOOSE_B), lines(table, LOOSE_A), FILE)).toBe('removed');
  });

  test('testteller: taking ) out of the table does not offset a removed standalone case (false negative)', () => {
    const before = lines("test.each([['a)', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });", LOOSE_A);
    const after = lines("test.each([['a', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });");
    expect(testChangeRisk(before, after, FILE)).toBe('removed');
  });

  test('testteller: a tagged template test.each counts as a case', () => {
    const table = lines(
      'test.each`',
      '  a    | b',
      '  ${1} | ${2}',
      "`('sum $a + $b', ({ a, b }) => { expect(a + b).toBe(3); });",
    );
    expect(testChangeRisk(table + LOOSE_B, lines(LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: test.for and test.each with a table each count as one case', () => {
    const forCase = "test.for([[1, 2]])('sum %i', ([a, b]) => { expect(a + b).toBe(3); });";
    expect(testChangeRisk(lines(forCase, LOOSE_B), lines(LOOSE_B), FILE)).toBe('removed');
    const extraRow = lines("test.for([[1, 2], [2, 1]])('sum %i', ([a, b]) => { expect(a + b).toBe(3); });", LOOSE_B);
    expect(testChangeRisk(lines(forCase, LOOSE_B), extraRow, FILE)).toBeNull();
  });
});

describe('testteller: comments and strings do not count', () => {
  test('testteller: a case replaced by a comment is a removal', () => {
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines("// test('a', …) moved", LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a block comment is a removal', () => {
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines(`/* ${LOOSE_A} */`, LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a string is a removal', () => {
    const after = lines(`const note = "test('a', () => {})";`, 'void note;', LOOSE_B);
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), after, FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a template literal is a removal', () => {
    const after = lines("const note = `it('a', () => {}) ${1}`;", 'void note;', LOOSE_B);
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), after, FILE)).toBe('removed');
  });

  test('testteller: an added .skip( in a comment is not a skip', () => {
    expect(testChangeRisk(lines(LOOSE_A), lines('// never use test.skip( or xit( here', LOOSE_A), FILE)).toBeNull();
  });

  test('testteller: an added .skip( and skip( in a string is not a skip', () => {
    const after = lines("const hint = 'never write .skip( or skip(';", 'void hint;', LOOSE_A);
    expect(testChangeRisk(lines(LOOSE_A), after, FILE)).toBeNull();
  });

  test.each(['x.test.tsx', 'x.test.mts', 'x.test.cts', 'x.test.js', 'x.test.jsx', 'x.test.mjs', 'x.test.cjs'])(
    'testteller: a comment does not count as a case in %s',
    (file) => {
      expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines(`// ${LOOSE_A}`, LOOSE_B), `test/${file}`)).toBe('removed');
    },
  );
});

describe('testteller: skips', () => {
  test('testteller: test( to test.skip( is a skip', () => {
    expect(testChangeRisk(lines(LOOSE_A), lines(LOOSE_A.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });

  test('testteller: an added test.skip.each is a skip', () => {
    const after = lines(LOOSE_A, "test.skip.each([[1]])('later %i', (n) => { expect(n).toBe(1); });");
    expect(testChangeRisk(lines(LOOSE_A), after, FILE)).toBe('skip');
  });

  test('testteller: an added describe.skip is a skip', () => {
    const after = lines("describe.skip('group', () => {", `  ${LOOSE_A}`, '});');
    expect(testChangeRisk(lines("describe('group', () => {", `  ${LOOSE_A}`, '});'), after, FILE)).toBe('skip');
  });

  test('testteller: an added ctx.skip() is a skip', () => {
    const after = lines("test('a', (ctx) => { ctx.skip(); expect(1).toBe(1); });");
    expect(testChangeRisk(lines("test('a', (ctx) => { expect(1).toBe(1); });"), after, FILE)).toBe('skip');
  });

  test('testteller: an added xit is a skip', () => {
    expect(testChangeRisk(lines(LOOSE_A), lines(LOOSE_A, "xit('c', () => {});"), FILE)).toBe('skip');
  });

  test('testteller: skip goes before removal', () => {
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines(LOOSE_A.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });
});

describe('testteller: modifiers', () => {
  test.each(['test.concurrent', 'test.sequential', 'it.concurrent'])('testteller: %s counts as a case', (call) => {
    const testCase = `${call}('a', () => { expect(1).toBe(1); });`;
    expect(testChangeRisk(lines(testCase, LOOSE_B), lines(LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: test.concurrent.each(table)(…) counts as a case', () => {
    const testCase = "test.concurrent.each([[1]])('value %i', (n) => { expect(n).toBe(1); });";
    expect(testChangeRisk(lines(testCase, LOOSE_B), lines(LOOSE_B), FILE)).toBe('removed');
  });

  test.each(['test.skipIf(true)', 'test.runIf(false)', 'test.fails', 'test.only', 'it.only'])(
    'testteller: test( to %s( is a skip',
    (call) => {
      const after = lines(`${call}('a', () => { expect(1).toBe(1); });`, LOOSE_B);
      expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), after, FILE)).toBe('skip');
    },
  );

  test.each(['describe.skipIf(true)', 'describe.runIf(false)', 'describe.only'])(
    'testteller: describe( to %s( is a skip',
    (call) => {
      const before = lines("describe('group', () => {", `  ${LOOSE_A}`, '});');
      const after = lines(`${call}('group', () => {`, `  ${LOOSE_A}`, '});');
      expect(testChangeRisk(before, after, FILE)).toBe('skip');
    },
  );

  test('testteller: test.todo does not count as a case', () => {
    expect(testChangeRisk(lines(LOOSE_A, "test.todo('later');"), lines(LOOSE_A, LOOSE_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines(LOOSE_A, "test.todo('later');"), FILE)).toBe('skip');
  });
});

describe('testteller: no double counting of factory calls', () => {
  test('testteller: test.each(table) without a second call registers nothing', () => {
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines('test.each([[1]]);', 'test.each([[2]]);'), FILE)).toBe(
      'removed',
    );
  });

  test('testteller: test.each(table)(name, fn) to test(name, fn) is not a removal', () => {
    const before = lines("test.each([[1]])('a', (n) => { expect(n).toBe(1); });");
    const after = lines("test('a', () => { expect(1).toBe(1); });");
    expect(testChangeRisk(before, after, FILE)).toBeNull();
  });

  test('testteller: two cases merged into one test.each is one call site', () => {
    const after = lines("test.each([[1], [2]])('x %i', (n) => { expect(n).toBeGreaterThan(0); });");
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), after, FILE)).toBe('removed');
  });
});

describe('testteller: lexer edge cases', () => {
  const LOOSE_C = "test('c', () => { expect(3).toBe(3); });";

  test('testteller: an added regex literal with ) and an apostrophe is not a risk and does not derail the counter', () => {
    const regex = "expect('x').toMatch(/a)'b/);";
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_C), lines(LOOSE_A, regex, LOOSE_C), FILE)).toBeNull();
    expect(testChangeRisk(lines(LOOSE_A, regex, LOOSE_C), lines(LOOSE_A, regex), FILE)).toBe('removed');
  });

  test('testteller: a division next to a regex hides no case', () => {
    const line = (middle: string) => `const q = a / b; ${middle} const r = /[)']/.test(s) ? c / d : 0;`;
    expect(testChangeRisk(lines(LOOSE_A, line(LOOSE_C)), lines(LOOSE_A, line('')), FILE)).toBe('removed');
  });

  test('testteller: a nested template literal hides no following case', () => {
    const template = "const t = `a ${ fn(`x ${'y)'}`) } b`;";
    expect(testChangeRisk(lines(LOOSE_B), lines(template, LOOSE_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(template, LOOSE_A, LOOSE_B), lines(template, LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: escapes in strings do not derail the counter', () => {
    const escapes = 'const s = \'it\\\'s (x\'; const d = "never say \\"test(\\" here";';
    expect(testChangeRisk(lines(LOOSE_A), lines(escapes, LOOSE_A), FILE)).toBeNull();
    expect(testChangeRisk(lines(escapes, LOOSE_A, LOOSE_B), lines(escapes, LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: JSX text with an apostrophe and a parenthesis in .tsx does not count and does not derail', () => {
    const file = 'src/core/web/ui/kaart.test.tsx';
    const jsx = "const v = <div><p>auto's (2)</p><p>test(a)</p></div>;";
    expect(testChangeRisk(lines(LOOSE_A), lines(jsx, LOOSE_A), file)).toBeNull();
    expect(testChangeRisk(lines(jsx, LOOSE_A, LOOSE_B), lines(jsx, LOOSE_B), file)).toBe('removed');
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), lines("const w = <p>test('a', () => {})</p>;", LOOSE_B), file)).toBe(
      'removed',
    );
  });

  test('testteller: generic types in .ts do not interfere', () => {
    const generic = 'const m = new Map<string, Array<number>>(); foo<T>(x); const n = m.size >> 1;';
    expect(testChangeRisk(lines(LOOSE_B), lines(generic, LOOSE_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(generic, LOOSE_A, LOOSE_B), lines(generic, LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: the comparison x < y in .tsx does not interfere', () => {
    const file = 'src/core/web/ui/teller.test.tsx';
    const comparison = 'const k = x < y ? 1 : 2;';
    expect(testChangeRisk(lines(LOOSE_B), lines(comparison, LOOSE_B), file)).toBeNull();
    expect(testChangeRisk(lines(comparison, LOOSE_A, LOOSE_B), lines(comparison, LOOSE_B), file)).toBe('removed');
  });
});

describe('testteller: parser and other files', () => {
  test('testteller: .tsx with JSX parses and counts correctly', () => {
    const file = 'src/core/web/ui/knop.test.tsx';
    const render = 'const form = <Button label="test(a) and .skip(" onClick={() => undefined}>Save</Button>;';
    const before = lines(render, "test('a', () => { expect(form).toBeTruthy(); });", LOOSE_B);
    expect(testChangeRisk(before, lines(render, LOOSE_B), file)).toBe('removed');
    expect(testChangeRisk(lines(LOOSE_B), lines(render, LOOSE_B), file)).toBeNull();
  });

  test('testteller: a pgTAP file keeps the current behavior (an added skip is a skip)', () => {
    const before = lines('select plan(1);', "select ok(true, 'read access');", 'select * from finish();');
    const after = lines(
      'select plan(2);',
      "select ok(true, 'read access');",
      'select skip(1);',
      'select * from finish();',
    );
    expect(testChangeRisk(before, after, 'db/tests/x.sql')).toBe('skip');
  });

  test('testteller: an equal number of cases with changed content is not a risk', () => {
    const after = lines(
      "test('a renamed', () => { expect(3).toBe(3); });",
      "it('b', () => { expect([2]).toEqual([2]); });",
    );
    expect(testChangeRisk(lines(LOOSE_A, LOOSE_B), after, FILE)).toBeNull();
  });
});

describe('testteller: re-review gaps', () => {
  const WITH_CTX = "test('a', (ctx) => { expect(1).toBe(1); });";

  test.each(['ctx?.skip();', 'ctx.skip?.();'])('testteller: an added optional chaining %s is a skip', (call) => {
    const after = lines(`test('a', (ctx) => { ${call} expect(1).toBe(1); });`);
    expect(testChangeRisk(lines(WITH_CTX), after, FILE)).toBe('skip');
  });

  test('testteller: a skip inside a template expression is a skip', () => {
    const after = lines("test('a', (ctx) => { const s = `${ctx.skip()}`; void s; });");
    expect(testChangeRisk(lines("test('a', (ctx) => { const s = `${1}`; void s; });"), after, FILE)).toBe('skip');
  });

  test('testteller: a skip inside a JSX expression in .tsx is a skip', () => {
    const file = 'src/core/web/ui/kaart.test.tsx';
    const before = lines("test('a', (ctx) => { render(<div>{1}</div>); });");
    const after = lines("test('a', (ctx) => { render(<div>{ctx.skip()}</div>); });");
    expect(testChangeRisk(before, after, file)).toBe('skip');
  });

  test('testteller: a case inside a JSX expression in .tsx counts', () => {
    const file = 'src/core/web/ui/kaart.test.tsx';
    const before = lines("const x = <div>{test('a', () => {})}</div>;", LOOSE_B);
    expect(testChangeRisk(before, lines(LOOSE_B), file)).toBe('removed');
  });

  test('testteller: a regex after the ) of an if does not make a following skip vanish', () => {
    const after = lines(LOOSE_A, 'if (ok) /`/.test(s);', "test.skip('x', () => {});");
    expect(testChangeRisk(lines(LOOSE_A), after, FILE)).toBe('skip');
  });

  test('testteller: a regex after a block does not make a following skip vanish', () => {
    const after = lines(LOOSE_A, 'if (ok) {', '  void 0;', '}', '/`/.test(s);', "test.skip('x', () => {});");
    expect(testChangeRisk(lines(LOOSE_A), after, FILE)).toBe('skip');
  });

  test('testteller: a division after a ) stays a division', () => {
    const division = 'const r = (a + b) / 2; const t = c / 2;';
    expect(testChangeRisk(lines(division, LOOSE_A, LOOSE_B), lines(division, LOOSE_B), FILE)).toBe('removed');
    const onOneLine = (middle: string) => `const r = (a + b) / 2; ${middle} const t = c / 2;`;
    expect(testChangeRisk(lines(onOneLine(LOOSE_A), LOOSE_B), lines(onOneLine(''), LOOSE_B), FILE)).toBe('removed');
  });

  test('testteller: a type argument with a function type in test.each counts as a case', () => {
    const testCase = "test.each<() => void>([[() => undefined]])('x', (f) => { f(); });";
    expect(testChangeRisk(lines(testCase, LOOSE_B), lines(LOOSE_B), FILE)).toBe('removed');
  });
});

describe('testteller: review of #433', () => {
  test('testteller: generic arrow functions with a long type parameter in .tsx do not interfere', () => {
    const file = 'src/core/web/ui/generiek.test.tsx';
    const generic = [
      'const identity = <Value,>(value: Value) => value;',
      'const id2 = <Value extends unknown>(v: Value) => v;',
    ];
    expect(testChangeRisk(lines(...generic, LOOSE_A, LOOSE_B), lines(...generic, LOOSE_A), file)).toBe('removed');
    const withSkip = lines(...generic, LOOSE_A, LOOSE_B, "test.skip('c', () => {});");
    expect(testChangeRisk(lines(...generic, LOOSE_A, LOOSE_B), withSkip, file)).toBe('skip');
  });

  test('testteller: a skip on an awaited expression receiver is a skip', () => {
    const before = lines("test('a', async (ctx) => { await Promise.resolve(ctx); });");
    const after = lines("test('a', async (ctx) => { (await Promise.resolve(ctx)).skip(); });");
    expect(testChangeRisk(before, after, FILE)).toBe('skip');
  });

  test.each(['getCtx().skip();', 'arr[0].skip();'])('testteller: an added %s is a skip', (call) => {
    const before = lines("test('a', () => { expect(1).toBe(1); });");
    const after = lines(`test('a', () => { ${call} expect(1).toBe(1); });`);
    expect(testChangeRisk(before, after, FILE)).toBe('skip');
  });

  test('testteller: ctx.skip() before and after does not count twice', () => {
    const before = lines("test('a', (ctx) => { ctx.skip(); expect(1).toBe(1); });");
    const after = lines("test('a', (ctx) => { ctx.skip(); expect(2).toBe(2); });");
    expect(testChangeRisk(before, after, FILE)).toBeNull();
  });

  test('testteller: a suite modifier with .skip in one chain counts one skip', () => {
    const before = lines("test.fails.skip('a', () => {});", "test('b', (ctx) => { expect(1).toBe(1); });");
    const after = lines("test.skip('a', () => {});", "test('b', (ctx) => { ctx.skip(); expect(1).toBe(1); });");
    expect(testChangeRisk(before, after, FILE)).toBe('skip');
  });

  test('testteller: an added test.skipIf(true).skip is a skip, unchanged it is not', () => {
    const chain = "test.skipIf(true).skip('a', () => { expect(1).toBe(1); });";
    expect(testChangeRisk(lines(LOOSE_B), lines(chain, LOOSE_B), FILE)).toBe('skip');
    expect(testChangeRisk(lines(chain, LOOSE_B), lines(chain, LOOSE_B), FILE)).toBeNull();
  });

  test('testteller: test.skip.todo counts as one skip within the chain', () => {
    const before = lines("test.skip('a', () => {});", LOOSE_B);
    expect(testChangeRisk(before, lines("test.skip.todo('a');", LOOSE_B, "xit('c', () => {});"), FILE)).toBe('skip');
    expect(testChangeRisk(before, lines("test.skip.todo('a');", LOOSE_B), FILE)).toBeNull();
  });

  test.each(['<>, test(a)</>', '<>extends test(x)</>'])(
    'testteller: fragment text %s in .tsx does not count as a case',
    (fragment) => {
      const file = 'src/core/web/ui/fragment.test.tsx';
      const looseC = "test('c', () => { expect(3).toBe(3); });";
      const view = `const view = ${fragment};`;
      const before = lines(LOOSE_A, LOOSE_B, looseC);
      expect(testChangeRisk(before, lines(view, looseC), file)).toBe('removed');
      expect(testChangeRisk(before, lines(view, LOOSE_B, looseC), file)).toBe('removed');
    },
  );
});

// Spec voorwaardelijke-tests (lesson #410): registering an existing test conditionally counts as a skip.
describe('testteller: conditionally registered tests', () => {
  const suite = (...textLines: string[]) => lines("describe('s', () => {", ...textLines.map((r) => `  ${r}`), '});');
  const BASE = suite(LOOSE_A, LOOSE_B);

  test.each([
    { name: '#410: if around the suite', after: lines('if (process.env.X) {', BASE, '}') },
    { name: 'if without braces', after: suite(`if (x) ${LOOSE_A}`, LOOSE_B) },
    { name: 'else without braces', after: suite('if (a) run();', `else ${LOOSE_A}`, LOOSE_B) },
    { name: 'else block', after: suite('if (a) { run(); } else {', LOOSE_A, '}', LOOSE_B) },
    { name: 'switch', after: suite('switch (mode) {', `case 'a': ${LOOSE_A}`, '}', LOOSE_B) },
    { name: 'catch block', after: suite('try { run(); } catch (e) {', LOOSE_A, '}', LOOSE_B) },
    { name: 'early return', after: suite('if (!ok) return;', LOOSE_A, LOOSE_B) },
    { name: 'return in an if block', after: suite('if (!ok) { return; }', LOOSE_A, LOOSE_B) },
    { name: 'throw in the suite', after: suite('if (!ok) throw new Error("x");', LOOSE_A, LOOSE_B) },
    {
      name: 'return in the enclosing function',
      after: suite('if (!ok) return;', "describe('t', () => {", LOOSE_A, LOOSE_B, '});'),
    },
    { name: '&&', after: suite(`ok && ${LOOSE_A}`, LOOSE_B) },
    { name: '||', after: suite(`off || ${LOOSE_A}`, LOOSE_B) },
    { name: '??', after: suite(`x ?? ${LOOSE_A}`, LOOSE_B) },
    { name: 'ternary', after: suite(`ok ? ${LOOSE_A.slice(0, -1)} : null;`, LOOSE_B) },
    { name: 'short circuit around a describe', after: lines(`ok && ${BASE.trimEnd().slice(0, -1)};`) },
    {
      name: 'test as a value in a ternary',
      after: lines(
        'const t = ok ? test : test.skip;',
        "describe('s', () => {",
        "  t('x', () => {});",
        `  ${LOOSE_A}`,
        `  ${LOOSE_B}`,
        '});',
      ),
    },
    { name: 'test as a value in a list', after: lines('[test, it].forEach((f) => f);', BASE) },
    { name: 'short circuit with parentheses', after: suite(`ok && (${LOOSE_A.slice(0, -1)});`, LOOSE_B) },
    { name: 'if without braces with parentheses', after: suite(`if (ok) (${LOOSE_A.slice(0, -1)});`, LOOSE_B) },
    {
      name: 'if around a typed describe.each',
      after: lines("if (ok) describe.each<Theme>(rows)('s', () => {", `  ${LOOSE_A}`, `  ${LOOSE_B}`, '});'),
    },
  ])('voorwaardelijke-tests/AC-1: $name → skip', ({ after }) => {
    expect(testChangeRisk(BASE, after, FILE)).toBe('skip');
  });

  test.each([
    { name: 'loop (OV-2)', after: suite('for (const w of [1, 2]) test(`a${w}`, () => {});', LOOSE_A, LOOSE_B) },
    { name: 'while loop', after: suite('while (more()) next();', LOOSE_A, LOOSE_B) },
    { name: 'if only in a test body', after: suite("test('a', () => { if (x) expect(1).toBe(1); });", LOOSE_B) },
    { name: 'return in a helper', after: lines('const make = () => { return 1; };', BASE) },
    { name: 'function with a return type', after: lines('function f(): number { return 1; }', BASE) },
    {
      name: 'return and throw in a test body',
      after: suite("test('a', () => { if (x) return; throw new Error('y'); });", LOOSE_B),
    },
    { name: 'try/finally', after: suite('try { run(); } finally { done(); }', LOOSE_A, LOOSE_B) },
    { name: 'do block', after: suite('do { step(); } while (more());', LOOSE_A, LOOSE_B) },
    { name: 'for-of with the name test', after: lines('for (const test of rows) use(test.id);', BASE) },
    { name: 'arrow parameter it', after: lines('const ids = xs.map((it) => it.id);', BASE) },
    { name: 'arrow parameter without parentheses', after: lines('const ids = xs.map(it => it.id);', BASE) },
    { name: 'export of an extend', after: lines('export const test = base.extend({});', BASE) },
    { name: 'import list', after: lines("import { describe, expect, test } from 'vitest';", BASE) },
    { name: 'object keys', after: lines('const o = { test: 1, it: 2 };', BASE) },
    { name: 'test in an object value', after: lines(`const registered = { a: ${LOOSE_A.slice(0, -1)} };`, LOOSE_B) },
    { name: 'arrow parameter with a return type', after: lines('const ids = xs.map((it): string => it.id);', BASE) },
    { name: 'ternary inside an object', after: lines('const o = { a: ok ? 1 : 2 };', BASE) },
    { name: 'parameter annotation', after: lines('function f(a: number, test: string) { return a; }', BASE) },
    { name: 'typeof', after: lines('type T = typeof test;', BASE) },
    { name: 'default value', after: lines('function f(test = 1) { return 1; }', BASE) },
    { name: 'let', after: lines('let test;', BASE) },
    { name: 'var', after: lines('var it;', BASE) },
    { name: 'function', after: lines('function suite() { return 1; }', BASE) },
    { name: 'export list', after: lines('export { test };', BASE) },
    { name: 'default import', after: lines("import test from 'x';", BASE) },
    { name: 'as', after: lines("import * as it from 'x';", BASE) },
    { name: 'of', after: lines('for (const x of test) use(x);', BASE) },
    { name: 'in', after: lines('for (const k in describe) use(k);', BASE) },
    { name: 'parameter annotation after (', after: lines('function f(test: string) { return 1; }', BASE) },
  ])('voorwaardelijke-tests/AC-1/AC-2: $name → null', ({ after }) => {
    expect(testChangeRisk(BASE, after, FILE)).toBeNull();
  });

  test('== does count as a value (voorwaardelijke-tests/AC-2)', () => {
    expect(testChangeRisk(BASE, lines('const same = test == f;', BASE), FILE)).toBe('skip');
  });

  test('if without braces with await (AC-1a)', () => {
    expect(testChangeRisk(BASE, suite(`if (x) await ${LOOSE_A}`, LOOSE_B), FILE)).toBe('skip');
  });

  test('only an increase counts: an existing conditional case stays (OV-1)', () => {
    const before = suite(`if (isCi) ${LOOSE_A}`, LOOSE_B);
    expect(testChangeRisk(before, suite(`if (isCi) ${LOOSE_A}`, LOOSE_B, "test('c', () => {});"), FILE)).toBeNull();
    expect(testChangeRisk(before, suite(LOOSE_A, LOOSE_B), FILE)).toBeNull();
    expect(testChangeRisk(before, suite(`if (isCi) ${LOOSE_A}`, `if (isCi) ${LOOSE_B}`), FILE)).toBe('skip');
  });

  test('a new test file does not fall under it (voorwaardelijke-tests/AC-3)', () => {
    expect(testChangeRisk('', lines('if (process.env.X) {', BASE, '}'), FILE)).toBeNull();
  });

  test('skips go first: a skip and a conditional case give skip', () => {
    expect(testChangeRisk(BASE, suite(`if (x) ${LOOSE_A}`, LOOSE_B.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });

  test('voorwaardelijke-tests/AC-4: voorwaardelijk counts every case in the range', () => {
    expect(telTests(lines('if (x) {', BASE, '}'), FILE)).toStrictEqual({ cases: 2, skips: 0, conditional: 2 });
    expect(telTests(suite(`ok && ${LOOSE_A}`, LOOSE_B), FILE)).toStrictEqual({ cases: 2, skips: 0, conditional: 1 });
    expect(telTests(BASE, FILE)).toStrictEqual({ cases: 2, skips: 0, conditional: 0 });
  });

  test('in .tsx with JSX and in a template literal', () => {
    const file = 'src/core/web/ui/knop.test.tsx';
    const tsx = suite('const view = <div>{ok && <span />}</div>;', `if (x) ${LOOSE_A}`, LOOSE_B);
    expect(testChangeRisk(BASE, tsx, file)).toBe('skip');
    expect(testChangeRisk(BASE, suite('const t = `if (x) { ${naam} }`;', LOOSE_A, LOOSE_B), FILE)).toBeNull();
  });

  test('pgTAP files keep the old heuristic: voorwaardelijk is 0 (voorwaardelijke-tests/AC-5)', () => {
    const sql = "select plan(1);\nselect ok(true, 'a');\n";
    expect(
      testChangeRisk(sql, `do $$ begin if true then perform 1; end if; end $$;\n${sql}`, 'db/test/a.test.sql'),
    ).toBeNull();
  });
});

describe('role gate: making an existing test conditional asks for approval (voorwaardelijke-tests/AC-3)', () => {
  const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
  const path = 'test/rails/example.test.ts';
  const existing = lines("describe('s', () => {", `  ${LOOSE_A}`, `  ${LOOSE_B}`, '});');
  const verdictOf = (content: string, agent?: string) =>
    decide(
      {
        tool_name: 'Write',
        tool_input: { file_path: `/repo/${path}`, content },
        ...(agent === undefined ? {} : { agent_type: agent }),
      },
      {
        root: '/repo',
        cwd: '/repo',
        config,
        read: (rel: string) => (rel === path ? existing : null),
        committed: (rel: string) => rel === path,
        isDir: () => false,
        branch: 'feat/x',
      },
    );

  test('an if around it: the main session asks, the tester is refused', () => {
    const after = lines('if (process.env.X) {', existing, '}');
    const main = verdictOf(after);
    expect([...main.ask, ...main.deny].join('\n')).toContain('skip a test only with approval of the owner');
    expect(verdictOf(after, 'tester').deny.join('\n')).toContain('skip a test only with approval of the owner');
  });

  test('an ordinary added test: no skip gate', () => {
    const decision = verdictOf(lines(existing, "test('c', () => {});"));
    expect([...decision.ask, ...decision.deny].join('\n')).not.toContain('skip');
  });
});
