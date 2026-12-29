import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec rolhek-weigerroute AC-5 to AC-7: the tester stop blocks only on errors in files that the tester may write.
const ROOT = '/repo';
const TEST_PATHS = readTestPaths();

function readTestPaths(): string[] {
  const raw: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
  const list: unknown =
    typeof raw === 'object' && raw !== null
      ? Object.entries(raw).find(([name]) => name === 'testpaden')?.[1]
      : undefined;
  if (!Array.isArray(list)) throw new Error('testpaden is missing in .claude/gates.json');
  return list.map(String);
}

interface Options {
  readonly changed: readonly string[];
  readonly tsc?: { code: number; output: string };
  /** Per eslint call: red when one of these files is in the call. */
  readonly eslintRed?: readonly string[];
  readonly testpaden?: readonly string[] | undefined;
}

function setup(options: Options) {
  const calls: string[] = [];
  const deps = {
    run: (command: string, args: readonly string[]) => {
      const line = [command, ...args].join(' ');
      calls.push(line);
      if (args.includes('tsc')) return options.tsc ?? { code: 0, output: '' };
      if (args.includes('eslint')) {
        const red = (options.eslintRed ?? []).filter((file) => args.includes(file));
        return red.length > 0
          ? { code: 1, output: red.map((file) => `${file}\n  1:1  error  Unexpected  no-x`).join('\n') }
          : { code: 0, output: '' };
      }
      return { code: 0, output: '{"testResults":[]}' };
    },
    changed: () => [...options.changed],
    read: () => null,
    root: ROOT,
    testpaden: 'testpaden' in options ? options.testpaden : TEST_PATHS,
  };
  return { calls, deps };
}

interface Outcome {
  readonly decision: string | undefined;
  readonly reason: string;
  readonly systemMessage: string;
}

function stopTester(options: Options, payload: Record<string, unknown> = {}): Outcome {
  const { deps } = setup(options);
  const result = subagentStop({ agent_type: 'tester', ...payload }, deps);
  if (result.stdout === undefined) return { decision: undefined, reason: '', systemMessage: '' };
  const parsed: unknown = JSON.parse(result.stdout);
  const field = (name: string): string | undefined => {
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const value: unknown = new Map<string, unknown>(Object.entries(parsed)).get(name);
    return typeof value === 'string' ? value : undefined;
  };
  return { decision: field('decision'), reason: field('reason') ?? '', systemMessage: field('systemMessage') ?? '' };
}

const TS_ERROR = "error TS2322: Type 'string' is not assignable to type 'number'.";
const tscError = (file: string) => ({ code: 2, output: `${file}(3,5): ${TS_ERROR}` });

describe('rolhek-weigerroute/AC-5 errors outside the role do not block', () => {
  test('rolhek-weigerroute/AC-5: tsc error only in src/a.ts and eslint red on a changed src file: no block, but a message', () => {
    const outcome = stopTester({
      changed: ['src/a.ts', 'test/a.test.ts'],
      tsc: tscError('src/a.ts'),
      eslintRed: ['src/a.ts'],
    });

    expect(outcome.decision).toBeUndefined();
    expect(outcome.systemMessage).toContain('outside your role');
    expect(outcome.systemMessage).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-5: an absolute tsc path is made relative first (outside the role, no block)', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], tsc: tscError(`${ROOT}/src/a.ts`) });

    expect(outcome.decision).toBeUndefined();
    expect(outcome.systemMessage).toContain('outside your role');
  });

  test('rolhek-weigerroute/AC-5: an absolute tsc path under testpaden does block', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], tsc: tscError(`${ROOT}/test/b.test.ts`) });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-5: the tsc form with colons (path:l:c - error) also counts as own', () => {
    const outcome = stopTester({
      changed: ['src/a.ts'],
      tsc: { code: 2, output: `test/x.test.ts:3:5 - ${TS_ERROR}` },
    });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('in your own test files');
    expect(outcome.reason).toContain('test/x.test.ts');
  });
});

describe('rolhek-weigerroute/AC-6 own errors block', () => {
  test('rolhek-weigerroute/AC-6: an absolute path outside the root is not recognizable and blocks', () => {
    const outcome = stopTester({ changed: ['test/a.test.ts'], tsc: tscError('/elders/test/a.test.ts') });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('/elders/test/a.test.ts');
  });

  test('rolhek-weigerroute/AC-6: a tsc error in an unchanged test file blocks', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], tsc: tscError('test/b.test.ts') });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('in your own test files');
    expect(outcome.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: eslint red on a changed test file blocks', () => {
    const outcome = stopTester({ changed: ['src/a.ts', 'test/c.test.ts'], eslintRed: ['test/c.test.ts'] });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('in your own test files');
    expect(outcome.reason).toContain('test/c.test.ts');
  });

  test('rolhek-weigerroute/AC-6: also with stop_hook_active: true a tsc error in a test file blocks', () => {
    const outcome = stopTester({ changed: [], tsc: tscError('test/b.test.ts') }, { stop_hook_active: true });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: also with stop_hook_active: true eslint on a test file blocks', () => {
    const outcome = stopTester(
      { changed: ['test/c.test.ts'], eslintRed: ['test/c.test.ts'] },
      { stop_hook_active: true },
    );

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('in your own test files');
  });

  test('rolhek-weigerroute/AC-6: error TS without a path next to a src error blocks', () => {
    const outcome = stopTester({
      changed: ['src/a.ts'],
      tsc: {
        code: 2,
        output: `${tscError('src/a.ts').output}\nerror TS5083: Cannot read file '/repo/tsconfig.x.json'.`,
      },
    });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('TS5083');
  });

  test('rolhek-weigerroute/AC-6: a red tsc without an error TS line blocks', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], tsc: { code: 1, output: 'tsc crashed unexpectedly' } });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('tsc crashed unexpectedly');
  });
});

describe('rolhek-weigerroute/AC-7 testpaden unreadable', () => {
  test('rolhek-weigerroute/AC-7: without testpaden a tsc error in src/a.ts blocks (old behavior)', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], tsc: tscError('src/a.ts'), testpaden: undefined });

    expect(outcome.decision).toBe('block');
    expect(outcome.reason).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-7: without testpaden red eslint on a src file also blocks', () => {
    const outcome = stopTester({ changed: ['src/a.ts'], eslintRed: ['src/a.ts'], testpaden: undefined });

    expect(outcome.decision).toBe('block');
  });
});
