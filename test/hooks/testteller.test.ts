// Lesson #424: count test cases and skips via a lexer without a dependency, not via regexes over the source (R-CODE-01).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { testChangeRisk } from '../../rails/hooks/lib/functional-ui.mjs';
import { telTests } from '../../rails/hooks/lib/testteller.mjs';

const FILE = 'src/core/web/ui/knop.test.ts';
const lines = (...regels: string[]) => `${regels.join('\n')}\n`;

const LOS_A = "test('a', () => { expect(1).toBe(1); });";
const LOS_B = "test('b', () => { expect(2).toBe(2); });";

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
    const tabel = "test.each([['a)', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });";
    expect(testChangeRisk(lines(tabel, LOS_A, LOS_B), lines(tabel, LOS_A), FILE)).toBe('removed');
  });

  test('testteller: taking ) out of the table does not offset a removed standalone case (false negative)', () => {
    const before = lines("test.each([['a)', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });", LOS_A);
    const after = lines("test.each([['a', 1]])('value %s', (s, n) => { expect(s).toBeTruthy(); });");
    expect(testChangeRisk(before, after, FILE)).toBe('removed');
  });

  test('testteller: a tagged template test.each counts as a case', () => {
    const tabel = lines(
      'test.each`',
      '  a    | b',
      '  ${1} | ${2}',
      "`('sum $a + $b', ({ a, b }) => { expect(a + b).toBe(3); });",
    );
    expect(testChangeRisk(tabel + LOS_B, lines(LOS_B), FILE)).toBe('removed');
  });

  test('testteller: test.for and test.each with a table each count as one case', () => {
    const forGeval = "test.for([[1, 2]])('sum %i', ([a, b]) => { expect(a + b).toBe(3); });";
    expect(testChangeRisk(lines(forGeval, LOS_B), lines(LOS_B), FILE)).toBe('removed');
    const extraRij = lines("test.for([[1, 2], [2, 1]])('sum %i', ([a, b]) => { expect(a + b).toBe(3); });", LOS_B);
    expect(testChangeRisk(lines(forGeval, LOS_B), extraRij, FILE)).toBeNull();
  });
});

describe('testteller: comments and strings do not count', () => {
  test('testteller: a case replaced by a comment is a removal', () => {
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines("// test('a', …) moved", LOS_B), FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a block comment is a removal', () => {
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines(`/* ${LOS_A} */`, LOS_B), FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a string is a removal', () => {
    const after = lines(`const note = "test('a', () => {})";`, 'void note;', LOS_B);
    expect(testChangeRisk(lines(LOS_A, LOS_B), after, FILE)).toBe('removed');
  });

  test('testteller: a case replaced by a template literal is a removal', () => {
    const after = lines("const note = `it('a', () => {}) ${1}`;", 'void note;', LOS_B);
    expect(testChangeRisk(lines(LOS_A, LOS_B), after, FILE)).toBe('removed');
  });

  test('testteller: an added .skip( in a comment is not a skip', () => {
    expect(testChangeRisk(lines(LOS_A), lines('// never use test.skip( or xit( here', LOS_A), FILE)).toBeNull();
  });

  test('testteller: an added .skip( and skip( in a string is not a skip', () => {
    const after = lines("const hint = 'never write .skip( or skip(';", 'void hint;', LOS_A);
    expect(testChangeRisk(lines(LOS_A), after, FILE)).toBeNull();
  });

  test.each(['x.test.tsx', 'x.test.mts', 'x.test.cts', 'x.test.js', 'x.test.jsx', 'x.test.mjs', 'x.test.cjs'])(
    'testteller: a comment does not count as a case in %s',
    (bestand) => {
      expect(testChangeRisk(lines(LOS_A, LOS_B), lines(`// ${LOS_A}`, LOS_B), `test/${bestand}`)).toBe('removed');
    },
  );
});

