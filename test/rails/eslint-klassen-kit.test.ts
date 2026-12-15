import { readFileSync } from 'node:fs';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Rail rails/klassen-kit (spec app-thema, part B): the kit (src/core/web/ui and src/web/ui) may not put arbitrary
// values, hex or oklch colours, `!`, `dark:` or fixed `style` values in class strings. Own fixtures, no names from
// the app zone.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

const KIT_PADEN = ['src/core/web/ui/x.tsx', 'src/web/ui/x.tsx'];
const KIT_REGEL = 'rails/klassen-kit';

async function meldingen(filePath: string, code: string, regel = KIT_REGEL): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === regel).map((m) => m.message);
}

// Number of fatal messages (parse or lint crash) for a fixture.
async function fatalen(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.fatalErrorCount ?? 0) + (result?.messages ?? []).filter((m) => m.fatal === true).length;
}

type Drager = 'className' | 'cn' | 'cva-base' | 'cva-variant' | 'cva-compound';

// One class string in each of the three carriers (className, cn(…), CVA recipe) as code.
function metDrager(drager: Drager, klassen: string): string {
  switch (drager) {
    case 'className':
      return `export const x = <div className="${klassen}" />;`;
    case 'cn':
      return `export const x = cn('flex', '${klassen}');`;
    case 'cva-base':
      return `export const x = cva('${klassen}', { variants: { v: { a: 'flex' } } });`;
    case 'cva-variant':
      return `export const x = cva('flex', { variants: { v: { a: '${klassen}' } } });`;
    case 'cva-compound':
      return `export const x = cva('flex', { compoundVariants: [{ v: 'a', class: '${klassen}' }] });`;
  }
}

