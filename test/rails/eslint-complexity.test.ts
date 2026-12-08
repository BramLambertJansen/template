import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';

// R-CODE-02 (ADR 0068, spec samenhang-checks-rollen/AC-2): cyclomatic complexity ≤ 15 with the ESLint core rule
// `complexity`. `lintText` does not apply eslint-suppressions.json: this is a fixture without a suppression.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

async function complexiteit(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? 'parse-fout').filter((id) => id === 'complexity');
}

/** A function with exactly `n` as cyclomatic complexity: one path plus `n - 1` separate `if`s. */
function functieMet(n: number): string {
  const takken = Array.from({ length: n - 1 }, (_, i) => `  if (a === ${String(i)}) b += ${String(i)};`).join('\n');
  return `export function f(a: number): number {\n  let b = 0;\n${takken}\n  return b;\n}\n`;
}

test.each([
  { bestand: 'src/api/x.ts', n: 15, verwacht: [] },
  { bestand: 'src/api/x.ts', n: 16, verwacht: ['complexity'] },
  { bestand: 'scripts/x.mjs', n: 16, verwacht: ['complexity'] },
  { bestand: 'src/api/x.test.ts', n: 16, verwacht: ['complexity'] },
])('samenhang-checks-rollen/AC-2 $bestand met complexiteit $n', async ({ bestand, n, verwacht }) => {
  const code = bestand.endsWith('.mjs') ? functieMet(n).replaceAll(': number', '') : functieMet(n);
  expect(await complexiteit(bestand, code)).toStrictEqual(verwacht);
});
