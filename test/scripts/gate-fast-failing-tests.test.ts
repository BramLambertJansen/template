import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// lesson #957: a red test:unit ends the output with a block `Falende tests:`, so that a tail of the output suffices.
type Result = { script: string; code: number; output: string; seconds: number };

async function run(output: Record<string, string>, red: string[] = ['test:unit']) {
  const run = (script: string): Promise<Result> =>
    Promise.resolve({ script, code: red.includes(script) ? 1 : 0, output: output[script] ?? '', seconds: 0 });
  let text = '';
  const code = await gateFast(Object.keys(output), run, (t: string) => {
    text += t;
  });
  return { code, text, lines: text.replace(/\n$/, '').split('\n') };
}

const fail = (name: string) => ` FAIL  |unit| ${name}`;

describe('gate-fast failing tests (lesson #957)', () => {
  test('lesson #957: a red test:unit ends with the block Failing tests: one line per failing test, deduplicated, in order', async () => {
    const { code, lines } = await run({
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
    expect(lines.slice(-4)).toStrictEqual([
      'Failing tests:',
      'test/a.test.ts > group > name',
      'test/b.test.ts > other',
      'test/c.test.ts > without project marker',
    ]);
  });

  test('lesson #957: the block comes after the ✓/✗ list and the closing line; the existing output above it stays', async () => {
    const { text } = await run({ 'test:unit': `${fail('test/a.test.ts > x')}\n`, lint: 'clean\n' });

    expect(text.indexOf('Failing tests:')).toBeGreaterThan(text.indexOf('✗ gate:fast red: test:unit'));
    expect(text.lastIndexOf('Failing tests:')).toBeGreaterThan(text.indexOf('✓ lint ('));
    expect(text).toContain('── test:unit ──\n');
    expect(text.endsWith('Failing tests:\ntest/a.test.ts > x\n')).toBe(true);
  });

  test('lesson #957: at most 20 lines, then the overflow line "… and <n> more" as the last line', async () => {
    const output = Array.from({ length: 25 }, (_, i) => fail(`test/t.test.ts > case ${String(i)}`)).join('\n');
    const { lines } = await run({ 'test:unit': output });

    const block = lines.slice(lines.lastIndexOf('Failing tests:') + 1);
    expect(block).toHaveLength(21);
    expect(block[0]).toBe('test/t.test.ts > case 0');
    expect(block[19]).toBe('test/t.test.ts > case 19');
    expect(block[20]).toBe('… and 5 more');
  });

  test('lesson #957: exactly 20 failing tests give no overflow line', async () => {
    const output = Array.from({ length: 20 }, (_, i) => fail(`test/t.test.ts > case ${String(i)}`)).join('\n');
    const { text } = await run({ 'test:unit': output });

    expect(text).toContain('Failing tests:');
    expect(text).not.toContain('more');
  });

  test('lesson #957: colored (ANSI) FAIL lines give clean names in the block', async () => {
    const colored = '\u001b[31m FAIL \u001b[39m \u001b[2m|unit|\u001b[22m test/a.test.ts > group > name';
    const { lines } = await run({ 'test:unit': `${colored}\n` });

    expect(lines.slice(-2)).toStrictEqual(['Failing tests:', 'test/a.test.ts > group > name']);
  });

  test('lesson #957: a red test:unit without FAIL lines gets no block', async () => {
    const { code, text } = await run({ 'test:unit': 'Error: vitest crashed\n' });

    expect([code, text.includes('Failing tests:')]).toStrictEqual([1, false]);
  });

  test('lesson #957: a green test:unit with FAIL in the output gets no block', async () => {
    const { code, text } = await run({ 'test:unit': `${fail('test/a.test.ts > x')}\n` }, []);

    expect([code, text.includes('Failing tests:')]).toStrictEqual([0, false]);
  });

  test('lesson #957: another red gate with FAIL lines gets no block', async () => {
    const { text } = await run({ 'test:unit': 'ok\n', lint: `${fail('test/a.test.ts > x')}\n` }, ['lint']);

    expect(text).not.toContain('Failing tests:');
  });
});