const DRAGERS: Drager[] = ['className', 'cn', 'cva-base', 'cva-variant', 'cva-compound'];
const VERBODEN = [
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
const TOEGESTAAN = [
  '[&_svg]:size-4',
  'data-[active=true]:bg-accent',
  'aria-[invalid=true]:border-destructive',
  'rounded-button bg-primary flex gap-2',
];

const verbodenRijen = KIT_PADEN.flatMap((pad) =>
  DRAGERS.flatMap((drager) => VERBODEN.map((klasse) => ({ pad, drager, klasse }))),
);

describe('rails/klassen-kit: forbidden forms (AC-8)', () => {
  test.each(verbodenRijen)(
    'app-thema/AC-8: $klasse in $drager ($pad) gives one report',
    async ({ pad, drager, klasse }) => {
      expect(await meldingen(pad, metDrager(drager, klasse))).toHaveLength(1);
    },
  );

  test.each(KIT_PADEN)('app-thema/AC-8: every forbidden token in one string gets its own report (%s)', async (pad) => {
    const code = metDrager('className', 'flex w-[13rem] !mt-0 dark:bg-card text-[#fff] gap-2');

    expect(await meldingen(pad, code)).toHaveLength(4);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: reports in several carriers count separately (%s)', async (pad) => {
    const code = `${metDrager('className', 'w-[13rem]')}\n${metDrager('cn', '!mt-0')}\n${metDrager('cva-base', 'dark:bg-card')}`;

    expect(await meldingen(pad, code)).toHaveLength(3);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: template literal and ternary in className are read (%s)', async (pad) => {
    const sjabloon = 'export const x = <div className={`flex w-[13rem]`} />;';
    const ternary = "export const x = <div className={ok ? 'flex' : 'w-[13rem]'} />;";
    const expressie = "export const x = <div className={cn(ok && 'w-[13rem]', 'flex')} />;";

    expect(await meldingen(pad, sjabloon)).toHaveLength(1);
    expect(await meldingen(pad, ternary)).toHaveLength(1);
    expect(await meldingen(pad, expressie)).toHaveLength(1);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: message names @theme and framework §7 (%s)', async (pad) => {
    const [melding] = await meldingen(pad, metDrager('className', 'w-[13rem]'));

    expect(melding).toContain('@theme');
    expect(melding).toContain('framework §7');
  });
});

describe('rails/klassen-kit: style (AC-8)', () => {
  const vast = [
    'export const x = <div style={{ width: 240 }} />;',
    "export const x = <div style={{ width: '240px' }} />;",
    'export const x = <div style={{ width: `240px` }} />;',
    'export const x = <div style={{ width: size, height: 240 }} />;',
  ];
  const berekend = [
    'export const x = <div style={{ width: `${String(pct)}%` }} />;',
    'export const x = <div style={{ width: size }} />;',
    'export const x = <div style={{ width: pct * 2, height: `${String(h)}px` }} />;',
  ];

  test.each(vast.flatMap((code) => KIT_PADEN.map((pad) => ({ pad, code }))))(
    'app-thema/AC-8: style with a fixed value is reported: $code ($pad)',
    async ({ pad, code }) => {
      expect(await meldingen(pad, code)).toHaveLength(1);
    },
  );

  test.each(berekend.flatMap((code) => KIT_PADEN.map((pad) => ({ pad, code }))))(
    'app-thema/AC-8: style with only computed values is allowed, provided the rail itself is on: $code ($pad)',
    async ({ pad, code }) => {
      // Positive baseline: the same fixture with one fixed value added reports exactly that one.
      const metVast = code.replace('style={{', 'style={{ top: 1,');

      expect(await meldingen(pad, metVast)).toHaveLength(1);
      expect(await meldingen(pad, code)).toStrictEqual([]);
    },
  );
});

describe('rails/klassen-kit: allowed forms (AC-8)', () => {
  const rijen = KIT_PADEN.flatMap((pad) =>
    DRAGERS.flatMap((drager) => TOEGESTAAN.map((klasse) => ({ pad, drager, klasse }))),
  );

  test.each(rijen)('app-thema/AC-8: $klasse in $drager ($pad) gives no report', async ({ pad, drager, klasse }) => {
    // Positive baseline: with one forbidden token added the rule reports exactly that token, so the rule runs for this
    // path.
    expect(await meldingen(pad, metDrager(drager, `${klasse} w-[13rem]`))).toHaveLength(1);
    expect(await meldingen(pad, metDrager(drager, klasse))).toStrictEqual([]);
  });
});

describe('rails/klassen-kit: scope in the config (AC-8)', () => {
  test('app-thema/AC-8: test files in the kit are excepted', async () => {
    const code = metDrager('className', 'w-[13rem]');

    expect(await meldingen('src/core/web/ui/x.tsx', code)).toHaveLength(1);
    expect(await meldingen('src/core/web/ui/x.test.tsx', code)).toStrictEqual([]);
    expect(await meldingen('src/web/ui/x.test.tsx', code)).toStrictEqual([]);
  });

  test('app-thema/AC-8: outside the kit (features/, routes/) rails/klassen-kit does not report', async () => {
    const code = metDrager('className', 'w-[13rem]');

    expect(await meldingen('src/web/features/x.tsx', code)).toStrictEqual([]);
    expect(await meldingen('src/web/routes/x.tsx', code)).toStrictEqual([]);
  });
});

describe('rails/klassen-kit: constants in the same file (AC-8)', () => {
  test.each(KIT_PADEN)('app-thema/AC-8: an object constant read in cn(…) is followed (%s)', async (pad) => {
    const code = "const k = { a: 'w-[13rem]' };\nexport const x = <div className={cn('flex', k[v])} />;";

    expect(await meldingen(pad, code)).toHaveLength(1);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: a string constant read in cva(…) is followed (%s)', async (pad) => {
    const code = "const k = 'flex w-[13rem]';\nexport const x = cva(k, { variants: {} });";

    expect(await meldingen(pad, code)).toHaveLength(1);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: an allowed constant in a carrier does not report (%s)', async (pad) => {
    const basis = "const k = { a: 'flex gap-2 w-[13rem]' };\nexport const x = <div className={cn(k[v])} />;";
    const goed = "const k = { a: 'flex gap-2' };\nexport const x = <div className={cn(k[v])} />;";

    // Positive baseline: with one forbidden token added the rule reports, so it runs for this path.
    expect(await meldingen(pad, basis)).toHaveLength(1);
    expect(await meldingen(pad, goed)).toStrictEqual([]);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: a constant that is not read in a carrier does not report (%s)', async (pad) => {
    const basis = "const k = 'w-[13rem]';\nexport const x = <div className={k} />;";
    const ongelezen = "const k = 'w-[13rem]';\nexport const y = k;";

    // Positive baseline: the same k read in className does report.
    expect(await meldingen(pad, basis)).toHaveLength(1);
    expect(await meldingen(pad, ongelezen)).toStrictEqual([]);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: a cycle between constants stops and does not crash (%s)', async (pad) => {
    const basis = "const a = b;\nconst b = 'w-[13rem]';\nexport const x = <div className={cn('flex', a)} />;";
    const kring = "const a = b;\nconst b = a;\nexport const x = <div className={cn('flex', a)} />;";

    // Positive baseline: without a cycle the rule follows a to b and reports exactly once.
    expect(await meldingen(pad, basis)).toHaveLength(1);
    expect(await fatalen(pad, basis)).toBe(0);
    expect(await meldingen(pad, kring)).toStrictEqual([]);
    expect(await fatalen(pad, kring)).toBe(0);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: a self-referencing constant stops and does not crash (%s)', async (pad) => {
    const basis = "const k = [k, 'w-[13rem]'];\nexport const x = cn(k);";
    const zelf = "const k = [k, 'flex'];\nexport const x = cn(k);";

    // Positive baseline: the same self-reference with a forbidden token does report, so the rule runs and stops.
    expect(await meldingen(pad, basis)).toHaveLength(1);
    expect(await fatalen(pad, basis)).toBe(0);
    expect(await meldingen(pad, zelf)).toStrictEqual([]);
    expect(await fatalen(pad, zelf)).toBe(0);
  });

  test.each(KIT_PADEN)('app-thema/AC-8: a constant that is read in several places reports once (%s)', async (pad) => {
    const code =
      "const k = 'w-[13rem]';\nexport const x = <div className={k} />;\nexport const y = cn(k);\nexport const z = cva(k, { variants: {} });";

    expect(await meldingen(pad, code)).toHaveLength(1);
  });
});

describe('rails/klassen-kit: the kit itself (AC-9)', () => {
  function onderdrukkingen(): Record<string, Record<string, { count: number }>> {
    try {
      const gelezen: unknown = JSON.parse(readFileSync('eslint-suppressions.json', 'utf8'));
      return typeof gelezen === 'object' && gelezen !== null ? Object.fromEntries(Object.entries(gelezen)) : {};
    } catch {
      return {};
    }
  }

  test('app-thema/AC-9: the rule is active for src/core/web/ui and src/web/ui', async () => {
    for (const pad of KIT_PADEN) {
      expect(await meldingen(pad, metDrager('className', 'w-[13rem]'))).toHaveLength(1);
    }
  });

  test('app-thema/AC-9: zero reports in the kit, or a suppression for rails/klassen-kit per file', async () => {
    const results = await eslint.lintFiles(['src/core/web/ui/**/*.{ts,tsx}', 'src/web/ui/**/*.{ts,tsx}']);
    const suppressions = onderdrukkingen();
    const onbedekt = results.flatMap((r) => {
      const aantal = r.messages.filter((m) => m.ruleId === KIT_REGEL).length;
      const relatief = r.filePath.slice(process.cwd().length + 1);
      const toegestaan = suppressions[relatief]?.[KIT_REGEL]?.count ?? 0;
      return aantal > toegestaan ? [`${relatief}: ${String(aantal)} reports, ${String(toegestaan)} suppressed`] : [];
    });

    expect(results.length).toBeGreaterThan(0);
    expect(onbedekt).toStrictEqual([]);
  }, 120_000);
});

describe('rails/klassen stays unchanged (AC-10)', () => {
  const FEATURE_PADEN = ['src/web/features/x.tsx', 'src/web/routes/x.tsx'];

  test.each(FEATURE_PADEN)('app-thema/AC-10: layout classes give no report from rails/klassen (%s)', async (pad) => {
    const goed = 'export const x = <div className="flex gap-4 p-4 w-full" />;';
    const fout = 'export const x = <div className="text-sm" />;';

    // Positive baseline: a wrong case does report, so the rule runs for this path.
    expect(await meldingen(pad, fout, 'rails/klassen')).toHaveLength(1);
    expect(await meldingen(pad, goed, 'rails/klassen')).toStrictEqual([]);
  });

  test.each(FEATURE_PADEN)('app-thema/AC-10: text-sm, style and a non-string className report (%s)', async (pad) => {
    expect(await meldingen(pad, 'export const x = <div className="text-sm" />;', 'rails/klassen')).toHaveLength(1);
    expect(await meldingen(pad, 'export const x = <div style={{}} />;', 'rails/klassen')).toHaveLength(1);
    expect(await meldingen(pad, 'export const x = <div className={cls} />;', 'rails/klassen')).toHaveLength(1);
  });

  test.each(FEATURE_PADEN)(
    'app-thema/AC-10: rails/klassen-kit does not fire in features/ and routes/ (%s)',
    async (pad) => {
      const code = 'export const x = <div className="w-[13rem] text-sm" style={{ width: 240 }} />;';

      expect(await meldingen(pad, code, 'rails/klassen')).not.toHaveLength(0);
      expect(await meldingen(pad, code)).toStrictEqual([]);
    },
  );

  test.each(KIT_PADEN)('app-thema/AC-10: rails/klassen does not fire in the kit (%s)', async (pad) => {
    const code = 'export const x = <div className="text-sm" style={{}} />;';

    expect(await meldingen('src/web/features/x.tsx', code, 'rails/klassen')).not.toHaveLength(0);
    expect(await meldingen(pad, code, 'rails/klassen')).toStrictEqual([]);
  });
});
