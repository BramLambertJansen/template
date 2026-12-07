// Tests for A4 (token compare) of docs/template/specs/english-conversion-tools.md, deel C, AC-10.
// API pinned in test/scripts/invariance-kit.ts (header): `tokenCompare` of scripts/kit/invariance-checks.mjs.
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { fixture, loadChecks, text, type Pair } from './invariance-kit.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
}
const cases = unsafeCast<Fixture>(fixture('tokens.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-10: A4 token compare', () => {
  test.each(cases.red)('english-conversion-tools/AC-10: $name is red', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const differences = checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' });
    expect(differences.length, 'a changed token or directive must be reported').toBeGreaterThan(0);
  });

  test.each(cases.green)('english-conversion-tools/AC-10: $name is green', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    expect(checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' })).toEqual([]);
  });

  test('english-conversion-tools/AC-10: a token change is reported as `tokens: ...`, a directive change as `directive: ...`', async () => {
    const checks = await loadChecks();
    const token = cases.red.find((pair) => pair.name === 'a translated comment plus a changed number literal');
    const directive = cases.red.find((pair) => pair.name === 'a removed eslint-disable directive');
    const tokenLines = checks.tokenCompare(text(token?.old ?? []), text(token?.new ?? []), { file: 'src/a.ts' });
    const directiveLines = checks.tokenCompare(text(directive?.old ?? []), text(directive?.new ?? []), {
      file: 'src/a.ts',
    });
    expect(tokenLines.every((line) => line.startsWith('tokens: '))).toBe(true);
    expect(directiveLines.some((line) => line.startsWith('directive: '))).toBe(true);
  });
});

describe('english-conversion-tools/AC-29: A4 under test-names', () => {
  const names = (old: string, next: string, file = 'test/a.test.ts') =>
    loadChecks().then((checks) => checks.tokenCompare(`${old}\n`, `${next}\n`, { file, testNames: true }));

  test('english-conversion-tools/AC-29: a changed `${...}` expression in a template test name is red', async () => {
    const differences = await names('it(`x ${a}`, () => {});', 'it(`y ${b}`, () => {});');
    expect(differences.length, 'a changed expression in the name is a token change').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-29: a translated template test name with the same `${...}` expression is green', async () => {
    expect(await names('it(`x ${a}`, () => {});', 'it(`y ${a}`, () => {});')).toEqual([]);
  });

  test('english-conversion-tools/AC-29: a translated `suite` name is green', async () => {
    expect(await names("suite('naam', () => {});", "suite('name', () => {});")).toEqual([]);
  });

  test('english-conversion-tools/AC-29: moving a call into a template test name expression is red', async () => {
    const differences = await names('test(`${f}${(g)()}`, () => {});', 'test(`${f(g)()}`, () => {});');
    expect(differences.length, 'the expression changed shape').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-29: a translated `test.each` tagged-template title is green', async () => {
    expect(
      await names("test.each`\n  n\n  ${1}\n`('rij $n', () => {});", "test.each`\n  n\n  ${1}\n`('row $n', () => {});"),
    ).toEqual([]);
  });

  test('english-conversion-tools/AC-29: a changed `test.each` table value with the same title is red', async () => {
    const differences = await names(
      "test.each`\n  n\n  ${1}\n`('rij $n', () => {});",
      "test.each`\n  n\n  ${2}\n`('rij $n', () => {});",
    );
    expect(differences.length, 'the table value is data, not a name').toBeGreaterThan(0);
  });
});

