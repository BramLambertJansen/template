import { readFileSync } from 'node:fs';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Rail rails/klassen-kit (spec app-thema, part B): the kit (src/core/web/ui and src/web/ui) may not put arbitrary
// values, hex or oklch colours, `!`, `dark:` or fixed `style` values in class strings. Own fixtures, no names from
// the app zone.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

const KIT_PATHS = ['src/core/web/ui/x.tsx', 'src/web/ui/x.tsx'];
const KIT_RULE = 'rails/klassen-kit';

async function messages(filePath: string, code: string, line = KIT_RULE): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === line).map((m) => m.message);
}

// Number of fatal messages (parse or lint crash) for a fixture.
async function fatals(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.fatalErrorCount ?? 0) + (result?.messages ?? []).filter((m) => m.fatal === true).length;
}

type Carrier = 'className' | 'cn' | 'cva-base' | 'cva-variant' | 'cva-compound';

// One class string in each of the three carriers (className, cn(…), CVA recipe) as code.
function withCarrier(carrier: Carrier, classes: string): string {
  switch (carrier) {
    case 'className':
      return `export const x = <div className="${classes}" />;`;
    case 'cn':
      return `export const x = cn('flex', '${classes}');`;
    case 'cva-base':
      return `export const x = cva('${classes}', { variants: { v: { a: 'flex' } } });`;
    case 'cva-variant':
      return `export const x = cva('flex', { variants: { v: { a: '${classes}' } } });`;
    case 'cva-compound':
      return `export const x = cva('flex', { compoundVariants: [{ v: 'a', class: '${classes}' }] });`;
  }
}

const DRAGERS: Carrier[] = ['className', 'cn', 'cva-base', 'cva-variant', 'cva-compound'];
const FORBIDDEN = [
  'w-[13rem]',
  'grid-cols-[16rem_1fr]',
  'bg-[var(--x)]',
  'border-(--x)',
  'text-[#fff]',
  '!mt-0',
  'mt-0!',
  'dark:bg-card',
  'md:w-[13rem]',
  'hover:!mt-0',
];
const PERMITTED = [
  '[&_svg]:size-4',
  'data-[active=true]:bg-accent',
  'aria-[invalid=true]:border-destructive',
  'rounded-button bg-primary flex gap-2',
];

const forbiddenRows = KIT_PATHS.flatMap((path) =>
  DRAGERS.flatMap((carrier) => FORBIDDEN.map((className) => ({ path, carrier, className }))),
);

describe('rails/klassen-kit: forbidden forms (AC-8)', () => {
  test.each(forbiddenRows)(
    'app-thema/AC-8: $className in $carrier ($path) gives one report',
    async ({ path, carrier, className }) => {
      expect(await messages(path, withCarrier(carrier, className))).toHaveLength(1);
    },
  );

  test.each(KIT_PATHS)('app-thema/AC-8: every forbidden token in one string gets its own report (%s)', async (path) => {
    const code = withCarrier('className', 'flex w-[13rem] !mt-0 dark:bg-card text-[#fff] gap-2');

    expect(await messages(path, code)).toHaveLength(4);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: reports in several carriers count separately (%s)', async (path) => {
    const code = `${withCarrier('className', 'w-[13rem]')}\n${withCarrier('cn', '!mt-0')}\n${withCarrier('cva-base', 'dark:bg-card')}`;

    expect(await messages(path, code)).toHaveLength(3);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: template literal and ternary in className are read (%s)', async (path) => {
    const template = 'export const x = <div className={`flex w-[13rem]`} />;';
    const ternary = "export const x = <div className={ok ? 'flex' : 'w-[13rem]'} />;";
    const expression = "export const x = <div className={cn(ok && 'w-[13rem]', 'flex')} />;";

    expect(await messages(path, template)).toHaveLength(1);
    expect(await messages(path, ternary)).toHaveLength(1);
    expect(await messages(path, expression)).toHaveLength(1);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: message names @theme and framework §7 (%s)', async (path) => {
    const [message] = await messages(path, withCarrier('className', 'w-[13rem]'));

    expect(message).toContain('@theme');
    expect(message).toContain('framework §7');
  });

  test.each(KIT_PATHS)('app-thema/AC-8: message names the class it refuses (%s)', async (path) => {
    const [message] = await messages(path, withCarrier('className', 'flex w-[13rem]'));

    expect(message).toContain('with a fixed value (`w-[13rem]`)');
    expect(message).not.toContain('{{');
  });
});

