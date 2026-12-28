import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Rail rails/file-system-race (spec file-system-race): a check of a path followed by a read or write of it in the same
// function. Own fixtures, no names from the app zone.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

const RULE = 'rails/file-system-race';

type Report = { line: number; message: string };

/** The reports of the rule for these lines of source; a parse or lint crash fails the test. */
async function reports(lines: readonly string[], filePath = 'scripts/x.mjs'): Promise<Report[]> {
  const [result] = await eslint.lintText(lines.join('\n'), { filePath });
  const messages = result?.messages ?? [];
  expect(messages.filter((m) => m.fatal === true)).toStrictEqual([]);
  return messages.filter((m) => m.ruleId === RULE).map(({ line, message }) => ({ line, message }));
}

async function reportedLines(source: readonly string[]): Promise<number[]> {
  return (await reports(source)).map((r) => r.line);
}

const message = (use: string, check: string): string =>
  `${use} after ${check} on the same path: the file can change in between (CodeQL js/file-system-race). ` +
  'Read directly and handle ENOENT; write a new file with the flag wx and handle EEXIST; or keep one file open: ' +
  'openSync, fstatSync, readFileSync(fd). If the check refused a symlink, open with O_NOFOLLOW.';

const IMPORT =
  "import { appendFileSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';";

/** The positive control of a "not reported" case: one line, on a variable of its own. */
const CONTROL = "if (statSync(control)) writeFileSync(control, '');";

describe('reported', () => {
  test('file-system-race/AC-1: a read after lstatSync is reported with the message verbatim', async () => {
    const source = [IMPORT, 'if (lstatSync(p).isFile())', '  readFileSync(p);'];

    expect(await reports(source)).toStrictEqual([{ line: 3, message: message('readFileSync', 'lstatSync') }]);
  });

  test.each([
    { form: 'namespace import, same literal', from: "* as fs from 'node:fs'", checked: "'a.txt'", used: "'a.txt'" },
    { form: 'default import, same literal', from: "fs from 'node:fs'", checked: "'a.txt'", used: "'a.txt'" },
    { form: 'template text against a literal', from: "* as fs from 'fs'", checked: '`a.txt`', used: "'a.txt'" },
    { form: 'literal against template text', from: "fs from 'fs'", checked: "'a.txt'", used: '`a.txt`' },
  ])('file-system-race/AC-2: $form', async ({ from, checked, used }) => {
    const source = [`import ${from};`, `fs.existsSync(${checked});`, `fs.writeFileSync(${used}, '');`];

    expect(await reports(source)).toStrictEqual([{ line: 3, message: message('writeFileSync', 'existsSync') }]);
  });

  test.each(['fs', 'node:fs'])('file-system-race/AC-3: aliases from %s, named as in fs', async (from) => {
    const source = [`import { lstatSync as look, readFileSync as load } from '${from}';`, 'look(p);', 'load(p);'];

    expect(await reports(source)).toStrictEqual([{ line: 3, message: message('readFileSync', 'lstatSync') }]);
  });

  const pairs = ['existsSync', 'statSync', 'lstatSync']
    .flatMap((check) => ['readFileSync', 'writeFileSync', 'appendFileSync', 'openSync'].map((use) => ({ check, use })))
    .filter(({ check, use }) => !(check === 'existsSync' && use === 'readFileSync'));

  test.each(pairs)('file-system-race/AC-8: $use after $check at module level', async ({ check, use }) => {
    const source = [IMPORT, `${check}(p);`, `${use}(p, 'r');`];

    expect(await reports(source)).toStrictEqual([{ line: 3, message: message(use, check) }]);
  });

  test.each(pairs)('file-system-race/AC-8: $use after $check in a nested block', async ({ check, use }) => {
    const source = [
      IMPORT,
      'function f(p) {',
      `  if (${check}(p)) {`,
      '    for (const x of [1]) {',
      '      try {',
      `        ${use}(p, x);`,
      '      } catch {}',
      '    }',
      '  }',
      '}',
    ];

    expect(await reports(source)).toStrictEqual([{ line: 6, message: message(use, check) }]);
  });
});

