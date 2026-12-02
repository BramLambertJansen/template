import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec rolhek-weigerroute AC-5 t/m AC-7: de tester-stop blokkeert alleen op fouten in bestanden die hij mag schrijven.
const ROOT = '/repo';
const TESTPADEN = readTestpaden();

function readTestpaden(): string[] {
  const raw: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
  const lijst: unknown =
    typeof raw === 'object' && raw !== null
      ? Object.entries(raw).find(([naam]) => naam === 'testpaden')?.[1]
      : undefined;
  if (!Array.isArray(lijst)) throw new Error('testpaden ontbreekt in .claude/gates.json');
  return lijst.map(String);
}

interface Opties {
  readonly changed: readonly string[];
  readonly tsc?: { code: number; output: string };
  /** Per eslint-aanroep: rood als een van deze bestanden in de aanroep staat. */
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
          ? { code: 1, output: rood.map((bestand) => `${bestand}\n  1:1  error  Onverwacht  no-x`).join('\n') }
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

describe('rolhek-weigerroute/AC-5 fouten buiten de rol blokkeren niet', () => {
  test('rolhek-weigerroute/AC-5: tsc-fout alleen in src/a.ts en eslint rood op gewijzigd src-bestand: geen block, wel melding', () => {
    const uitkomst = stopTester({
      changed: ['src/a.ts', 'test/a.test.ts'],
      tsc: tscFout('src/a.ts'),
      eslintRood: ['src/a.ts'],
    });

    expect(uitkomst.decision).toBeUndefined();
    expect(uitkomst.systemMessage).toContain('buiten je rol');
    expect(uitkomst.systemMessage).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-5: een absoluut tsc-pad wordt eerst relatief gemaakt (buiten de rol, geen block)', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout(`${ROOT}/src/a.ts`) });

    expect(uitkomst.decision).toBeUndefined();
    expect(uitkomst.systemMessage).toContain('buiten je rol');
  });

  test('rolhek-weigerroute/AC-5: een absoluut tsc-pad onder testpaden blokkeert wel', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout(`${ROOT}/test/b.test.ts`) });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-5: de tsc-vorm met dubbele punten (pad:r:k - error) telt ook als eigen', () => {
    const uitkomst = stopTester({
      changed: ['src/a.ts'],
      tsc: { code: 2, output: `test/x.test.ts:3:5 - ${TS_FOUT}` },
    });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in je eigen testbestanden');
    expect(uitkomst.reason).toContain('test/x.test.ts');
  });
});

describe('rolhek-weigerroute/AC-6 eigen fouten blokkeren', () => {
  test('rolhek-weigerroute/AC-6: een absoluut pad buiten de root is niet herkenbaar en blokkeert', () => {
    const uitkomst = stopTester({ changed: ['test/a.test.ts'], tsc: tscFout('/elders/test/a.test.ts') });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('/elders/test/a.test.ts');
  });

  test('rolhek-weigerroute/AC-6: tsc-fout in een ongewijzigd testbestand blokkeert', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout('test/b.test.ts') });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in je eigen testbestanden');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: eslint rood op een gewijzigd testbestand blokkeert', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts', 'test/c.test.ts'], eslintRood: ['test/c.test.ts'] });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in je eigen testbestanden');
    expect(uitkomst.reason).toContain('test/c.test.ts');
  });

  test('rolhek-weigerroute/AC-6: ook met stop_hook_active: true blokkeert een tsc-fout in een testbestand', () => {
    const uitkomst = stopTester({ changed: [], tsc: tscFout('test/b.test.ts') }, { stop_hook_active: true });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('test/b.test.ts');
  });

  test('rolhek-weigerroute/AC-6: ook met stop_hook_active: true blokkeert eslint op een testbestand', () => {
    const uitkomst = stopTester(
      { changed: ['test/c.test.ts'], eslintRood: ['test/c.test.ts'] },
      { stop_hook_active: true },
    );

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('in je eigen testbestanden');
  });

  test('rolhek-weigerroute/AC-6: error TS zonder pad naast een src-fout blokkeert', () => {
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

  test('rolhek-weigerroute/AC-6: een rode tsc zonder error TS-regel blokkeert', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: { code: 1, output: 'tsc crashte onverwacht' } });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('tsc crashte onverwacht');
  });
});

describe('rolhek-weigerroute/AC-7 testpaden onleesbaar', () => {
  test('rolhek-weigerroute/AC-7: zonder testpaden blokkeert een tsc-fout in src/a.ts (oud gedrag)', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], tsc: tscFout('src/a.ts'), testpaden: undefined });

    expect(uitkomst.decision).toBe('block');
    expect(uitkomst.reason).toContain('src/a.ts');
  });

  test('rolhek-weigerroute/AC-7: zonder testpaden blokkeert ook rood eslint op een src-bestand', () => {
    const uitkomst = stopTester({ changed: ['src/a.ts'], eslintRood: ['src/a.ts'], testpaden: undefined });

    expect(uitkomst.decision).toBe('block');
  });
});
