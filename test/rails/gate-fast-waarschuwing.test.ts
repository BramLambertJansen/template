import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// tests-naar-vermogen/AC-8: gate:fast toont onder een groene gate de uitvoerregels die met `⚠ ` beginnen, vóór de lijst.
// The `schaduw: ` part of AC-8: see the AC-21 describe below.
type Uitslag = { script: string; code: number; output: string; seconds: number };

const WAARSCHUWING =
  '⚠ overgeslagen: 3 tests, want de kooi kan hier niet starten (✗ kooi: x); ze draaien in CI, waar overslaan rood is (ADR 0088)';

async function draai(uitvoer: Record<string, string>, rood: string[] = []) {
  const scripts = Object.keys(uitvoer);
  const run = (script: string): Promise<Uitslag> =>
    Promise.resolve({ script, code: rood.includes(script) ? 1 : 0, output: uitvoer[script] ?? '', seconds: 0 });
  let tekst = '';
  const code = await gateFast(scripts, run, (t: string) => {
    tekst += t;
  });
  return { code, tekst };
}

describe('gate-fast ⚠-regels (AC-8)', () => {
  test('AC-8: een ⚠-regel van een groene gate staat in de uitvoer, vóór de lijst', async () => {
    const { code, tekst } = await draai({
      'test:unit': `ok\n${WAARSCHUWING}\nklaar\n`,
      lint: 'schoon\n',
    });

    expect(code).toBe(0);
    expect(tekst.split('\n')).toContain(WAARSCHUWING);
    expect(tekst.indexOf(WAARSCHUWING)).toBeLessThan(tekst.indexOf('✓ test:unit ('));
    expect(tekst).toContain('✓ gate:fast groen');
  });

  test('AC-8: alleen regels die met ⚠ en een spatie beginnen; de rest van de uitvoer blijft weg', async () => {
    const { tekst } = await draai({
      'test:unit':
        ['ruis', '⚠zonder-spatie', '  ⚠ ingesprongen', 'tekst ⚠ midden', '⚠ echte waarschuwing'].join('\n') + '\n',
    });

    expect(tekst).toContain('⚠ echte waarschuwing');
    expect(tekst).not.toContain('⚠zonder-spatie');
    expect(tekst).not.toContain('ingesprongen');
    expect(tekst).not.toContain('midden');
    expect(tekst).not.toContain('ruis');
  });

  test('AC-8: een groene gate zonder ⚠-regels toont niets extra', async () => {
    const { tekst } = await draai({ lint: 'schoon\n', 'check:docs': 'ok\n' });

    expect(tekst).not.toContain('⚠');
    expect(tekst.split('\n').filter((r) => r !== '')).toHaveLength(3);
  });

  test('AC-8: elke ⚠-regel precies één keer, in registervolgorde van de gates', async () => {
    const { tekst } = await draai({ 'test:unit': '⚠ eerste\n', lint: '⚠ tweede\n⚠ derde\n' });

    expect(tekst.match(/⚠ /g)).toHaveLength(3);
    expect(tekst.indexOf('⚠ eerste')).toBeLessThan(tekst.indexOf('⚠ tweede'));
    expect(tekst.indexOf('⚠ tweede')).toBeLessThan(tekst.indexOf('⚠ derde'));
  });

  test('AC-8: bij een rode gate blijft de rode uitvoer staan en komt de ⚠-regel van een groene gate er niet dubbel in', async () => {
    const { code, tekst } = await draai({ 'test:unit': '⚠ van groen\n', lint: 'FOUT\n' }, ['lint']);

    expect(code).toBe(1);
    expect(tekst).toContain('── lint ──\nFOUT\n');
    expect(tekst.match(/⚠ van groen/g)).toHaveLength(1);
  });
});

// schaduwmodus/AC-21: the ratchet reports shadow hits as `schaduw: <naam>: <treffer>` and stays green on them (ADR 0106
// point 4); gate:fast passes those lines through, so the CI log read by agents and `pnpm pr:verify` holds them.
const TREFFER = 'schaduw: check-language: src/web: +1 (Dutch units in changed files)';

describe('gate-fast shadow hits (schaduwmodus/AC-21)', () => {
  test('schaduwmodus/AC-21: a shadow hit of a green ratchet is in the output, before the list, and the gate stays green', async () => {
    const { code, tekst } = await draai({ ratchet: `ok\n${TREFFER}\n`, lint: 'clean\n' });

    expect(code).toBe(0);
    expect(tekst.split('\n')).toContain(TREFFER);
    expect(tekst.indexOf(TREFFER)).toBeLessThan(tekst.indexOf('✓ ratchet ('));
  });

  test('schaduwmodus/AC-21: only lines that start with "schaduw: "; other notices of a green gate stay out', async () => {
    const { tekst } = await draai({
      ratchet: [
        'schaduw-termijn: check-language ends 2026-12-17',
        '  schaduw: indented',
        'text schaduw: middle',
        'check-docs: other notice',
        TREFFER,
      ].join('\n'),
    });

    expect(tekst.split(TREFFER)).toHaveLength(2);
    expect(tekst).not.toContain('ends 2026-12-17');
    expect(tekst).not.toContain('indented');
    expect(tekst).not.toContain('middle');
    expect(tekst).not.toContain('other notice');
  });

  test('schaduwmodus/AC-21: a red ratchet shows its own output once, the hit included', async () => {
    const { code, tekst } = await draai({ ratchet: `${TREFFER}\nFOUT\n` }, ['ratchet']);

    expect(code).toBe(1);
    expect(tekst.split(TREFFER)).toHaveLength(2);
  });
});