describe('testteller: skips', () => {
  test('testteller: test( to test.skip( is a skip', () => {
    expect(testChangeRisk(lines(LOS_A), lines(LOS_A.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });

  test('testteller: an added test.skip.each is a skip', () => {
    const after = lines(LOS_A, "test.skip.each([[1]])('later %i', (n) => { expect(n).toBe(1); });");
    expect(testChangeRisk(lines(LOS_A), after, FILE)).toBe('skip');
  });

  test('testteller: an added describe.skip is a skip', () => {
    const after = lines("describe.skip('group', () => {", `  ${LOS_A}`, '});');
    expect(testChangeRisk(lines("describe('group', () => {", `  ${LOS_A}`, '});'), after, FILE)).toBe('skip');
  });

  test('testteller: an added ctx.skip() is a skip', () => {
    const after = lines("test('a', (ctx) => { ctx.skip(); expect(1).toBe(1); });");
    expect(testChangeRisk(lines("test('a', (ctx) => { expect(1).toBe(1); });"), after, FILE)).toBe('skip');
  });

  test('testteller: an added xit is a skip', () => {
    expect(testChangeRisk(lines(LOS_A), lines(LOS_A, "xit('c', () => {});"), FILE)).toBe('skip');
  });

  test('testteller: skip goes before removal', () => {
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines(LOS_A.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });
});

describe('testteller: modifiers', () => {
  test.each(['test.concurrent', 'test.sequential', 'it.concurrent'])('testteller: %s counts as a case', (aanroep) => {
    const geval = `${aanroep}('a', () => { expect(1).toBe(1); });`;
    expect(testChangeRisk(lines(geval, LOS_B), lines(LOS_B), FILE)).toBe('removed');
  });

  test('testteller: test.concurrent.each(table)(…) counts as a case', () => {
    const geval = "test.concurrent.each([[1]])('value %i', (n) => { expect(n).toBe(1); });";
    expect(testChangeRisk(lines(geval, LOS_B), lines(LOS_B), FILE)).toBe('removed');
  });

  test.each(['test.skipIf(true)', 'test.runIf(false)', 'test.fails', 'test.only', 'it.only'])(
    'testteller: test( to %s( is a skip',
    (aanroep) => {
      const after = lines(`${aanroep}('a', () => { expect(1).toBe(1); });`, LOS_B);
      expect(testChangeRisk(lines(LOS_A, LOS_B), after, FILE)).toBe('skip');
    },
  );

  test.each(['describe.skipIf(true)', 'describe.runIf(false)', 'describe.only'])(
    'testteller: describe( to %s( is a skip',
    (aanroep) => {
      const before = lines("describe('group', () => {", `  ${LOS_A}`, '});');
      const after = lines(`${aanroep}('group', () => {`, `  ${LOS_A}`, '});');
      expect(testChangeRisk(before, after, FILE)).toBe('skip');
    },
  );

  test('testteller: test.todo does not count as a case', () => {
    expect(testChangeRisk(lines(LOS_A, "test.todo('later');"), lines(LOS_A, LOS_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines(LOS_A, "test.todo('later');"), FILE)).toBe('skip');
  });
});

describe('testteller: no double counting of factory calls', () => {
  test('testteller: test.each(table) without a second call registers nothing', () => {
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines('test.each([[1]]);', 'test.each([[2]]);'), FILE)).toBe('removed');
  });

  test('testteller: test.each(table)(name, fn) to test(name, fn) is not a removal', () => {
    const before = lines("test.each([[1]])('a', (n) => { expect(n).toBe(1); });");
    const after = lines("test('a', () => { expect(1).toBe(1); });");
    expect(testChangeRisk(before, after, FILE)).toBeNull();
  });

  test('testteller: two cases merged into one test.each is one call site', () => {
    const after = lines("test.each([[1], [2]])('x %i', (n) => { expect(n).toBeGreaterThan(0); });");
    expect(testChangeRisk(lines(LOS_A, LOS_B), after, FILE)).toBe('removed');
  });
});

describe('testteller: lexer edge cases', () => {
  const LOS_C = "test('c', () => { expect(3).toBe(3); });";

  test('testteller: an added regex literal with ) and an apostrophe is not a risk and does not derail the counter', () => {
    const regex = "expect('x').toMatch(/a)'b/);";
    expect(testChangeRisk(lines(LOS_A, LOS_C), lines(LOS_A, regex, LOS_C), FILE)).toBeNull();
    expect(testChangeRisk(lines(LOS_A, regex, LOS_C), lines(LOS_A, regex), FILE)).toBe('removed');
  });

  test('testteller: a division next to a regex hides no case', () => {
    const regel = (midden: string) => `const q = a / b; ${midden} const r = /[)']/.test(s) ? c / d : 0;`;
    expect(testChangeRisk(lines(LOS_A, regel(LOS_C)), lines(LOS_A, regel('')), FILE)).toBe('removed');
  });

  test('testteller: a nested template literal hides no following case', () => {
    const sjabloon = "const t = `a ${ fn(`x ${'y)'}`) } b`;";
    expect(testChangeRisk(lines(LOS_B), lines(sjabloon, LOS_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(sjabloon, LOS_A, LOS_B), lines(sjabloon, LOS_B), FILE)).toBe('removed');
  });

  test('testteller: escapes in strings do not derail the counter', () => {
    const escapes = 'const s = \'it\\\'s (x\'; const d = "never say \\"test(\\" here";';
    expect(testChangeRisk(lines(LOS_A), lines(escapes, LOS_A), FILE)).toBeNull();
    expect(testChangeRisk(lines(escapes, LOS_A, LOS_B), lines(escapes, LOS_B), FILE)).toBe('removed');
  });

  test('testteller: JSX text with an apostrophe and a parenthesis in .tsx does not count and does not derail', () => {
    const file = 'src/core/web/ui/kaart.test.tsx';
    const jsx = "const v = <div><p>auto's (2)</p><p>test(a)</p></div>;";
    expect(testChangeRisk(lines(LOS_A), lines(jsx, LOS_A), file)).toBeNull();
    expect(testChangeRisk(lines(jsx, LOS_A, LOS_B), lines(jsx, LOS_B), file)).toBe('removed');
    expect(testChangeRisk(lines(LOS_A, LOS_B), lines("const w = <p>test('a', () => {})</p>;", LOS_B), file)).toBe(
      'removed',
    );
  });

  test('testteller: generic types in .ts do not interfere', () => {
    const generiek = 'const m = new Map<string, Array<number>>(); foo<T>(x); const n = m.size >> 1;';
    expect(testChangeRisk(lines(LOS_B), lines(generiek, LOS_B), FILE)).toBeNull();
    expect(testChangeRisk(lines(generiek, LOS_A, LOS_B), lines(generiek, LOS_B), FILE)).toBe('removed');
  });

  test('testteller: the comparison x < y in .tsx does not interfere', () => {
    const file = 'src/core/web/ui/teller.test.tsx';
    const vergelijking = 'const k = x < y ? 1 : 2;';
    expect(testChangeRisk(lines(LOS_B), lines(vergelijking, LOS_B), file)).toBeNull();
    expect(testChangeRisk(lines(vergelijking, LOS_A, LOS_B), lines(vergelijking, LOS_B), file)).toBe('removed');
  });
});

describe('testteller: parser and other files', () => {
  test('testteller: .tsx with JSX parses and counts correctly', () => {
    const file = 'src/core/web/ui/knop.test.tsx';
    const render = 'const form = <Button label="test(a) and .skip(" onClick={() => undefined}>Save</Button>;';
    const before = lines(render, "test('a', () => { expect(form).toBeTruthy(); });", LOS_B);
    expect(testChangeRisk(before, lines(render, LOS_B), file)).toBe('removed');
    expect(testChangeRisk(lines(LOS_B), lines(render, LOS_B), file)).toBeNull();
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
    expect(testChangeRisk(lines(LOS_A, LOS_B), after, FILE)).toBeNull();
  });
});

describe('testteller: re-review gaps', () => {
  const MET_CTX = "test('a', (ctx) => { expect(1).toBe(1); });";

  test.each(['ctx?.skip();', 'ctx.skip?.();'])('testteller: an added optional chaining %s is a skip', (aanroep) => {
    const after = lines(`test('a', (ctx) => { ${aanroep} expect(1).toBe(1); });`);
    expect(testChangeRisk(lines(MET_CTX), after, FILE)).toBe('skip');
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
    const before = lines("const x = <div>{test('a', () => {})}</div>;", LOS_B);
    expect(testChangeRisk(before, lines(LOS_B), file)).toBe('removed');
  });

  test('testteller: a regex after the ) of an if does not make a following skip vanish', () => {
    const after = lines(LOS_A, 'if (ok) /`/.test(s);', "test.skip('x', () => {});");
    expect(testChangeRisk(lines(LOS_A), after, FILE)).toBe('skip');
  });

  test('testteller: a regex after a block does not make a following skip vanish', () => {
    const after = lines(LOS_A, 'if (ok) {', '  void 0;', '}', '/`/.test(s);', "test.skip('x', () => {});");
    expect(testChangeRisk(lines(LOS_A), after, FILE)).toBe('skip');
  });

  test('testteller: a division after a ) stays a division', () => {
    const deling = 'const r = (a + b) / 2; const t = c / 2;';
    expect(testChangeRisk(lines(deling, LOS_A, LOS_B), lines(deling, LOS_B), FILE)).toBe('removed');
    const opEenRegel = (midden: string) => `const r = (a + b) / 2; ${midden} const t = c / 2;`;
    expect(testChangeRisk(lines(opEenRegel(LOS_A), LOS_B), lines(opEenRegel(''), LOS_B), FILE)).toBe('removed');
  });

  test('testteller: a type argument with a function type in test.each counts as a case', () => {
    const geval = "test.each<() => void>([[() => undefined]])('x', (f) => { f(); });";
    expect(testChangeRisk(lines(geval, LOS_B), lines(LOS_B), FILE)).toBe('removed');
  });
});

describe('testteller: review of #433', () => {
  test('testteller: generic arrow functions with a long type parameter in .tsx do not interfere', () => {
    const file = 'src/core/web/ui/generiek.test.tsx';
    const generiek = [
      'const identity = <Value,>(value: Value) => value;',
      'const id2 = <Value extends unknown>(v: Value) => v;',
    ];
    expect(testChangeRisk(lines(...generiek, LOS_A, LOS_B), lines(...generiek, LOS_A), file)).toBe('removed');
    const metSkip = lines(...generiek, LOS_A, LOS_B, "test.skip('c', () => {});");
    expect(testChangeRisk(lines(...generiek, LOS_A, LOS_B), metSkip, file)).toBe('skip');
  });

  test('testteller: a skip on an awaited expression receiver is a skip', () => {
    const before = lines("test('a', async (ctx) => { await Promise.resolve(ctx); });");
    const after = lines("test('a', async (ctx) => { (await Promise.resolve(ctx)).skip(); });");
    expect(testChangeRisk(before, after, FILE)).toBe('skip');
  });

  test.each(['getCtx().skip();', 'arr[0].skip();'])('testteller: an added %s is a skip', (aanroep) => {
    const before = lines("test('a', () => { expect(1).toBe(1); });");
    const after = lines(`test('a', () => { ${aanroep} expect(1).toBe(1); });`);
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
    const keten = "test.skipIf(true).skip('a', () => { expect(1).toBe(1); });";
    expect(testChangeRisk(lines(LOS_B), lines(keten, LOS_B), FILE)).toBe('skip');
    expect(testChangeRisk(lines(keten, LOS_B), lines(keten, LOS_B), FILE)).toBeNull();
  });

  test('testteller: test.skip.todo counts as one skip within the chain', () => {
    const before = lines("test.skip('a', () => {});", LOS_B);
    expect(testChangeRisk(before, lines("test.skip.todo('a');", LOS_B, "xit('c', () => {});"), FILE)).toBe('skip');
    expect(testChangeRisk(before, lines("test.skip.todo('a');", LOS_B), FILE)).toBeNull();
  });

  test.each(['<>, test(a)</>', '<>extends test(x)</>'])(
    'testteller: fragment text %s in .tsx does not count as a case',
    (fragment) => {
      const file = 'src/core/web/ui/fragment.test.tsx';
      const losC = "test('c', () => { expect(3).toBe(3); });";
      const view = `const view = ${fragment};`;
      const before = lines(LOS_A, LOS_B, losC);
      expect(testChangeRisk(before, lines(view, losC), file)).toBe('removed');
      expect(testChangeRisk(before, lines(view, LOS_B, losC), file)).toBe('removed');
    },
  );
});

// Spec voorwaardelijke-tests (lesson #410): registering an existing test conditionally counts as a skip.
describe('testteller: conditionally registered tests', () => {
  const suite = (...regels: string[]) => lines("describe('s', () => {", ...regels.map((r) => `  ${r}`), '});');
  const BASIS = suite(LOS_A, LOS_B);

  test.each([
    { naam: '#410: if around the suite', na: lines('if (process.env.X) {', BASIS, '}') },
    { naam: 'if without braces', na: suite(`if (x) ${LOS_A}`, LOS_B) },
    { naam: 'else without braces', na: suite('if (a) run();', `else ${LOS_A}`, LOS_B) },
    { naam: 'else block', na: suite('if (a) { run(); } else {', LOS_A, '}', LOS_B) },
    { naam: 'switch', na: suite('switch (mode) {', `case 'a': ${LOS_A}`, '}', LOS_B) },
    { naam: 'catch block', na: suite('try { run(); } catch (e) {', LOS_A, '}', LOS_B) },
    { naam: 'early return', na: suite('if (!ok) return;', LOS_A, LOS_B) },
    { naam: 'return in an if block', na: suite('if (!ok) { return; }', LOS_A, LOS_B) },
    { naam: 'throw in the suite', na: suite('if (!ok) throw new Error("x");', LOS_A, LOS_B) },
    {
      naam: 'return in the enclosing function',
      na: suite('if (!ok) return;', "describe('t', () => {", LOS_A, LOS_B, '});'),
    },
    { naam: '&&', na: suite(`ok && ${LOS_A}`, LOS_B) },
    { naam: '||', na: suite(`off || ${LOS_A}`, LOS_B) },
    { naam: '??', na: suite(`x ?? ${LOS_A}`, LOS_B) },
    { naam: 'ternary', na: suite(`ok ? ${LOS_A.slice(0, -1)} : null;`, LOS_B) },
    { naam: 'short circuit around a describe', na: lines(`ok && ${BASIS.trimEnd().slice(0, -1)};`) },
    {
      naam: 'test as a value in a ternary',
      na: lines(
        'const t = ok ? test : test.skip;',
        "describe('s', () => {",
        "  t('x', () => {});",
        `  ${LOS_A}`,
        `  ${LOS_B}`,
        '});',
      ),
    },
    { naam: 'test as a value in a list', na: lines('[test, it].forEach((f) => f);', BASIS) },
    { naam: 'short circuit with parentheses', na: suite(`ok && (${LOS_A.slice(0, -1)});`, LOS_B) },
    { naam: 'if without braces with parentheses', na: suite(`if (ok) (${LOS_A.slice(0, -1)});`, LOS_B) },
    {
      naam: 'if around a typed describe.each',
      na: lines("if (ok) describe.each<Theme>(rows)('s', () => {", `  ${LOS_A}`, `  ${LOS_B}`, '});'),
    },
  ])('voorwaardelijke-tests/AC-1: $naam → skip', ({ na }) => {
    expect(testChangeRisk(BASIS, na, FILE)).toBe('skip');
  });

  test.each([
    { naam: 'loop (OV-2)', na: suite('for (const w of [1, 2]) test(`a${w}`, () => {});', LOS_A, LOS_B) },
    { naam: 'while loop', na: suite('while (more()) next();', LOS_A, LOS_B) },
    { naam: 'if only in a test body', na: suite("test('a', () => { if (x) expect(1).toBe(1); });", LOS_B) },
    { naam: 'return in a helper', na: lines('const make = () => { return 1; };', BASIS) },
    { naam: 'function with a return type', na: lines('function f(): number { return 1; }', BASIS) },
    {
      naam: 'return and throw in a test body',
      na: suite("test('a', () => { if (x) return; throw new Error('y'); });", LOS_B),
    },
    { naam: 'try/finally', na: suite('try { run(); } finally { done(); }', LOS_A, LOS_B) },
    { naam: 'do block', na: suite('do { step(); } while (more());', LOS_A, LOS_B) },
    { naam: 'for-of with the name test', na: lines('for (const test of rows) use(test.id);', BASIS) },
    { naam: 'arrow parameter it', na: lines('const ids = xs.map((it) => it.id);', BASIS) },
    { naam: 'arrow parameter without parentheses', na: lines('const ids = xs.map(it => it.id);', BASIS) },
    { naam: 'export of an extend', na: lines('export const test = base.extend({});', BASIS) },
    { naam: 'import list', na: lines("import { describe, expect, test } from 'vitest';", BASIS) },
    { naam: 'object keys', na: lines('const o = { test: 1, it: 2 };', BASIS) },
    { naam: 'test in an object value', na: lines(`const registered = { a: ${LOS_A.slice(0, -1)} };`, LOS_B) },
    { naam: 'arrow parameter with a return type', na: lines('const ids = xs.map((it): string => it.id);', BASIS) },
    { naam: 'ternary inside an object', na: lines('const o = { a: ok ? 1 : 2 };', BASIS) },
    { naam: 'parameter annotation', na: lines('function f(a: number, test: string) { return a; }', BASIS) },
    { naam: 'typeof', na: lines('type T = typeof test;', BASIS) },
    { naam: 'default value', na: lines('function f(test = 1) { return 1; }', BASIS) },
    { naam: 'let', na: lines('let test;', BASIS) },
    { naam: 'var', na: lines('var it;', BASIS) },
    { naam: 'function', na: lines('function suite() { return 1; }', BASIS) },
    { naam: 'export list', na: lines('export { test };', BASIS) },
    { naam: 'default import', na: lines("import test from 'x';", BASIS) },
    { naam: 'as', na: lines("import * as it from 'x';", BASIS) },
    { naam: 'of', na: lines('for (const x of test) use(x);', BASIS) },
    { naam: 'in', na: lines('for (const k in describe) use(k);', BASIS) },
    { naam: 'parameter annotation after (', na: lines('function f(test: string) { return 1; }', BASIS) },
  ])('voorwaardelijke-tests/AC-1/AC-2: $naam → null', ({ na }) => {
    expect(testChangeRisk(BASIS, na, FILE)).toBeNull();
  });

  test('== does count as a value (voorwaardelijke-tests/AC-2)', () => {
    expect(testChangeRisk(BASIS, lines('const same = test == f;', BASIS), FILE)).toBe('skip');
  });

  test('if without braces with await (AC-1a)', () => {
    expect(testChangeRisk(BASIS, suite(`if (x) await ${LOS_A}`, LOS_B), FILE)).toBe('skip');
  });

  test('only an increase counts: an existing conditional case stays (OV-1)', () => {
    const voor = suite(`if (isCi) ${LOS_A}`, LOS_B);
    expect(testChangeRisk(voor, suite(`if (isCi) ${LOS_A}`, LOS_B, "test('c', () => {});"), FILE)).toBeNull();
    expect(testChangeRisk(voor, suite(LOS_A, LOS_B), FILE)).toBeNull();
    expect(testChangeRisk(voor, suite(`if (isCi) ${LOS_A}`, `if (isCi) ${LOS_B}`), FILE)).toBe('skip');
  });

  test('a new test file does not fall under it (voorwaardelijke-tests/AC-3)', () => {
    expect(testChangeRisk('', lines('if (process.env.X) {', BASIS, '}'), FILE)).toBeNull();
  });

  test('skips go first: a skip and a conditional case give skip', () => {
    expect(testChangeRisk(BASIS, suite(`if (x) ${LOS_A}`, LOS_B.replace('test(', 'test.skip(')), FILE)).toBe('skip');
  });

  test('voorwaardelijke-tests/AC-4: voorwaardelijk counts every case in the range', () => {
    expect(telTests(lines('if (x) {', BASIS, '}'), FILE)).toStrictEqual({ cases: 2, skips: 0, voorwaardelijk: 2 });
    expect(telTests(suite(`ok && ${LOS_A}`, LOS_B), FILE)).toStrictEqual({ cases: 2, skips: 0, voorwaardelijk: 1 });
    expect(telTests(BASIS, FILE)).toStrictEqual({ cases: 2, skips: 0, voorwaardelijk: 0 });
  });

  test('in .tsx with JSX and in a template literal', () => {
    const file = 'src/core/web/ui/knop.test.tsx';
    const tsx = suite('const view = <div>{ok && <span />}</div>;', `if (x) ${LOS_A}`, LOS_B);
    expect(testChangeRisk(BASIS, tsx, file)).toBe('skip');
    expect(testChangeRisk(BASIS, suite('const t = `if (x) { ${naam} }`;', LOS_A, LOS_B), FILE)).toBeNull();
  });

  test('pgTAP files keep the old heuristic: voorwaardelijk is 0 (voorwaardelijke-tests/AC-5)', () => {
    const sql = "select plan(1);\nselect ok(true, 'a');\n";
    expect(
      testChangeRisk(sql, `do $$ begin if true then perform 1; end if; end $$;\n${sql}`, 'db/test/a.test.sql'),
    ).toBeNull();
  });
});

describe('rolhek: making an existing test conditional asks for approval (voorwaardelijke-tests/AC-3)', () => {
  const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
  const pad = 'test/rails/example.test.ts';
  const bestaand = lines("describe('s', () => {", `  ${LOS_A}`, `  ${LOS_B}`, '});');
  const beslis = (content: string, agent?: string) =>
    decide(
      {
        tool_name: 'Write',
        tool_input: { file_path: `/repo/${pad}`, content },
        ...(agent === undefined ? {} : { agent_type: agent }),
      },
      {
        root: '/repo',
        cwd: '/repo',
        config,
        read: (rel: string) => (rel === pad ? bestaand : null),
        committed: (rel: string) => rel === pad,
        isDir: () => false,
        branch: 'feat/x',
      },
    );

  test('an if around it: the main session asks, the tester is refused', () => {
    const na = lines('if (process.env.X) {', bestaand, '}');
    const hoofd = beslis(na);
    expect([...hoofd.ask, ...hoofd.deny].join('\n')).toContain('skip a test only with approval of the owner');
    expect(beslis(na, 'tester').deny.join('\n')).toContain('skip a test only with approval of the owner');
  });

  test('an ordinary added test: no skip gate', () => {
    const decision = beslis(lines(bestaand, "test('c', () => {});"));
    expect([...decision.ask, ...decision.deny].join('\n')).not.toContain('skip');
  });
});
