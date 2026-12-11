import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec rolhek-weigerroute AC-5 to AC-7: the tester stop blocks only on errors in files that the tester may write.
const ROOT = '/repo';
const TESTPADEN = readTestpaden();

function readTestpaden(): string[] {
  const raw: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
  const lijst: unknown =
    typeof raw === 'object' && raw !== null
      ? Object.entries(raw).find(([naam]) => naam === 'testpaden')?.[1]
      : undefined;
  if (!Array.isArray(lijst)) throw new Error('testpaden is missing in .claude/gates.json');
  return lijst.map(String);
}

interface Opties {
  readonly changed: readonly string[];
  readonly tsc?: { code: number; output: string };
  /** Per eslint call: red when one of these files is in the call. */
  readonly eslintRood?: readonly string[];
  readonly testpaden?: readonly string[] | undefined;
}

function opzet(opties: Opties) {
  const calls: string[] = [];
  const deps = {
    run: (command: string, args: readonly string[]) => {
      const line = [command, ...args].join(' ');
      calls.push(line);
      if (args.includes('tsc')) return opties.tsc ?? { code: 0, output: '' };
      if (args.includes('eslint')) {
        const rood = (opties.eslintRood ?? []).filter((bestand) => args.includes(bestand));
        return rood.length > 0
          ? { code: 1, output: rood.map((bestand) => `${bestand}\n  1:1  error  Unexpected  no-x`).join('\n') }
          : { code: 0, output: '' };
      }
      return { code: 0, output: '{"testResults":[]}' };
    },
    changed: () => [...opties.changed],
    read: () => null,
    root: ROOT,
    testpaden: 'testpaden' in opties ? opties.testpaden : TESTPADEN,
  };
  return { calls, deps };
}

interface Uitkomst {
  readonly decision: string | undefined;
  readonly reason: string;
  readonly systemMessage: string;
}

function stopTester(opties: Opties, payload: Record<string, unknown> = {}): Uitkomst {
  const { deps } = opzet(opties);
  const result = subagentStop({ agent_type: 'tester', ...payload }, deps);
  if (result.stdout === undefined) return { decision: undefined, reason: '', systemMessage: '' };
  const parsed: unknown = JSON.parse(result.stdout);
  const veld = (naam: string): string | undefined => {
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const waarde: unknown = new Map<string, unknown>(Object.entries(parsed)).get(naam);
    return typeof waarde === 'string' ? waarde : undefined;
  };
  return { decision: veld('decision'), reason: veld('reason') ?? '', systemMessage: veld('systemMessage') ?? '' };
}

const TS_FOUT = "error TS2322: Type 'string' is not assignable to type 'number'.";
const tscFout = (bestand: string) => ({ code: 2, output: `${bestand}(3,5): ${TS_FOUT}` });

describe('rolhek-weigerroute/AC-5 errors outside the role do not block', () => {
  test('rolhek-weigerroute/AC-5: tsc error only in src/a.ts and eslint red on a changed src file: no block, but a message', () => {
    const uitkomst = stopTester({
      changed: ['src/a.ts', 'test/a.test.ts'],
      tsc: tscFout('src/a.ts'),
      eslintRood: ['src/a.ts'],
    });

    expect(uitkomst.decision).toBeUndefined();
    expect(uitkomst.systemMessage).toContain('outside your role');
    expect(uitkomst.systemMessage).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-5: an absolute tsc path is made relative first (outside the role, no block)', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout(`${ROOT}/src/a.ts`) });

    expect(uitkomst.decision).toBeUndefined();
    expect(uitkomst.systemMessage).toContain('outside your role');
  });

  test('rolhek-weigerroute/AC-5: an absolute tsc path under testpaden does block', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout(`${ROOT}/test/b.test.ts`) });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-5: the tsc form with colons (path:l:c - error) also counts as own', () => {
    const uitkomst = stopTester({
      changed: ['src/a.ts'],
      tsc: { code: 2, output: `test/x.test.ts:3:5 - ${TS_FOUT}` },
    });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in your own test files');
    expect(uitkomst.reason).toContain('test/x.test.ts');
  });
});

describe('rolhek-weigerroute/AC-6 own errors block', () => {
  test('rolhek-weigerroute/AC-6: an absolute path outside the root is not recognizable and blocks', () => {
    const uitkomst = stopTester({ changed: ['test/a.test.ts'], tsc: tscFout('/elders/test/a.test.ts') });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('/elders/test/a.test.ts');
  });

  test('rolhek-weigerroute/AC-6: a tsc error in an unchanged test file blocks', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout('test/b.test.ts') });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in your own test files');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: eslint red on a changed test file blocks', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts', 'test/c.test.ts'], eslintRood: ['test/c.test.ts'] });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in your own test files');
    expect(uitkomst.reason).toContain('test/c.test.ts');
  });

  test('rolhek-weigerroute/AC-6: also with stop_hook_active: true a tsc error in a test file blocks', () => {
    const uitkomst = stopTester({ changed: [], tsc: tscFout('test/b.test.ts') }, { stop_hook_active: true });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: also with stop_hook_active: true eslint on a test file blocks', () => {
    const uitkomst = stopTester(
      { changed: ['test/c.test.ts'], eslintRood: ['test/c.test.ts'] },
      { stop_hook_active: true },
    );

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in your own test files');
  });

  test('rolhek-weigerroute/AC-6: error TS without a path next to a src error blocks', () => {
    const uitkomst = stopTester({
      changed: ['src/a.ts'],
      tsc: {
        code: 2,
        output: `${tscFout('src/a.ts').output}\nerror TS5083: Cannot read file '/repo/tsconfig.x.json'.`,
      },
    });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('TS5083');
  });

  test('rolhek-weigerroute/AC-6: a red tsc without an error TS line blocks', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: { code: 1, output: 'tsc crashed unexpectedly' } });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('tsc crashed unexpectedly');
  });
});

describe('rolhek-weigerroute/AC-7 testpaden unreadable', () => {
  test('rolhek-weigerroute/AC-7: without testpaden a tsc error in src/a.ts blocks (old behavior)', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout('src/a.ts'), testpaden: undefined });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-7: without testpaden red eslint on a src file also blocks', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], eslintRood: ['src/a.ts'], testpaden: undefined });

    expect(uitkomst.decision).toBe('block');
  });
});
