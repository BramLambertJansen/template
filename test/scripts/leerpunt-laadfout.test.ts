// Lessons #814 and #892: load errors in the evidence job (typeUitslag and runOordeel in scripts/kit/leerpunt.mjs).
import { describe, expect, test } from 'vitest';
import { runOordeel, TYPE_LAADFOUT, typeUitslag } from '../../scripts/kit/leerpunt.mjs';

const LAADFOUT = { status: 'laadfout', assertieFouten: 0, laadFout: true };

describe('typeUitslag: load error or red (#814)', () => {
  test('the existing load codes stay a load error', () => {
    expect(TYPE_LAADFOUT.test("a.ts(1,1): error TS2307: Cannot find module './x'.")).toBe(true);
  });

  test('status null (compiler did not start) is a load error', () => {
    expect(typeUitslag(null, '')).toEqual(LAADFOUT);
  });

  test('status 1 without any error TS diagnostic is a load error', () => {
    expect(typeUitslag(1, '')).toEqual(LAADFOUT);
    expect(typeUitslag(1, 'Segmentation fault')).toEqual(LAADFOUT);
  });

  test('TS5058 (path does not exist) is a load error', () => {
    const uitvoer = "error TS5058: The specified path does not exist: '.leerpunt-tsconfig.json'.";
    expect(typeUitslag(1, uitvoer)).toEqual(LAADFOUT);
  });

  test('TS5083 (file not readable) is a load error', () => {
    expect(typeUitslag(1, "error TS5083: Cannot read file '/repo/.leerpunt-tsconfig.json'.")).toEqual(LAADFOUT);
  });

  test('TS18003 (no inputs in the config) is a load error', () => {
    const uitvoer = "error TS18003: No inputs were found in config file '/repo/.leerpunt-tsconfig.json'.";
    expect(typeUitslag(1, uitvoer)).toEqual(LAADFOUT);
  });

  test('control: a real type error (TS2322) stays red', () => {
    const uitvoer = "a.test-d.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.";
    expect(typeUitslag(1, uitvoer)).toEqual({ status: 'rood', assertieFouten: 1, laadFout: false });
  });

  test('a real type error next to a config error stays red', () => {
    const uitvoer =
      "error TS5083: Cannot read file 'x'.\na.ts(1,1): error TS2322: Type 'a' is not assignable to type 'b'.";
    expect(typeUitslag(1, uitvoer).status).toBe('rood');
  });
});

describe('runOordeel: base with a load error (#814, #892)', () => {
  test('a base from typeUitslag(null, "") with a green head is not evidence', () => {
    const fout = runOordeel(
      { pad: 'test/a.test-d.ts', soort: 'type' },
      { basis: typeUitslag(null, ''), head: typeUitslag(0, '') },
    );
    expect(fout).not.toBeNull();
    expect(fout).toContain('on loading');
  });

  test('the load error message keeps the start and points to what is on the base', () => {
    const fout = runOordeel(
      { pad: 'test/a.test.ts', soort: 'unit' },
      { basis: LAADFOUT, head: { status: 'groen', assertieFouten: 0, laadFout: false } },
    );
    expect(fout).toMatch(
      /^test\/a\.test\.ts: fails on the base on loading, not on an assertion \(base laadfout, head groen\)/,
    );
    expect(fout).toContain('is not on the base yet');
  });

  test('the hint says that a new helper belongs in the test file itself', () => {
    const fout = runOordeel(
      { pad: 'test/a.test.ts', soort: 'unit' },
      { basis: LAADFOUT, head: { status: 'groen', assertieFouten: 0, laadFout: false } },
    );
    expect(fout).toContain('test file itself');
  });
});