describe('rails/klassen-kit: style (AC-8)', () => {
  const fixed = [
    'export const x = <div style={{ width: 240 }} />;',
    "export const x = <div style={{ width: '240px' }} />;",
    'export const x = <div style={{ width: `240px` }} />;',
    'export const x = <div style={{ width: size, height: 240 }} />;',
  ];
  const computed = [
    'export const x = <div style={{ width: `${String(pct)}%` }} />;',
    'export const x = <div style={{ width: size }} />;',
    'export const x = <div style={{ width: pct * 2, height: `${String(h)}px` }} />;',
  ];

  test.each(fixed.flatMap((code) => KIT_PATHS.map((path) => ({ path, code }))))(
    'app-thema/AC-8: style with a fixed value is reported: $code ($path)',
    async ({ path, code }) => {
      expect(await messages(path, code)).toHaveLength(1);
    },
  );

  test.each(computed.flatMap((code) => KIT_PATHS.map((path) => ({ path, code }))))(
    'app-thema/AC-8: style with only computed values is allowed, provided the rail itself is on: $code ($path)',
    async ({ path, code }) => {
      // Positive baseline: the same fixture with one fixed value added reports exactly that one.
      const withFixed = code.replace('style={{', 'style={{ top: 1,');

      expect(await messages(path, withFixed)).toHaveLength(1);
      expect(await messages(path, code)).toStrictEqual([]);
    },
  );
});

describe('rails/klassen-kit: allowed forms (AC-8)', () => {
  const rows = KIT_PATHS.flatMap((path) =>
    DRAGERS.flatMap((carrier) => PERMITTED.map((className) => ({ path, carrier, className }))),
  );

  test.each(rows)(
    'app-thema/AC-8: $className in $carrier ($path) gives no report',
    async ({ path, carrier, className }) => {
      // Positive baseline: with one forbidden token added the rule reports exactly that token, so the rule runs for this
      // path.
      expect(await messages(path, withCarrier(carrier, `${className} w-[13rem]`))).toHaveLength(1);
      expect(await messages(path, withCarrier(carrier, className))).toStrictEqual([]);
    },
  );
});

describe('rails/klassen-kit: scope in the config (AC-8)', () => {
  test('app-thema/AC-8: test files in the kit are excepted', async () => {
    const code = withCarrier('className', 'w-[13rem]');

    expect(await messages('src/core/web/ui/x.tsx', code)).toHaveLength(1);
    expect(await messages('src/core/web/ui/x.test.tsx', code)).toStrictEqual([]);
    expect(await messages('src/web/ui/x.test.tsx', code)).toStrictEqual([]);
  });

  test('app-thema/AC-8: outside the kit (features/, routes/) rails/klassen-kit does not report', async () => {
    const code = withCarrier('className', 'w-[13rem]');

    expect(await messages('src/web/features/x.tsx', code)).toStrictEqual([]);
    expect(await messages('src/web/routes/x.tsx', code)).toStrictEqual([]);
  });
});

describe('rails/klassen-kit: constants in the same file (AC-8)', () => {
  test.each(KIT_PATHS)('app-thema/AC-8: an object constant read in cn(…) is followed (%s)', async (path) => {
    const code = "const k = { a: 'w-[13rem]' };\nexport const x = <div className={cn('flex', k[v])} />;";

    expect(await messages(path, code)).toHaveLength(1);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: a string constant read in cva(…) is followed (%s)', async (path) => {
    const code = "const k = 'flex w-[13rem]';\nexport const x = cva(k, { variants: {} });";

    expect(await messages(path, code)).toHaveLength(1);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: an allowed constant in a carrier does not report (%s)', async (path) => {
    const base = "const k = { a: 'flex gap-2 w-[13rem]' };\nexport const x = <div className={cn(k[v])} />;";
    const good = "const k = { a: 'flex gap-2' };\nexport const x = <div className={cn(k[v])} />;";

    // Positive baseline: with one forbidden token added the rule reports, so it runs for this path.
    expect(await messages(path, base)).toHaveLength(1);
    expect(await messages(path, good)).toStrictEqual([]);
  });

  test.each(KIT_PATHS)(
    'app-thema/AC-8: a constant that is not read in a carrier does not report (%s)',
    async (path) => {
      const base = "const k = 'w-[13rem]';\nexport const x = <div className={k} />;";
      const unread = "const k = 'w-[13rem]';\nexport const y = k;";

      // Positive baseline: the same k read in className does report.
      expect(await messages(path, base)).toHaveLength(1);
      expect(await messages(path, unread)).toStrictEqual([]);
    },
  );

  test.each(KIT_PATHS)('app-thema/AC-8: a cycle between constants stops and does not crash (%s)', async (path) => {
    const base = "const a = b;\nconst b = 'w-[13rem]';\nexport const x = <div className={cn('flex', a)} />;";
    const circle = "const a = b;\nconst b = a;\nexport const x = <div className={cn('flex', a)} />;";

    // Positive baseline: without a cycle the rule follows a to b and reports exactly once.
    expect(await messages(path, base)).toHaveLength(1);
    expect(await fatals(path, base)).toBe(0);
    expect(await messages(path, circle)).toStrictEqual([]);
    expect(await fatals(path, circle)).toBe(0);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: a self-referencing constant stops and does not crash (%s)', async (path) => {
    const base = "const k = [k, 'w-[13rem]'];\nexport const x = cn(k);";
    const self = "const k = [k, 'flex'];\nexport const x = cn(k);";

    // Positive baseline: the same self-reference with a forbidden token does report, so the rule runs and stops.
    expect(await messages(path, base)).toHaveLength(1);
    expect(await fatals(path, base)).toBe(0);
    expect(await messages(path, self)).toStrictEqual([]);
    expect(await fatals(path, self)).toBe(0);
  });

  test.each(KIT_PATHS)('app-thema/AC-8: a constant that is read in several places reports once (%s)', async (path) => {
    const code =
      "const k = 'w-[13rem]';\nexport const x = <div className={k} />;\nexport const y = cn(k);\nexport const z = cva(k, { variants: {} });";

    expect(await messages(path, code)).toHaveLength(1);
  });
});

