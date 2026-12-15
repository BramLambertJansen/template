import { describe, expect, test } from 'vitest';
import { expectAbsent } from './absence.ts';
import { expectNegativeTable } from './negative-table.ts';

// Lesson #401: all rows of a negative table returned `false`, but the shared base was itself already false. Removing
// a guarded condition (`!authority.safe(...)`) therefore left everything green. expectNegativeTable first proves that the
// base is true, and requires per row that exactly that change makes the outcome false.
interface Toegang {
  readonly rol: string;
  readonly veilig: boolean;
  readonly status: string;
}

const BASIS: Toegang = { rol: 'owner', veilig: true, status: 'approved' };
const RIJEN = [
  { name: 'other role', change: (b: Toegang) => ({ ...b, rol: 'guest' }) },
  { name: 'unsafe path', change: (b: Toegang) => ({ ...b, veilig: false }) },
  { name: 'proposed', change: (b: Toegang) => ({ ...b, status: 'proposed' }) },
];

const goed = (t: Toegang) => t.rol === 'owner' && t.veilig && t.status === 'approved';

describe('expectNegativeTable', () => {
  test('passes when the base is true and every row makes it false', () => {
    expect(() => {
      expectNegativeTable({ base: BASIS, check: goed, cases: RIJEN });
    }).not.toThrow();
  });

  test('fails when the base is already false, even when every row returns false (the bug from #401)', () => {
    expect(() => {
      expectNegativeTable({ base: { ...BASIS, status: 'withdrawn' }, check: goed, cases: RIJEN });
    }).toThrow(/the base is already false/);
  });

  test('fails when a guarded condition is out of the code, and names the row', () => {
    const zonderVeilig = (t: Toegang) => t.rol === 'owner' && t.status === 'approved';
    expect(() => {
      expectNegativeTable({ base: BASIS, check: zonderVeilig, cases: RIJEN });
    }).toThrow(/"unsafe path"/);
  });

  test('names all failing rows at once', () => {
    const altijd = () => true;
    expect(() => {
      expectNegativeTable({ base: BASIS, check: altijd, cases: RIJEN });
    }).toThrow(/"other role".*"unsafe path".*"proposed"/s);
  });

  test('fails on a row that changes nothing', () => {
    expect(() => {
      expectNegativeTable({ base: { ...BASIS }, check: goed, cases: [...RIJEN, { name: 'empty', change: (b) => b }] });
    }).toThrow(/"empty" changes nothing/);
  });

  test('fails when a row modifies the base itself, even when check does not see it', () => {
    const basis = { veilig: true, tag: 'base', diep: { n: 1 } };
    const stil = {
      name: 'mutates silently',
      change: (b: typeof basis) => {
        b.tag = 'mutated';
        return { ...b, veilig: false };
      },
    };
    const diep = {
      name: 'mutates deeply',
      change: (b: typeof basis) => {
        b.diep.n = 2;
        return { ...b, veilig: false };
      },
    };
    const goedeRij = { name: 'unsafe', change: (b: typeof basis) => ({ ...b, veilig: false }) };
    let melding = '';
    try {
      expectNegativeTable({ base: basis, check: (t) => t.veilig, cases: [stil, diep, goedeRij] });
    } catch (error) {
      melding = String(error);
    }
    expect(melding).toMatch(/"mutates silently" modifies the base itself/);
    expect(melding).toMatch(/"mutates deeply" modifies the base itself/);
    expectAbsent(melding, /"unsafe"/, { recognizes: ['"unsafe" still returns true'] });
  });

  test('fails without rows', () => {
    expect(() => {
      expectNegativeTable({ base: BASIS, check: goed, cases: [] });
    }).toThrow(/row/);
  });
});

// Lesson #875: `leerpunt-bewijs` counts a failed test as red only if the error is an AssertionError. The row errors
// are substantive; an empty table or a false base is a setup error and stays a plain Error.
function foutnaam(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.name : 'no Error';
  }
  return 'no error';
}

describe('expectNegativeTable: error kind (lesson #875)', () => {
  test('a row that still returns true is an AssertionError and names the row', () => {
    const zonderVeilig = (t: Toegang) => t.rol === 'owner' && t.status === 'approved';
    const run = () => {
      expectNegativeTable({ base: BASIS, check: zonderVeilig, cases: RIJEN });
    };
    expect(foutnaam(run)).toBe('AssertionError');
    expect(run).toThrow(/"unsafe path"/);
  });

  test('a row that changes nothing is an AssertionError', () => {
    expect(
      foutnaam(() => {
        expectNegativeTable({ base: { ...BASIS }, check: goed, cases: [{ name: 'empty', change: (b) => b }] });
      }),
    ).toBe('AssertionError');
  });

  test('a false base stays a plain Error', () => {
    expect(
      foutnaam(() => {
        expectNegativeTable({ base: { ...BASIS, status: 'withdrawn' }, check: goed, cases: RIJEN });
      }),
    ).toBe('Error');
  });

  test('an empty table stays a plain Error', () => {
    expect(
      foutnaam(() => {
        expectNegativeTable({ base: BASIS, check: goed, cases: [] });
      }),
    ).toBe('Error');
  });
});
