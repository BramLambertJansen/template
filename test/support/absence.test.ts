import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from './absence.ts';

// Lesson #402: `expect(tekst).not.toMatch(/mandat/i)` stayed green while the source mentioned "taakmandaat", because "mandaat"
// does not contain "mandat". expectAbsent first proves that the pattern recognizes the given forms, and only then the absence.
describe('expectAbsent', () => {
  test('passes when the pattern recognizes the examples and the text has no match', () => {
    expect(() => {
      expectAbsent('only the owner decides', /manda+te?|taakscope/i, { recognizes: ['taakmandaat', 'mandate'] });
    }).not.toThrow();
  });

  test('fails when the text has a match, and names the match', () => {
    expect(() => {
      expectAbsent('het taakmandaat geldt', /manda+te?/i, { recognizes: ['mandaat'] });
    }).toThrow(/mandaat/);
  });

  test('fails on a pattern that is too narrow, even when the text contains the word (the bug from #402)', () => {
    expect(() => {
      expectAbsent('het taakmandaat geldt', /mandat|taakscope/i, { recognizes: ['mandaat', 'mandate'] });
    }).toThrow(/recognize.*"mandaat"/);
  });

  test('fails on a pattern that is too narrow, even when the text is clean', () => {
    expect(() => {
      expectAbsent('clean', /mandat/i, { recognizes: ['mandate', 'mandaat'] });
    }).toThrow(/"mandaat"/);
  });

  test('fails on a pattern that is too broad: an allowed example matches', () => {
    expect(() => {
      expectAbsent('clean', /manda/i, { recognizes: ['mandaat'], allows: ['mandarin'] });
    }).toThrow(/"mandarin"/);
  });

  test('passes when the allowed examples do not match', () => {
    expect(() => {
      expectAbsent('a mandarin', /\bmanda+te?\b/i, { recognizes: ['mandaat'], allows: ['mandarin'] });
    }).not.toThrow();
  });

  test('fails without examples, even when the type is bypassed', () => {
    const leeg = unsafeCast<{ recognizes: readonly [string] }>(
      JSON.parse('{"recognizes":[]}'),
      'test: an empty list via JSON bypasses the tuple type',
    );
    expect(() => {
      expectAbsent('clean', /mandaat/i, leeg);
    }).toThrow(/example/);
  });

  test('the flags g and y do not change the outcome', () => {
    expect(() => {
      expectAbsent('abc', /x/g, { recognizes: ['x', 'x', 'x'] });
    }).not.toThrow();
    expect(() => {
      expectAbsent('ax', /x/y, { recognizes: ['ax'] });
    }).toThrow(/finds "x"/);
  });
});

// Lesson #875: `leerpunt-bewijs` counts a failed test as red only if the error is an AssertionError. The
// absence error is a substantive error; a setup error (broken pattern or examples) stays a plain Error.
function foutnaam(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.name : 'no Error';
  }
  return 'no error';
}

describe('expectAbsent: error kind (lesson #875)', () => {
  test('the absence error is an AssertionError and names the match', () => {
    const run = () => {
      expectAbsent('het taakmandaat geldt', /manda+te?/i, { recognizes: ['mandaat'] });
    };
    expect(foutnaam(run)).toBe('AssertionError');
    expect(run).toThrow(/finds "mandaat"/);
  });

  test('a pattern that is too narrow stays a plain Error', () => {
    expect(
      foutnaam(() => {
        expectAbsent('clean', /mandat/i, { recognizes: ['mandaat'] });
      }),
    ).toBe('Error');
  });

  test('a pattern that is too broad stays a plain Error', () => {
    expect(
      foutnaam(() => {
        expectAbsent('clean', /manda/i, { recognizes: ['mandaat'], allows: ['mandarin'] });
      }),
    ).toBe('Error');
  });

  test('without examples stays a plain Error', () => {
    const leeg = unsafeCast<{ recognizes: readonly [string] }>(
      JSON.parse('{"recognizes":[]}'),
      'test: an empty list via JSON bypasses the tuple type',
    );
    expect(
      foutnaam(() => {
        expectAbsent('clean', /mandaat/i, leeg);
      }),
    ).toBe('Error');
  });
});