describe('rails/klassen-kit: the kit itself (AC-9)', () => {
  function suppressionList(): Record<string, Record<string, { count: number }>> {
    try {
      const parsed: unknown = JSON.parse(readFileSync('eslint-suppressions.json', 'utf8'));
      return typeof parsed === 'object' && parsed !== null ? Object.fromEntries(Object.entries(parsed)) : {};
    } catch {
      return {};
    }
  }

  test('app-thema/AC-9: the rule is active for src/core/web/ui and src/web/ui', async () => {
    for (const path of KIT_PATHS) {
      expect(await messages(path, withCarrier('className', 'w-[13rem]'))).toHaveLength(1);
    }
  });

  test('app-thema/AC-9: zero reports in the kit, or a suppression for rails/klassen-kit per file', async () => {
    const results = await eslint.lintFiles(['src/core/web/ui/**/*.{ts,tsx}', 'src/web/ui/**/*.{ts,tsx}']);
    const suppressions = suppressionList();
    const uncovered = results.flatMap((r) => {
      const count = r.messages.filter((m) => m.ruleId === KIT_RULE).length;
      const relative = r.filePath.slice(process.cwd().length + 1);
      const permitted = suppressions[relative]?.[KIT_RULE]?.count ?? 0;
      return count > permitted ? [`${relative}: ${String(count)} reports, ${String(permitted)} suppressed`] : [];
    });

    expect(results.length).toBeGreaterThan(0);
    expect(uncovered).toStrictEqual([]);
  }, 120_000);
});

describe('rails/klassen stays unchanged (AC-10)', () => {
  const FEATURE_PATHS = ['src/web/features/x.tsx', 'src/web/routes/x.tsx'];

  test.each(FEATURE_PATHS)('app-thema/AC-10: layout classes give no report from rails/klassen (%s)', async (path) => {
    const good = 'export const x = <div className="flex gap-4 p-4 w-full" />;';
    const error = 'export const x = <div className="text-sm" />;';

    // Positive baseline: a wrong case does report, so the rule runs for this path.
    expect(await messages(path, error, 'rails/klassen')).toHaveLength(1);
    expect(await messages(path, good, 'rails/klassen')).toStrictEqual([]);
  });

  test.each(FEATURE_PATHS)('app-thema/AC-10: text-sm, style and a non-string className report (%s)', async (path) => {
    expect(await messages(path, 'export const x = <div className="text-sm" />;', 'rails/klassen')).toHaveLength(1);
    expect(await messages(path, 'export const x = <div style={{}} />;', 'rails/klassen')).toHaveLength(1);
    expect(await messages(path, 'export const x = <div className={cls} />;', 'rails/klassen')).toHaveLength(1);
  });

  test.each(FEATURE_PATHS)(
    'app-thema/AC-10: rails/klassen-kit does not fire in features/ and routes/ (%s)',
    async (path) => {
      const code = 'export const x = <div className="w-[13rem] text-sm" style={{ width: 240 }} />;';

      expect(await messages(path, code, 'rails/klassen')).not.toHaveLength(0);
      expect(await messages(path, code)).toStrictEqual([]);
    },
  );

  test.each(KIT_PATHS)('app-thema/AC-10: rails/klassen does not fire in the kit (%s)', async (path) => {
    const code = 'export const x = <div className="text-sm" style={{}} />;';

    expect(await messages('src/web/features/x.tsx', code, 'rails/klassen')).not.toHaveLength(0);
    expect(await messages(path, code, 'rails/klassen')).toStrictEqual([]);
  });
});
