import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, test } from 'vitest';
import { jobs, gateFast, fastGates } from '../../scripts/kit/gate-fast.mjs';

type Result = { script: string; code: number; output: string; seconds: number };

const scripts = fastGates();
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function stub(options: { red?: string[]; delay?: Record<string, number> } = {}) {
  const started: string[] = [];
  const done: string[] = [];
  const running = new Set<string>();
  const concurrent: string[][] = [];
  const run = async (script: string): Promise<Result> => {
    started.push(script);
    running.add(script);
    concurrent.push([...running]);
    await wait(options.delay?.[script] ?? 1);
    running.delete(script);
    done.push(script);
    const red = options.red?.includes(script) ?? false;
    return { script, code: red ? 2 : 0, output: red ? `ERROR-OUT ${script}\n` : `ok ${script}\n`, seconds: 0 };
  };
  return { run, started, done, concurrent };
}

async function run(options: Parameters<typeof stub>[0] = {}) {
  const s = stub(options);
  let text = '';
  const code = await gateFast(scripts, s.run, (t: string) => {
    text += t;
  });
  return { ...s, code, text };
}

describe('gate-fast', () => {
  test('each fast gate runs exactly once', async () => {
    const { started } = await run();

    expect(scripts.length).toBeGreaterThan(2);
    expect([...started].sort()).toStrictEqual([...scripts].sort());
  });

  test('lanes: test:unit and lint each their own lane, the rest in one lane in registry order, nothing lost or doubled', () => {
    const result = jobs(scripts);
    const rest = scripts.filter((script) => script !== 'test:unit' && script !== 'lint');

    expect(result).toContainEqual(['test:unit']);
    expect(result).toContainEqual(['lint']);
    expect(result).toContainEqual(rest);
    expect(result).toHaveLength(3);
    expect([...result.flat()].sort()).toStrictEqual([...scripts].sort());
  });

  test('within the rest lane a gate starts only when the previous one is done', async () => {
    const rest = jobs(scripts).find((job) => job.length > 1) ?? [];
    const { concurrent } = await run();

    expect(rest.length).toBeGreaterThan(1);
    for (const running of concurrent)
      expect(running.filter((script) => rest.includes(script)).length).toBeLessThanOrEqual(1);
  });

  test('the output is in registry order, also when a later gate is done earlier', async () => {
    const last = scripts[scripts.length - 1] ?? '';
    const first = scripts[0] ?? '';
    const { text, done } = await run({ red: scripts, delay: { [first]: 40 } });

    expect(done.indexOf(last)).toBeLessThan(done.indexOf(first));
    const positions = scripts.map((script) => text.indexOf(`ERROR-OUT ${script}`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toStrictEqual([...positions].sort((a, b) => a - b));
  });

  test('exit code 1 when the last gate fails, with its output; 0 when all is green', async () => {
    const last = scripts[scripts.length - 1] ?? '';
    const red = await run({ red: [last] });
    const green = await run();

    expect(red.code).toBe(1);
    expect(red.text).toContain(`ERROR-OUT ${last}`);
    expect(green.code).toBe(0);
    expect(green.text).not.toContain('ERROR-OUT');
  });

  test('a red gate does not stop the others', async () => {
    const first = scripts[0] ?? '';
    const { started, code, text } = await run({ red: [first] });

    expect(code).toBe(1);
    expect([...started].sort()).toStrictEqual([...scripts].sort());
    for (const script of scripts.slice(1)) expect(text).toContain(`✓ ${script}`);
  });

  test('test:unit, lint and a gate from the rest lane run at the same time at some moment', async () => {
    const rest = jobs(scripts).find((job) => job.length > 1) ?? [];
    const delay = Object.fromEntries(scripts.map((script) => [script, 20]));
    const { concurrent } = await run({ delay });

    expect(
      concurrent.some(
        (running) =>
          running.includes('test:unit') && running.includes('lint') && running.some((script) => rest.includes(script)),
      ),
    ).toBe(true);
  });

  test('red output comes before the ✓/✗ list, and the summary last', async () => {
    const red = scripts[1] ?? '';
    const { text } = await run({ red: [red] });

    const output = text.indexOf(`ERROR-OUT ${red}`);
    const list = text.indexOf(`✗ ${red}`);
    const summary = text.lastIndexOf('✗ gate:fast red');
    expect(output).toBeGreaterThanOrEqual(0);
    expect(output).toBeLessThan(text.indexOf(`✓ ${scripts[0] ?? ''}`));
    expect(output).toBeLessThan(list);
    expect(list).toBeLessThan(summary);
    expect(text.trimEnd().endsWith(`gate:fast red: ${red}`)).toBe(true);
  });

  test('as entrypoint (path with a space): each gate called, exit code 1, summary names the red gate', async () => {
    const map = await mkdtemp(join(tmpdir(), 'gate fast '));
    try {
      const red = scripts[1] ?? '';
      const log = join(map, 'calls.log');
      const pnpm = join(map, 'pnpm');
      await writeFile(
        pnpm,
        `#!/bin/sh\necho "$1" >> "$GATE_LOG"\nif [ "$1" = "${red}" ]; then echo "STUB-ERROR $1"; exit 3; fi\necho "ok $1"\n`,
      );
      await chmod(pnpm, 0o755);

      const env = { ...process.env, PATH: `${map}:${process.env.PATH ?? ''}`, GATE_LOG: log };
      const result = { code: 0, stdout: '' };
      try {
        result.stdout = (await promisify(execFile)(process.execPath, ['scripts/kit/gate-fast.mjs'], { env })).stdout;
      } catch (error) {
        if (typeof error !== 'object' || error === null) throw new Error('unexpected error', { cause: error });
        result.code = 'code' in error && typeof error.code === 'number' ? error.code : -1;
        result.stdout = 'stdout' in error && typeof error.stdout === 'string' ? error.stdout : '';
      }
      const called = (await readFile(log, 'utf8')).split('\n').filter(Boolean);

      expect([...called].sort()).toStrictEqual([...scripts].sort());
      expect(result.code).toBe(1);
      expect(result.stdout).toContain(`✗ gate:fast red: ${red}`);
      expect(result.stdout.indexOf('STUB-ERROR')).toBeLessThan(result.stdout.indexOf(`✗ ${red}`));
      expect(result.stdout.indexOf(`✗ ${red}`)).toBeLessThan(result.stdout.lastIndexOf('✗ gate:fast red'));
    } finally {
      await rm(map, { recursive: true, force: true });
    }
  });
});

// Lesson #1000: in the cloud the output is cut off and the cause is at the bottom; hence a header block at the top.
describe('gate-fast header block', () => {
  const FAIL_LINES = (count: number) =>
    Array.from({ length: count }, (_, i) => ` FAIL  |unit| src/a${String(i)}.test.ts > suite > test ${String(i)}`).join(
      '\n',
    );

  async function report(options: { red: string[]; fails?: number; name?: string }) {
    const run = (script: string): Promise<Result> => {
      const red = options.red.includes(script);
      const fails = script === 'test:unit' && red ? `${FAIL_LINES(options.fails ?? 0)}\n` : '';
      return Promise.resolve({
        script,
        code: red ? 2 : 0,
        output: red ? `${fails}ERROR-OUT ${script}\n` : `ok ${script}\n`,
        seconds: 0,
      });
    };
    let text = '';
    const choice = options.name === undefined ? scripts : { scripts, name: options.name };
    const code = await gateFast(choice, run, (t: string) => {
      text += t;
    });
    return { code, text, lines: text.split('\n') };
  }

  test('the header with the ✗ line comes before the first ── output and the summary line stays at the end', async () => {
    const { text, lines } = await report({ red: ['lint'] });
    const heading = '✗ gate:fast red: lint';

    expect(lines[0]).toBe(heading);
    expect(text.indexOf(heading)).toBeLessThan(text.indexOf('── '));
    expect(text.lastIndexOf(heading)).toBeGreaterThan(text.indexOf('── lint ──'));
    expect(text.trimEnd().endsWith(heading)).toBe(true);
  });

  test('red test:unit with FAIL lines: header with ✗ line and Failing tests: before the first ── , end unchanged', async () => {
    const { text, lines } = await report({ red: ['test:unit'], fails: 2 });
    const list = ['src/a0.test.ts > suite > test 0', 'src/a1.test.ts > suite > test 1'];
    const block = `Failing tests:\n${list.join('\n')}\n`;

    expect(lines[0]).toBe('✗ gate:fast red: test:unit');
    expect(lines[1]).toBe('Failing tests:');
    expect(text.startsWith(`✗ gate:fast red: test:unit\n${block}── test:unit ──\n`)).toBe(true);
    expect(text.endsWith(block)).toBe(true);
    expect(text.split('Failing tests:')).toHaveLength(3);
  });

  test('only lint red (no FAIL lines): header with only the ✗ line, no Failing tests: at the top', async () => {
    const { text, lines } = await report({ red: ['lint'] });

    expect(lines[0]).toBe('✗ gate:fast red: lint');
    expect(lines[1]).toBe('── lint ──');
    expect(text.split('Failing tests:')).toHaveLength(1);
  });

  test('red test:unit without FAIL lines: header with only the ✗ line', async () => {
    const { text, lines } = await report({ red: ['test:unit'], fails: 0 });

    expect(lines.slice(0, 2)).toStrictEqual(['✗ gate:fast red: test:unit', '── test:unit ──']);
    expect(text.split('Failing tests:')).toHaveLength(1);
  });

  test('all green: no header block, output is only the ✓ list and the green summary', async () => {
    const { code, text } = await report({ red: [] });
    const expected = `${scripts.map((script) => `✓ ${script} (0.0 s)\n`).join('')}✓ gate:fast green\n`;

    expect(code).toBe(0);
    expect(text).toBe(expected);
  });

  test('a shard name appears literally in the header and at the end', async () => {
    const name = 'gate:fast (test-1)';
    const { text, lines } = await report({ red: ['test:unit'], fails: 1, name });
    const heading = `✗ ${name} red: test:unit`;

    expect(lines[0]).toBe(heading);
    expect(lines[1]).toBe('Failing tests:');
    expect(text.split(heading)).toHaveLength(3);
  });

  test('the header cuts the list off at 20 and names the rest, like the end', async () => {
    const { text, lines } = await report({ red: ['test:unit'], fails: 25 });
    const heading = lines.slice(0, lines.indexOf('── test:unit ──'));

    expect(heading).toHaveLength(1 + 1 + 20 + 1);
    expect(heading[2]).toBe('src/a0.test.ts > suite > test 0');
    expect(heading[21]).toBe('src/a19.test.ts > suite > test 19');
    expect(heading[22]).toBe('… and 5 more');
    expect(text.trimEnd().endsWith(heading.slice(1).join('\n'))).toBe(true);
  });

  test('duplicate FAIL lines appear once in the header', async () => {
    const run = (script: string): Promise<Result> =>
      Promise.resolve({
        script,
        code: script === 'test:unit' ? 1 : 0,
        output: script === 'test:unit' ? ' FAIL  a.test.ts > t\n FAIL  a.test.ts > t\n' : 'ok\n',
        seconds: 0,
      });
    let text = '';
    await gateFast(scripts, run, (t: string) => {
      text += t;
    });

    expect(text.startsWith('✗ gate:fast red: test:unit\nFailing tests:\na.test.ts > t\n── test:unit ──\n')).toBe(true);
  });
});
