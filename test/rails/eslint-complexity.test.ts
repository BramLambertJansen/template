import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';

// R-CODE-02 (ADR 0068, spec samenhang-checks-rollen/AC-2): cyclomatic complexity ≤ 15 with the ESLint core rule
// `complexity`. `lintText` does not apply eslint-suppressions.json: this is a fixture without a suppression.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

async function complexity(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? 'parse-error').filter((id) => id === 'complexity');
}

/** A function with exactly `n` as cyclomatic complexity: one path plus `n - 1` separate `if`s. */
function functionWith(n: number): string {
  const branches = Array.from({ length: n - 1 }, (_, i) => `  if (a === ${String(i)}) b += ${String(i)};`).join('\n');
  return `export function f(a: number): number {\n  let b = 0;\n${branches}\n  return b;\n}\n`;
}

test.each([
  { file: 'src/api/x.ts', n: 15, expected: [] },
  { file: 'src/api/x.ts', n: 16, expected: ['complexity'] },
  { file: 'scripts/x.mjs', n: 16, expected: ['complexity'] },
  { file: 'src/api/x.test.ts', n: 16, expected: ['complexity'] },
])('samenhang-checks-rollen/AC-2 $bestand with complexity $n', async ({ file, n, expected }) => {
  const code = file.endsWith('.mjs') ? functionWith(n).replaceAll(': number', '') : functionWith(n);
  expect(await complexity(file, code)).toStrictEqual(expected);
});
