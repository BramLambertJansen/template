import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';

// Lesson #1031: a hook after an early return changes the number of hooks per render; React only throws that in the
// browser. `react-hooks/rules-of-hooks` in eslint.config.js catches it in src/web and src/core/web. `lintText` does not
// apply eslint-suppressions.json: these are fixtures without a suppression.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

async function hookErrors(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .map((message) => message.ruleId ?? 'parse-error')
    .filter((id) => id === 'react-hooks/rules-of-hooks' || id === 'parse-error');
}

const afterEarlyReturn = `import { useState } from 'react';
export function Layout({ ready }: { readonly ready: boolean }) {
  if (!ready) return null;
  const [teller] = useState(0);
  return <p>{teller}</p>;
}
`;

const beforeEarlyReturn = `import { useState } from 'react';
export function Layout({ ready }: { readonly ready: boolean }) {
  const [teller] = useState(0);
  if (!ready) return null;
  return <p>{teller}</p>;
}
`;

const inCondition = `import { useState } from 'react';
export function Layout({ ready }: { readonly ready: boolean }) {
  if (ready) useState(0);
  return null;
}
`;

test.each([
  { file: 'src/web/features/layout/x.tsx', code: afterEarlyReturn, expected: ['react-hooks/rules-of-hooks'] },
  { file: 'src/web/features/layout/x.tsx', code: inCondition, expected: ['react-hooks/rules-of-hooks'] },
  { file: 'src/core/web/ui/x.tsx', code: afterEarlyReturn, expected: ['react-hooks/rules-of-hooks'] },
  { file: 'src/web/features/layout/x.tsx', code: beforeEarlyReturn, expected: [] },
])('lesson #1031: $bestand, hook after or before the early return', async ({ file, code, expected }) => {
  expect(await hookErrors(file, code)).toStrictEqual(expected);
});
