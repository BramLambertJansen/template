import { readFileSync } from 'node:fs';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Rail rails/classes (docs/specs/klassenrail.md): the message and the current code. The fixtures per forbidden form
// are in test/rails/eslint.test.ts.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

async function classesMessages(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === 'rails/classes').map((m) => m.message);
}

describe('rails/classes', () => {
  // klassenrail/AC-10: the message points to the component search and framework §7.
  test('klassenrail/AC-10: message names the component search and framework §7', async () => {
    const messages = await classesMessages('src/web/features/x.tsx', 'export const x = <div className="text-sm" />;');

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('node scripts/kit/code-map.mjs --components <words>');
    expect(messages[0]).toContain('framework §7');
  });

  test('klassenrail/AC-10: message is literally the one from the spec', async () => {
    const messages = await classesMessages('src/web/routes/x.tsx', 'export const x = <div style={{}} />;');

    expect(messages).toStrictEqual([
      'In features/ and routes/ only layout classes as a plain string (flex, grid, gap, padding, width); colour, ' +
        'typography, border, shadow, arbitrary values, `!`, `dark:` and `style` come from components. Use `Text`, ' +
        "`Heading`, `Stack` or `Inline` from '#web/ui/…' (list: `node scripts/kit/code-map.mjs --components <words>`). If " +
        // CHANGED (spec design-skill): no longer "propose a variant".
        'none fits, make one with the skill `new-component` (framework §7).',
    ]);
  });

  // Spec account-module: the screens of the account module in core follow the rule of features/.
  test.each(['text-sm', 'bg-primary', 'text-red-500'])(
    'account-module/AC-7: a colour class in src/core/web/account is refused as in features/: %s',
    async (cls) => {
      const code = `export const x = <div className="${cls}" />;`;
      const inFeatures = await classesMessages('src/web/features/x.tsx', code);

      expect(inFeatures).toHaveLength(1);
      expect(await classesMessages('src/core/web/account/accounts/x.tsx', code)).toStrictEqual(inFeatures);
    },
  );

  // klassenrail/AC-9: the rail is in the config and the current code gets no suppression for rails/klassen.
  test('klassenrail/AC-9: no suppression for rails/classes in eslint-suppressions.json', () => {
    let suppressions = '{}';
    try {
      suppressions = readFileSync('eslint-suppressions.json', 'utf8');
    } catch {
      // Without a file there are no suppressions.
    }

    expect(suppressions).not.toContain('rails/classes');
  });

  test('klassenrail/AC-9: current features/ and routes/ without a report from rails/classes', async () => {
    const results = await eslint.lintFiles(['src/web/features/**/*.{ts,tsx}', 'src/web/routes/**/*.{ts,tsx}']);
    const breaches = results.flatMap((r) =>
      r.messages.filter((m) => m.ruleId === 'rails/classes').map((m) => `${r.filePath}:${String(m.line)}`),
    );

    expect(results.length).toBeGreaterThan(0);
    expect(breaches).toStrictEqual([]);
  }, 60_000);
});
