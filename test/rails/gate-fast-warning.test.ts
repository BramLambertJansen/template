import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// tests-naar-vermogen/AC-8: under a green gate, gate:fast shows the output lines that start with `⚠ `, before the list.
type Result = { script: string; code: number; output: string; seconds: number };

const WARNING =
  '⚠ skipped: 3 tests, because the cage cannot start here (✗ cage: x); they run in CI, where skipping is red (ADR 0088)';

async function run(output: Record<string, string>, red: string[] = []) {
  const scripts = Object.keys(output);
  const run = (script: string): Promise<Result> =>
    Promise.resolve({ script, code: red.includes(script) ? 1 : 0, output: output[script] ?? '', seconds: 0 });
  let text = '';
  const code = await gateFast(scripts, run, (t: string) => {
    text += t;
  });
  return { code, text };
}

describe('gate-fast ⚠ lines (AC-8)', () => {
  test('AC-8: a ⚠ line of a green gate is in the output, before the list', async () => {
    const { code, text } = await run({
      'test:unit': `ok\n${WARNING}\ndone\n`,
      lint: 'clean\n',
    });

    expect(code).toBe(0);
    expect(text.split('\n')).toContain(WARNING);
    expect(text.indexOf(WARNING)).toBeLessThan(text.indexOf('✓ test:unit ('));
    expect(text).toContain('✓ gate:fast green');
  });

  test('AC-8: only lines that start with ⚠ and a space; the rest of the output stays out', async () => {
    const { text } = await run({
      'test:unit': ['noise', '⚠without-space', '  ⚠ indented', 'text ⚠ middle', '⚠ real warning'].join('\n') + '\n',
    });

    expect(text).toContain('⚠ real warning');
    expect(text).not.toContain('⚠without-space');
    expect(text).not.toContain('indented');
    expect(text).not.toContain('middle');
    expect(text).not.toContain('noise');
  });

  test('AC-8: a green gate without ⚠ lines shows nothing extra', async () => {
    const { text } = await run({ lint: 'clean\n', 'check:docs': 'ok\n' });

    expect(text).not.toContain('⚠');
    expect(text.split('\n').filter((r) => r !== '')).toHaveLength(3);
  });

  test('AC-8: each ⚠ line exactly once, in the registry order of the gates', async () => {
    const { text } = await run({ 'test:unit': '⚠ first\n', lint: '⚠ second\n⚠ third\n' });

    expect(text.match(/⚠ /g)).toHaveLength(3);
    expect(text.indexOf('⚠ first')).toBeLessThan(text.indexOf('⚠ second'));
    expect(text.indexOf('⚠ second')).toBeLessThan(text.indexOf('⚠ third'));
  });

  test('AC-8: with a red gate the red output stays and the ⚠ line of a green gate does not appear twice', async () => {
    const { code, text } = await run({ 'test:unit': '⚠ from green\n', lint: 'ERROR\n' }, ['lint']);

    expect(code).toBe(1);
    expect(text).toContain('── lint ──\nERROR\n');
    expect(text.match(/⚠ from green/g)).toHaveLength(1);
  });
});

// CHANGED (spec schaduwmodus-weg, owner approval 2026-12-20): the schaduwmodus/AC-21 cases are gone with shadow mode; a
// green gate no longer passes `schaduw: ` lines through.
describe('gate-fast without shadow hits (schaduwmodus-weg/AC-3)', () => {
  test('schaduwmodus-weg/AC-3: a "schaduw: " line of a green ratchet is not shown; the ⚠ lines still are', async () => {
    const { code, text } = await run({
      ratchet: 'ok\nschaduw: check-language: src/web: +1\n',
      'test:unit': `${WARNING}\n`,
    });

    expect(code).toBe(0);
    expect(text).not.toContain('schaduw: ');
    expect(text.split('\n')).toContain(WARNING);
  });
});