describe('english-conversion-tools/AC-10: A4 directive position and JSX whitespace', () => {
  const tokens = (old: string, next: string, file = 'src/a.ts') =>
    loadChecks().then((checks) => checks.tokenCompare(`${old}\n`, `${next}\n`, { file }));

  test('english-conversion-tools/AC-10: a `v8 ignore next` directive moved to another statement is red', async () => {
    const differences = await tokens('/* v8 ignore next */\nf();\ng();', 'f();\n/* v8 ignore next */\ng();');
    expect(differences.length, 'the directive now covers another statement').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-10: a directive whose trailing text changes before the same statement is green', async () => {
    expect(
      await tokens(
        '// @ts-expect-error reason\nconst x: number = "a";',
        '// @ts-expect-error other reason\nconst x: number = "a";',
      ),
    ).toEqual([]);
  });

  test('english-conversion-tools/AC-10: dropping the trailing space in JSX text `Hello ` is red', async () => {
    const differences = await tokens('<span>Hello </span>;', '<span>Hello</span>;', 'src/a.tsx');
    expect(differences.length, 'JSX text whitespace is rendered').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-10: dropping the space between two JSX elements is red', async () => {
    const differences = await tokens('<p><b>a</b> <i>b</i></p>;', '<p><b>a</b><i>b</i></p>;', 'src/a.tsx');
    expect(differences.length, 'the space between elements is rendered').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-10: re-indenting multi-line JSX text is green', async () => {
    expect(await tokens('<p>\n  Hello\n  world\n</p>;', '<p>\n    Hello\n    world\n</p>;', 'src/a.tsx')).toEqual([]);
  });
});

// Part A of docs/template/specs/english-conversion-comments.md: more directives (AC-3, "Check rules" rule 3) and the
// eslint reason (AC-28, D14). API pinned in the header of test/scripts/invariance-kit.ts; samples in
// fixtures/english-conversion/invariance/directives.json.
interface DirectivePair extends Pair {
  ac: string;
  prefix?: string;
  contains?: string[];
}
interface DirectiveFixture {
  red: DirectivePair[];
  green: DirectivePair[];
}
const directives = unsafeCast<DirectiveFixture>(fixture('directives.json'), 'fixture file shape is fixed');

function directiveCases(ac: string): void {
  test.each(directives.green.filter((pair) => pair.ac === ac))(
    `english-conversion-comments/${ac}: $name is green`,
    async ({ old, new: next, file }) => {
      const checks = await loadChecks();
      expect(checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' })).toEqual([]);
    },
  );

  test.each(directives.red.filter((pair) => pair.ac === ac))(
    `english-conversion-comments/${ac}: $name is red`,
    async ({ old, new: next, file, prefix, contains }) => {
      const checks = await loadChecks();
      const differences = checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' });
      const matching = differences.filter((line) => line.startsWith(prefix ?? ''));
      expect(matching.length, `differences: ${JSON.stringify(differences)}`).toBeGreaterThan(0);
      for (const part of contains ?? [])
        expect(
          matching.some((line) => line.includes(part)),
          `a difference names ${part}`,
        ).toBe(true);
    },
  );
}

describe('english-conversion-comments/AC-3: A4 directives in code', () => {
  directiveCases('AC-3');

  test('english-conversion-comments/AC-3: a changed directive has the shape `directive changed: "<old>" -> "<new>"`', async () => {
    const checks = await loadChecks();
    const differences = checks.tokenCompare(
      '// @vitest-environment jsdom\nexport {};\n',
      '// @vitest-environment node\nexport {};\n',
      { file: 'src/web/a.test.ts' },
    );
    expect(differences.some((line) => /^directive changed: ".*jsdom.*" -> ".*node.*"$/.test(line))).toBe(true);
  });

  test('english-conversion-comments/AC-3: a `@jsxImportSource` inside a `prettier-ignore` block changed with `references` is `directive changed`', async () => {
    const checks = await loadChecks();
    const source = (from: string) =>
      `/* prettier-ignore\n * @jsxImportSource ${from}\n */\nexport const x = <div />;\n`;
    const differences = checks.tokenCompare(source('react'), source('preact'), {
      file: 'src/web/a.tsx',
      references: true,
    });
    const changed = differences.filter((line) => line.startsWith('directive changed: '));
    expect(changed.length, `differences: ${JSON.stringify(differences)}`).toBeGreaterThan(0);
    expect(changed.some((line) => line.includes('preact'))).toBe(true);
  });
});

describe('english-conversion-comments/AC-28: the reason of an eslint directive is free, its rule list is not', () => {
  directiveCases('AC-28');
});