describe('not reported, beside a reported control', () => {
  test('file-system-race/AC-4: template text with an expression', async () => {
    const source = [IMPORT, 'statSync(`a${x}`);', 'readFileSync(`a${y}`);', CONTROL];

    expect(await reportedLines(source)).toStrictEqual([4]);
  });

  test('file-system-race/AC-7: functions of fs that CodeQL does not count as a use', async () => {
    const source = [
      "import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';",
      'statSync(p);',
      ...['copyFileSync(p, q);', 'mkdirSync(p);', 'readdirSync(p);', 'rmSync(p);'],
      CONTROL,
    ];

    expect(await reportedLines(source)).toStrictEqual([7]);
  });

  test('file-system-race/AC-4: another variable or another string', async () => {
    const source = [
      IMPORT,
      'existsSync(p);',
      "writeFileSync(other, '');",
      "existsSync('a.txt');",
      "writeFileSync('b.txt', '');",
      CONTROL,
    ];

    expect(await reportedLines(source)).toStrictEqual([6]);
  });

  test('file-system-race/AC-4: a variable with the same name in an inner scope', async () => {
    const source = [IMPORT, 'existsSync(p);', '{', '  const p = other;', "  writeFileSync(p, '');", '}', CONTROL];

    expect(await reportedLines(source)).toStrictEqual([7]);
  });

  test('file-system-race/AC-5: a read before the check', async () => {
    const source = [IMPORT, 'readFileSync(p);', 'statSync(p);', CONTROL];

    expect(await reportedLines(source)).toStrictEqual([4]);
  });

  test('file-system-race/AC-6: separate functions, and a callback inside the function of the check', async () => {
    const source = [
      IMPORT,
      'function check() { return statSync(p); }',
      'function use() { return readFileSync(p); }',
      'function both() {',
      '  lstatSync(p);',
      '  return [1].map(() => readFileSync(p));',
      '}',
      'function method() { lstatSync(p); return { read() { return readFileSync(p); } }; }',
      CONTROL,
    ];

    expect(await reportedLines(source)).toStrictEqual([9]);
  });

  test('file-system-race/AC-7: another object, a local function and another module', async () => {
    const source = [
      "import { statSync, writeFileSync } from 'node:fs';",
      "import { lstatSync, appendFileSync } from 'memfs';",
      'vfs.existsSync(p);',
      "vfs.writeFileSync(p, '');",
      'lstatSync(p);',
      "appendFileSync(p, '');",
      'function readFileSync() {}',
      'statSync(p);',
      'readFileSync(p);',
      "function inner(writeFileSync) { statSync(p); writeFileSync(p, ''); }",
      CONTROL,
    ];

    expect(await reportedLines(source)).toStrictEqual([11]);
  });

  test('file-system-race/AC-9: one open file, a new file with wx, and a direct read in try', async () => {
    const source = [
      IMPORT,
      'const fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW);',
      'fstatSync(fd);',
      'readFileSync(fd);',
      "try { writeFileSync(fresh, '', { flag: 'wx' }); } catch {}",
      'try { readFileSync(other); } catch {}',
      CONTROL,
    ];

    expect(await reportedLines(source)).toStrictEqual([7]);
  });

  test('file-system-race/AC-12: a read after only existsSync', async () => {
    const source = [IMPORT, 'if (existsSync(p)) readFileSync(p);', CONTROL];

    expect(await reportedLines(source)).toStrictEqual([3]);
  });
});

describe('the check that counts', () => {
  test('file-system-race/AC-9: a check before a write with wx is reported, so the check has to go', async () => {
    const source = [IMPORT, "if (!existsSync(p)) writeFileSync(p, '', { flag: 'wx' });"];

    expect(await reports(source)).toStrictEqual([{ line: 2, message: message('writeFileSync', 'existsSync') }]);
  });

  test('file-system-race/AC-8: each use after one check gives its own report', async () => {
    const source = [IMPORT, 'statSync(p);', 'readFileSync(p);', "writeFileSync(p, '');"];

    expect(await reportedLines(source)).toStrictEqual([3, 4]);
  });

  test.each([
    { form: 'statSync before existsSync', checks: ['statSync(p);', 'existsSync(p);'], named: 'statSync' },
    { form: 'statSync, then lstatSync', checks: ['statSync(p);', 'lstatSync(p);'], named: 'lstatSync' },
  ])('file-system-race/AC-12: $form gives one report that names $named', async ({ checks, named }) => {
    const source = [IMPORT, ...checks, 'readFileSync(p);'];

    expect(await reports(source)).toStrictEqual([{ line: 4, message: message('readFileSync', named) }]);
  });
});

describe('where the rule is on', () => {
  test.each(['scripts/x.js', 'scripts/x.mjs', 'test/x.ts', 'test/x.test.ts', 'src/shared/x.ts', 'src/web/x.tsx'])(
    'file-system-race/AC-10: error for %s',
    async (filePath) => {
      const config: unknown = await eslint.calculateConfigForFile(filePath);

      expect(config).toMatchObject({ rules: { [RULE]: [2] } });
      expect(await reports([IMPORT, 'statSync(p);', 'readFileSync(p);'], filePath)).toHaveLength(1);
    },
  );
});
