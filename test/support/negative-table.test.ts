import { describe, expect, test } from 'vitest';
import { expectAbsent } from './absence.ts';
import { expectNegativeTable } from './negative-table.ts';

// Lesson #401: all rows of a negative table returned `false`, but the shared base was itself already false. Removing
// a guarded condition (`!authority.safe(...)`) therefore left everything green. expectNegativeTable first proves that the
// base is true, and requires per row that exactly that change makes the outcome false.
interface Access {
  readonly role: string;
  readonly safe: boolean;
  readonly status: string;
}

const BASE: Access = { role: 'owner', safe: true, status: 'approved' };
const ROWS = [
  { name: 'other role', change: (b: Access) => ({ ...b, role: 'guest' }) },
  { name: 'unsafe path', change: (b: Access) => ({ ...b, safe: false }) },
  { name: 'proposed', change: (b: Access) => ({ ...b, status: 'proposed' }) },
];

const good = (t: Access) => t.role === 'owner' && t.safe && t.status === 'approved';

describe('expectNegativeTable', () => {
  test('passes when the base is true and every row makes it false', () => {
    expect(() => {
      expectNegativeTable({ base: BASE, check: good, cases: ROWS });
    }).not.toThrow();
  });

  test('fails when the base is already false, even when every row returns false (the bug from #401)', () => {
    expect(() => {
      expectNegativeTable({ base: { ...BASE, status: 'withdrawn' }, check: good, cases: ROWS });
    }).toThrow(/the base is already false/);
  });

  test('fails when a guarded condition is out of the code, and names the row', () => {
    const withoutSafe = (t: Access) => t.role === 'owner' && t.status === 'approved';
    expect(() => {
      expectNegativeTable({ base: BASE, check: withoutSafe, cases: ROWS });
    }).toThrow(/"unsafe path"/);
  });

  test('names all failing rows at once', () => {
    const always = () => true;
    expect(() => {
      expectNegativeTable({ base: BASE, check: always, cases: ROWS });
    }).toThrow(/"other role".*"unsafe path".*"proposed"/s);
  });

  test('fails on a row that changes nothing', () => {
    expect(() => {
      expectNegativeTable({ base: { ...BASE }, check: good, cases: [...ROWS, { name: 'empty', change: (b) => b }] });
    }).toThrow(/"empty" changes nothing/);
  });

  test('fails when a row modifies the base itself, even when check does not see it', () => {
    const base = { safe: true, tag: 'base', deep: { n: 1 } };
    const silent = {
      name: 'mutates silently',
      change: (b: typeof base) => {
        b.tag = 'mutated';
        return { ...b, safe: false };
      },
    };
    const deep = {
      name: 'mutates deeply',
      change: (b: typeof base) => {
        b.deep.n = 2;
        return { ...b, safe: false };
      },
    };
    const goodRow = { name: 'unsafe', change: (b: typeof base) => ({ ...b, safe: false }) };
    let message = '';
    try {
      expectNegativeTable({ base: base, check: (t) => t.safe, cases: [silent, deep, goodRow] });
    } catch (error) {
      message = String(error);
    }
    expect(message).toMatch(/"mutates silently" modifies the base itself/);
    expect(message).toMatch(/"mutates deeply" modifies the base itself/);
    expectAbsent(message, /"unsafe"/, { recognizes: ['"unsafe" still returns true'] });
  });

  test('fails without rows', () => {
    expect(() => {
      expectNegativeTable({ base: BASE, check: good, cases: [] });
    }).toThrow(/row/);
  });
});

// Lesson #875: a failed test proves something only if the error is an AssertionError. The row errors
// are substantive; an empty table or a false base is a setup error and stays a plain Error.
function errorName(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.name : 'no Error';
  }
  return 'no error';
}

describe('expectNegativeTable: error kind (lesson #875)', () => {
  test('a row that still returns true is an AssertionError and names the row', () => {
    const withoutSafe = (t: Access) => t.role === 'owner' && t.status === 'approved';
    const run = () => {
      expectNegativeTable({ base: BASE, check: withoutSafe, cases: ROWS });
    };
    expect(errorName(run)).toBe('AssertionError');
    expect(run).toThrow(/"unsafe path"/);
  });

  test('a row that changes nothing is an AssertionError', () => {
    expect(
      errorName(() => {
        expectNegativeTable({ base: { ...BASE }, check: good, cases: [{ name: 'empty', change: (b) => b }] });
      }),
    ).toBe('AssertionError');
  });

  test('a false base stays a plain Error', () => {
    expect(
      errorName(() => {
        expectNegativeTable({ base: { ...BASE, status: 'withdrawn' }, check: good, cases: ROWS });
      }),
    ).toBe('Error');
  });

  test('an empty table stays a plain Error', () => {
    expect(
      errorName(() => {
        expectNegativeTable({ base: BASE, check: good, cases: [] });
      }),
    ).toBe('Error');
  });
});
