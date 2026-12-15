import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// lesson #957: a red test:unit ends the output with a block `Falende tests:`, so that a tail of the output suffices.
type Uitslag = { script: string; code: number; output: string; seconds: number };

async function draai(uitvoer: Record<string, string>, rood: string[] = ['test:unit']) {
  const run = (script: string): Promise<Uitslag> =>
    Promise.resolve({ script, code: rood.includes(script) ? 1 : 0, output: uitvoer[script] ?? '', seconds: 0 });
  let tekst = '';
  const code = await gateFast(Object.keys(uitvoer), run, (t: string) => {
    tekst += t;
  });
  return { code, tekst, regels: tekst.replace(/\n$/, '').split('\n') };
}

const fail = (naam: string) => ` FAIL  |unit| ${naam}`;

describe('gate-fast failing tests (lesson #957)', () => {
  test('lesson #957: a red test:unit ends with the block Failing tests: one line per failing test, deduplicated, in order', async () => {
    const { code, regels } = await draai({
      'test:unit': [
        fail('test/a.test.ts > group > name'),
        'AssertionError: expected 1 to be 2',
        fail('test/b.test.ts > other'),
        fail('test/a.test.ts > group > name'),
        '  FAIL  test/c.test.ts > without project marker',
        'Test Files  3 failed',
      ].join('\n'),
    });

    expect(code).toBe(1);
    expect(regels.slice(-4)).toStrictEqual([
      'Failing tests:',
      'test/a.test.ts > group > name',
      'test/b.test.ts > other',
      'test/c.test.ts > without project marker',
    ]);
  });

  test('lesson #957: the block comes after the ✓/✗ list and the closing line; the existing output above it stays', async () => {
    const { tekst } = await draai({ 'test:unit': `${fail('test/a.test.ts > x')}\n`, lint: 'clean\n' });

    expect(tekst.indexOf('Failing tests:')).toBeGreaterThan(tekst.indexOf('✗ gate:fast red: test:unit'));
    expect(tekst.lastIndexOf('Failing tests:')).toBeGreaterThan(tekst.indexOf('✓ lint ('));
    expect(tekst).toContain('── test:unit ──\n');
    expect(tekst.endsWith('Failing tests:\ntest/a.test.ts > x\n')).toBe(true);
  });

  test('lesson #957: at most 20 lines, then the overflow line "… en <n> meer" as the last line', async () => {
    const uitvoer = Array.from({ length: 25 }, (_, i) => fail(`test/t.test.ts > case ${String(i)}`)).join('\n');
    const { regels } = await draai({ 'test:unit': uitvoer });

    const blok = regels.slice(regels.lastIndexOf('Failing tests:') + 1);
    expect(blok).toHaveLength(21);
    expect(blok[0]).toBe('test/t.test.ts > case 0');
    expect(blok[19]).toBe('test/t.test.ts > case 19');
    expect(blok[20]).toBe('… en 5 meer');
  });

  test('lesson #957: exactly 20 failing tests give no overflow line', async () => {
    const uitvoer = Array.from({ length: 20 }, (_, i) => fail(`test/t.test.ts > case ${String(i)}`)).join('\n');
    const { tekst } = await draai({ 'test:unit': uitvoer });

    expect(tekst).toContain('Failing tests:');
    expect(tekst).not.toContain('meer');
  });

  test('lesson #957: colored (ANSI) FAIL lines give clean names in the block', async () => {
    const gekleurd = '\u001b[31m FAIL \u001b[39m \u001b[2m|unit|\u001b[22m test/a.test.ts > group > name';
    const { regels } = await draai({ 'test:unit': `${gekleurd}\n` });

    expect(regels.slice(-2)).toStrictEqual(['Failing tests:', 'test/a.test.ts > group > name']);
  });

  test('lesson #957: a red test:unit without FAIL lines gets no block', async () => {
    const { code, tekst } = await draai({ 'test:unit': 'Error: vitest crashed\n' });

    expect([code, tekst.includes('Failing tests:')]).toStrictEqual([1, false]);
  });

  test('lesson #957: a green test:unit with FAIL in the output gets no block', async () => {
    const { code, tekst } = await draai({ 'test:unit': `${fail('test/a.test.ts > x')}\n` }, []);

    expect([code, tekst.includes('Failing tests:')]).toStrictEqual([0, false]);
  });

  test('lesson #957: another red gate with FAIL lines gets no block', async () => {
    const { tekst } = await draai({ 'test:unit': 'ok\n', lint: `${fail('test/a.test.ts > x')}\n` }, ['lint']);

    expect(tekst).not.toContain('Failing tests:');
  });
});
