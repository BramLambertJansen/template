import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// tests-naar-vermogen/AC-8: under a green gate, gate:fast shows the output lines that start with `⚠ `, before the list.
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

describe('gate-fast ⚠ lines (AC-8)', () => {
  test('AC-8: a ⚠ line of a green gate is in the output, before the list', async () => {
    const { code, tekst } = await draai({
      'test:unit': `ok\n${WAARSCHUWING}\ndone\n`,
      lint: 'clean\n',
    });

    expect(code).toBe(0);
    expect(tekst.split('\n')).toContain(WAARSCHUWING);
    expect(tekst.indexOf(WAARSCHUWING)).toBeLessThan(tekst.indexOf('✓ test:unit ('));
    expect(tekst).toContain('✓ gate:fast green');
  });

  test('AC-8: only lines that start with ⚠ and a space; the rest of the output stays out', async () => {
    const { tekst } = await draai({
      'test:unit': ['noise', '⚠without-space', '  ⚠ indented', 'text ⚠ middle', '⚠ real warning'].join('\n') + '\n',
    });

    expect(tekst).toContain('⚠ real warning');
    expect(tekst).not.toContain('⚠without-space');
    expect(tekst).not.toContain('indented');
    expect(tekst).not.toContain('middle');
    expect(tekst).not.toContain('noise');
  });

  test('AC-8: a green gate without ⚠ lines shows nothing extra', async () => {
    const { tekst } = await draai({ lint: 'clean\n', 'check:docs': 'ok\n' });

    expect(tekst).not.toContain('⚠');
    expect(tekst.split('\n').filter((r) => r !== '')).toHaveLength(3);
  });

  test('AC-8: each ⚠ line exactly once, in the registry order of the gates', async () => {
    const { tekst } = await draai({ 'test:unit': '⚠ first\n', lint: '⚠ second\n⚠ third\n' });

    expect(tekst.match(/⚠ /g)).toHaveLength(3);
    expect(tekst.indexOf('⚠ first')).toBeLessThan(tekst.indexOf('⚠ second'));
    expect(tekst.indexOf('⚠ second')).toBeLessThan(tekst.indexOf('⚠ third'));
  });

  test('AC-8: with a red gate the red output stays and the ⚠ line of a green gate does not appear twice', async () => {
    const { code, tekst } = await draai({ 'test:unit': '⚠ from green\n', lint: 'ERROR\n' }, ['lint']);

    expect(code).toBe(1);
    expect(tekst).toContain('── lint ──\nERROR\n');
    expect(tekst.match(/⚠ from green/g)).toHaveLength(1);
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
    const { code, tekst } = await draai({ ratchet: `${TREFFER}\nERROR\n` }, ['ratchet']);

    expect(code).toBe(1);
    expect(tekst.split(TREFFER)).toHaveLength(2);
  });
});
