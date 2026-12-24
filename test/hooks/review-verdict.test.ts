import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { readVerdicts, verdictOf, writeVerdict } from '../../rails/hooks/lib/review-verdict.mjs';

// Spec reviewer-verdict AC-1 (the verdict line), AC-8 (writing the record) and AC-9 (reading the records).
const fault = vi.hoisted(() => ({ write: false, rename: false }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const renameSync: typeof actual.renameSync = (from, to) => {
    if (fault.rename) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    actual.renameSync(from, to);
  };
  const writeFileSync: typeof actual.writeFileSync = (file, data, options) => {
    if (fault.write) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    actual.writeFileSync(file, data, options);
  };
  return { ...actual, renameSync, writeFileSync, default: { ...actual, renameSync, writeFileSync } };
});

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const OTHER_HEAD = '1234567890abcdef1234567890abcdef12345678';
const HASH = 'a'.repeat(64);
const FENCE = '```';

/** A throw of the function under test is an assertion failure. */
function must<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    return expect.fail(`threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const parse = (message: string) => must(() => verdictOf(message));
const report = (...lines: string[]) => ['## Findings', 'No blocking findings.', ...lines].join('\n');
const folder = () => mkdtempSync(path.join(tmpdir(), 'review-verdict-'));
const read = (dir: string, name: string): unknown => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const names = (dir: string) => readdirSync(dir).toSorted();

describe('reviewer-verdict/AC-1: verdictOf', () => {
  test.each([
    ['Verdict: approved abcdef1', { verdict: 'approved', sha: 'abcdef1' }],
    [`Verdict: approved ${HEAD}`, { verdict: 'approved', sha: HEAD }],
    [
      'Verdict: approved subject to runner checks abcdef1',
      { verdict: 'approved subject to runner checks', sha: 'abcdef1' },
    ],
    ['Verdict: blocked abcdef1', { verdict: 'blocked', sha: 'abcdef1' }],
    ['Verdict: spec only', { verdict: 'spec only', sha: null }],
    ['   Verdict: approved abcdef1   ', { verdict: 'approved', sha: 'abcdef1' }],
  ])('reviewer-verdict/AC-1: reads the line "%s"', (line, expected) => {
    expect(parse(report(line))).toStrictEqual(expected);
  });

  test.each([
    ['no line', report()],
    ['two different lines', report('Verdict: approved abcdef1', 'Verdict: blocked abcdef1')],
    ['two equal lines', report('Verdict: approved abcdef1', 'Verdict: approved abcdef1')],
    ['a line inside a code block', report(FENCE, 'Verdict: approved abcdef1', FENCE)],
    ['a capital in the word', report('Verdict: Approved abcdef1')],
    ['a sha of 6 characters', report('Verdict: approved abcdef')],
    ['a sha with capitals', report('Verdict: approved ABCDEF1')],
    ['a sha of 41 characters', report(`Verdict: approved ${HEAD}a`)],
    ['no sha', report('Verdict: approved')],
    ['text after the sha', report('Verdict: approved abcdef1 and fine')],
    ['markup around the line', report('**Verdict: approved abcdef1**')],
    ['a second, malformed Verdict: line', report('Verdict: approved abcdef1', 'Verdict: looks good')],
  ])('reviewer-verdict/AC-1: null for %s', (_name, message) => {
    expect(parse(message)).toBeNull();
  });
});

const record = (extra: Partial<{ head: string; agent: string; package: string | null }> = {}) => ({
  head: HEAD,
  agent: 'a1',
  verdict: 'approved' as const,
  package: HASH,
  ...extra,
});

describe('reviewer-verdict/AC-8: writeVerdict', () => {
  test('reviewer-verdict/AC-8: makes the folder and writes one file per head and agent, nothing else', () => {
    const dir = path.join(folder(), 'werkstraat', 'verdicts');

    must(() => {
      writeVerdict(dir, record());
    });

    expect(names(dir)).toStrictEqual([`${HEAD}-a1.json`]);
    expect(read(dir, `${HEAD}-a1.json`)).toStrictEqual({ verdict: 'approved', package: HASH });
  });

  test('reviewer-verdict/AC-8: the same reviewer replaces its verdict; another reviewer or head stays', () => {
    const dir = folder();

    must(() => {
      writeVerdict(dir, record());
    });
    must(() => {
      writeVerdict(dir, record({ agent: 'a2' }));
    });
    must(() => {
      writeVerdict(dir, record({ head: OTHER_HEAD }));
    });
    must(() => {
      writeVerdict(dir, { ...record({ package: null }), verdict: 'blocked' });
    });

    expect(names(dir)).toStrictEqual([`${OTHER_HEAD}-a1.json`, `${HEAD}-a1.json`, `${HEAD}-a2.json`].toSorted());
    expect(read(dir, `${HEAD}-a1.json`)).toStrictEqual({ verdict: 'blocked', package: null });
    expect(read(dir, `${HEAD}-a2.json`)).toStrictEqual({ verdict: 'approved', package: HASH });
    expect(read(dir, `${OTHER_HEAD}-a1.json`)).toStrictEqual({ verdict: 'approved', package: HASH });
  });

  const older = [
    { name: 'approved', content: JSON.stringify({ verdict: 'approved', package: HASH }), stands: false },
    { name: 'blocked', content: JSON.stringify({ verdict: 'blocked', package: null }), stands: true },
    {
      name: 'a reservation',
      content: JSON.stringify({ verdict: 'approved subject to runner checks', package: HASH }),
      stands: true,
    },
    { name: 'unreadable', content: '{', stands: true },
  ];
  const failures = (['write', 'rename'] as const).flatMap((step) => older.map((row) => ({ step, ...row })));

  test.each(failures)(
    'reviewer-verdict/AC-8: a failed $step over an older file that is $name: it throws, stands: $stands',
    ({ step, content, stands }) => {
      const dir = folder();
      const file = path.join(dir, `${HEAD}-a1.json`);
      writeFileSync(file, content);

      fault[step] = true;
      try {
        expect(() => {
          writeVerdict(dir, { ...record(), verdict: 'blocked' });
        }).toThrow(/ENOSPC/);
      } finally {
        fault[step] = false;
      }

      expect(names(dir).includes(`${HEAD}-a1.json`) ? readFileSync(file, 'utf8') : null).toBe(stands ? content : null);
    },
  );

  test.each([
    ['7 characters', 'abcdef1'],
    ['39 characters', HEAD.slice(0, 39)],
    ['41 characters', `${HEAD}a`],
    ['capitals', HEAD.toUpperCase()],
    ['a warning behind it', `${HEAD}\nwarning: x`],
    ['a path', '../x'],
  ])('reviewer-verdict/AC-8: a head with %s throws and writes nothing', (_name, head) => {
    const dir = path.join(folder(), 'verdicts');

    expect(() => {
      writeVerdict(dir, record({ head }));
    }).toThrow();
    expect(existsSync(dir) ? names(dir) : []).toStrictEqual([]);

    must(() => {
      writeVerdict(dir, record());
    });
    expect(names(dir)).toStrictEqual([`${HEAD}-a1.json`]);
  });

  test('reviewer-verdict/AC-8: a folder that cannot be made throws', () => {
    const file = path.join(folder(), 'verdicts');
    writeFileSync(file, '');

    let thrown: unknown;
    try {
      writeVerdict(file, record());
    } catch (error) {
      thrown = error;
    }

    expect(String(Reflect.get(Object(thrown), 'code'))).toMatch(/^(EEXIST|ENOTDIR)$/);
  });
});

/** A verdicts folder with the given files (name to raw content). */
function store(files: Record<string, string>): string {
  const dir = folder();
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return dir;
}

const entry = (verdict: unknown, hash: unknown) => JSON.stringify({ verdict, package: hash });
const MINE = `${HEAD}-a1.json`;
const list = (dir: string) => must(() => readVerdicts(dir, HEAD));

describe('reviewer-verdict/AC-9: readVerdicts', () => {
  test('reviewer-verdict/AC-9: the records of the head, with all three words and a null package', () => {
    const dir = store({
      [MINE]: entry('approved', HASH),
      [`${HEAD}-a2.json`]: entry('blocked', null),
      [`${HEAD}-a3.json`]: entry('approved subject to runner checks', HASH),
    });

    const found = list(dir);

    expect(found?.toSorted((a, b) => a.verdict.localeCompare(b.verdict))).toStrictEqual([
      { verdict: 'approved', package: HASH },
      { verdict: 'approved subject to runner checks', package: HASH },
      { verdict: 'blocked', package: null },
    ]);
  });

  test('reviewer-verdict/AC-9: [] for a folder without a record of the head, null only without the folder', () => {
    expect(list(store({}))).toStrictEqual([]);
    expect(list(path.join(folder(), 'missing'))).toBeNull();
  });

  test('reviewer-verdict/AC-9: a folder that cannot be listed for another reason gives undefined', () => {
    const file = path.join(folder(), 'verdicts');
    writeFileSync(file, '');

    expect(list(file)).toBeUndefined();
  });

  test.each([
    ['is no JSON', '{'],
    ['has another verdict word', entry('spec only', HASH)],
    ['has no package key', JSON.stringify({ verdict: 'approved' })],
    ['has a package of 63 characters', entry('approved', 'a'.repeat(63))],
    ['has a package with capitals', entry('approved', 'A'.repeat(64))],
    ['has a numeric package', entry('approved', 1)],
  ])('reviewer-verdict/AC-9: undefined when a record of the head %s', (_name, content) => {
    const good = entry('approved', HASH);

    expect(list(store({ [MINE]: good, [`${HEAD}-a2.json`]: good }))).toHaveLength(2);
    expect(list(store({ [MINE]: good, [`${HEAD}-a2.json`]: content }))).toBeUndefined();
  });

  test('reviewer-verdict/AC-9: undefined when a record of the head cannot be read', () => {
    const dir = store({ [`${HEAD}-a2.json`]: entry('approved', HASH) });
    mkdirSync(path.join(dir, MINE));

    expect(list(dir)).toBeUndefined();
  });

  test('reviewer-verdict/AC-9: a temporary file and a file of another head do not count, also a broken one', () => {
    const dir = store({
      [MINE]: entry('approved', HASH),
      [`${MINE}.tmp`]: '{',
      [`${HEAD}-a1.tmp`]: entry('blocked', null),
      [`${OTHER_HEAD}-a1.json`]: '{',
      [`${OTHER_HEAD}-a2.json`]: entry('blocked', null),
    });

    expect(list(dir)).toStrictEqual([{ verdict: 'approved', package: HASH }]);
  });
});
