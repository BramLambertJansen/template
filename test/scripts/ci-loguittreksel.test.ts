import { describe, expect, test } from 'vitest';
import {
  parseLogArgs,
  errorExcerpt,
  ghArgs,
  readPr,
  makeApi,
  redJobs,
  redRuns,
  report,
} from '../../scripts/kit/pr-log.mjs';

// Spec ci-log (ADR 0102): the pure parts of `pnpm pr:log <nummer>`, without network.

const stamp = (n: number): string => `2026-11-21T10:48:${String(n % 60).padStart(2, '0')}.0000000Z `;
/** A log of `aantal` lines `regel <i>`, with timestamps; at the indexes from `fouten` a `##[error]` line. */
function log(count: number, errors: readonly number[]): string {
  const lines = Array.from({ length: count }, (_, i) =>
    errors.includes(i) ? `${stamp(i)}##[error]error ${String(i)}` : `${stamp(i)}line ${String(i)}`,
  );
  return `${String.fromCharCode(0xfeff)}${lines.join('\n')}`;
}
const bare = (i: number, errors: readonly number[]): string =>
  errors.includes(i) ? `##[error]error ${String(i)}` : `line ${String(i)}`;
const range = (from: number, until: number, errors: readonly number[]): string[] =>
  Array.from({ length: until - from + 1 }, (_, k) => bare(from + k, errors));

describe('ci-log/AC-1: arguments', () => {
  test.each([[[]], [['0']], [['12', 'x']], [['abc']], [['-1']]])('ci-log/AC-1: %j gives the usage line', (args) => {
    expect(() => parseLogArgs(args)).toThrow('Usage: pnpm pr:log <nummer>');
  });

  test('ci-log/AC-1: one positive number', () => {
    expect(parseLogArgs(['12'])).toBe(12);
  });
});

describe('ci-log/AC-2: rodeJobs', () => {
  test('ci-log/AC-2: only failure and timed_out remain', () => {
    const answer = {
      jobs: [
        { id: 1, name: 'a', conclusion: 'success' },
        { id: 2, name: 'b', conclusion: 'failure' },
        { id: 3, name: 'c', conclusion: 'timed_out' },
        { id: 4, name: 'd', conclusion: 'cancelled' },
        { id: 5, name: 'e', conclusion: null },
      ],
    };
    expect(redJobs(answer)).toStrictEqual([
      { id: 2, name: 'b', conclusion: 'failure' },
      { id: 3, name: 'c', conclusion: 'timed_out' },
    ]);
  });

  test('ci-log/AC-2: an unreadable response throws', () => {
    expect(() => redJobs({ jobs: 'x' })).toThrow('GitHub jobs cannot be read');
  });
});

describe('ci-log/AC-3: foutUittreksel, windows', () => {
  test('ci-log/AC-3: two errors close together give one block without timestamps and BOM', () => {
    const errors = [30, 35];
    expect(errorExcerpt(log(50, errors))).toStrictEqual(range(15, 35, errors));
  });

  test('ci-log/AC-3: two errors far apart give two blocks with … between them', () => {
    const errors = [20, 60];
    expect(errorExcerpt(log(80, errors))).toStrictEqual([...range(5, 20, errors), '…', ...range(45, 60, errors)]);
  });

  test('ci-log/AC-3: an error at the start begins at line 0', () => {
    expect(errorExcerpt(log(10, [3]))).toStrictEqual(range(0, 3, [3]));
  });
});

describe('ci-log/AC-4: foutUittreksel, limits', () => {
  test('ci-log/AC-4: above 120 lines the first 120 and a count line', () => {
    const errors = Array.from({ length: 30 }, (_, i) => 20 + i * 40);
    const out = errorExcerpt(log(1300, errors));
    const complete = errors.flatMap((f, i) => [...(i === 0 ? [] : ['…']), ...range(f - 15, f, errors)]);
    expect(out).toHaveLength(121);
    expect(out.slice(0, 120)).toStrictEqual(complete.slice(0, 120));
    expect(out[120]).toBe(`… (${String(complete.length - 120)} lines left out)`);
  });

  test('ci-log/AC-4: without ##[error] the last 30 lines', () => {
    expect(errorExcerpt(log(100, []))).toStrictEqual(range(70, 99, []));
  });
});

describe('ci-log/AC-5: verslag', () => {
  test('ci-log/AC-5: two red jobs and a run that is still running', () => {
    const text = report({
      number: 12,
      sha: 'abc',
      jobs: [
        { run: 'ci', job: 'gate:fast', conclusion: 'failure', lines: ['##[error]x'] },
        { run: 'lesson-evidence', job: 'lesson-evidence', conclusion: 'timed_out', lines: ['y'] },
      ],
      running: 1,
    });
    expect(text).toBe(
      [
        'PR #12 · abc',
        '',
        '## ci / gate:fast (failure)',
        '##[error]x',
        '',
        '## lesson-evidence / lesson-evidence (timed_out)',
        'y',
        'Still running: 1 run(s)',
      ].join('\n'),
    );
  });

  test('ci-log/AC-5: no red jobs', () => {
    expect(report({ number: 12, sha: 'abc', jobs: [], running: 0 })).toBe('PR #12 · abc\nNo red jobs on abc.');
  });
});

describe('ci-log/AC-2: rodeRuns', () => {
  test('ci-log/AC-2: red and running runs, and the number still running', () => {
    const answer = {
      workflow_runs: [
        { id: 1, name: 'ci', status: 'completed', conclusion: 'failure' },
        { id: 2, name: 'codeql', status: 'completed', conclusion: 'success' },
        { id: 3, name: 'osv', status: 'completed', conclusion: 'cancelled' },
        { id: 4, name: 'lesson', status: 'in_progress', conclusion: null },
      ],
    };
    expect(redRuns(answer)).toStrictEqual({
      runs: [
        { id: 1, name: 'ci' },
        { id: 4, name: 'lesson' },
      ],
      running: 1,
    });
  });
});

const REPO = 'owner/repo';
const SHA = 'a'.repeat(40);
const PR = {
  number: 12,
  state: 'open',
  merged: false,
  base: { ref: 'main', repo: { full_name: REPO } },
  head: { ref: 'feat/x', sha: SHA, repo: { full_name: REPO } },
};

describe('ci-log/AC-6: leesPr with a fake Api', () => {
  test('ci-log/AC-6: a red and a running run with a red job each; only endpoints under repos/<repo>/', () => {
    const asked: string[] = [];
    const answers: Record<string, unknown> = {
      [`repos/${REPO}/pulls/12`]: PR,
      [`repos/${REPO}/actions/runs?head_sha=${SHA}&per_page=100`]: {
        workflow_runs: [
          { id: 1, name: 'ci', status: 'completed', conclusion: 'failure' },
          { id: 2, name: 'lesson-evidence', status: 'in_progress', conclusion: null },
        ],
      },
      [`repos/${REPO}/actions/runs/1/jobs?per_page=100`]: {
        jobs: [{ id: 11, name: 'gate:fast', conclusion: 'failure' }],
      },
      [`repos/${REPO}/actions/runs/2/jobs?per_page=100`]: {
        jobs: [
          { id: 21, name: 'evidence', conclusion: 'timed_out' },
          { id: 22, name: 'pending', conclusion: null },
        ],
      },
    };
    const api = {
      json: (endpoint: string): unknown => {
        asked.push(endpoint);
        return answers[endpoint];
      },
      text: (endpoint: string): string => {
        asked.push(endpoint);
        return endpoint.endsWith('/11/logs') ? 'x\n##[error]broken' : 'done';
      },
    };
    expect(readPr(api, { repository: REPO, number: 12 })).toBe(
      [
        `PR #12 · ${SHA}`,
        '',
        '## ci / gate:fast (failure)',
        'x',
        '##[error]broken',
        '',
        '## lesson-evidence / evidence (timed_out)',
        'done',
        'Still running: 1 run(s)',
      ].join('\n'),
    );
    expect(asked.every((endpoint) => endpoint.startsWith(`repos/${REPO}/`))).toBe(true);
    expect(asked).toHaveLength(6);
  });

  test('ci-log/AC-6: ghArgs gives exactly api and the endpoint', () => {
    expect(ghArgs('repos/x/y/pulls/1')).toStrictEqual(['api', 'repos/x/y/pulls/1']);
  });

  test('ci-log/AC-6: an Api that throws passes the message on', () => {
    const api = {
      json: (endpoint: string): unknown => {
        throw new Error(`GitHub cannot be read: ${endpoint}`);
      },
      text: (): string => '',
    };
    expect(() => readPr(api, { repository: REPO, number: 12 })).toThrow(
      `GitHub cannot be read: repos/${REPO}/pulls/12`,
    );
  });
});

describe('ci-log/AC-3: adjoining windows', () => {
  test('ci-log/AC-3: a window that directly adjoins the previous one becomes one block', () => {
    const errors = [20, 36];
    expect(errorExcerpt(log(40, errors))).toStrictEqual(range(5, 36, errors));
  });
});

describe('ci-log/AC-6: maakApi and wrong shapes', () => {
  test('ci-log/AC-6: an exec that throws or gives no JSON becomes the message with the endpoint', () => {
    const throws = makeApi(() => {
      throw new Error('HTTP 401');
    });
    expect(() => throws.text('repos/x/y/actions/jobs/1/logs')).toThrow(
      'GitHub cannot be read: repos/x/y/actions/jobs/1/logs',
    );
    expect(() => makeApi(() => 'no json').json('repos/x/y/pulls/1')).toThrow(
      'GitHub cannot be read: repos/x/y/pulls/1',
    );
    expect(makeApi(() => '{"a":1}').json('repos/x/y/pulls/1')).toStrictEqual({ a: 1 });
  });

  test('ci-log/AC-6: runs with a wrong shape give the message with the endpoint', () => {
    const endpoint = `repos/${REPO}/actions/runs?head_sha=${SHA}&per_page=100`;
    const api = {
      json: (asked: string): unknown => (asked === endpoint ? { workflow_runs: 'x' } : PR),
      text: (): string => '',
    };
    expect(() => readPr(api, { repository: REPO, number: 12 })).toThrow(`GitHub cannot be read: ${endpoint}`);
  });

  test('ci-log/AC-6: a head that is no sha does not get into an endpoint', () => {
    const asked: string[] = [];
    const api = {
      json: (endpoint: string): unknown => {
        asked.push(endpoint);
        return { ...PR, head: { ...PR.head, sha: 'abc&x=1' } };
      },
      text: (): string => '',
    };
    expect(() => readPr(api, { repository: REPO, number: 12 })).toThrow(
      `GitHub cannot be read: repos/${REPO}/pulls/12`,
    );
    expect(asked).toStrictEqual([`repos/${REPO}/pulls/12`]);
  });
});

// Spec ci-bewijs AC-5 and AC-6: failure markers (vitest, Playwright, TAP) come first, before the existing excerpt.
const ESC = String.fromCharCode(27);
const FAIL_ANSI = `${ESC}[31mFAIL${ESC}[39m  test/a.test.ts > x`;

/** Like `log()`, with its own line per index (after the timestamp). */
function logWith(count: number, errors: readonly number[], own: Readonly<Record<number, string>>): string {
  const lines = log(count, errors)
    .slice(1)
    .split('\n')
    .map((line, i) => {
      const replaced = own[i];
      return replaced === undefined ? line : `${stamp(i)}${replaced}`;
    });
  return `${String.fromCharCode(0xfeff)}${lines.join('\n')}`;
}
const window = (
  series: readonly [number, number],
  errors: readonly number[],
  own: Readonly<Record<number, string>>,
): string[] => range(series[0], series[1], errors).map((line, k) => own[series[0] + k] ?? line);

describe('ci-bewijs/AC-5: failure markers first', () => {
  test('ci-bewijs/AC-5: a FAIL line far before the ##[error] comes first, without timestamp and with ANSI codes', () => {
    const errors = [80];
    const own = { 10: FAIL_ANSI };

    expect(errorExcerpt(logWith(100, errors, own))).toStrictEqual([FAIL_ANSI, '…', ...range(65, 80, errors)]);
  });

  test('ci-bewijs/AC-5: a marker inside the window does not come first', () => {
    const errors = [80];
    const own = { 70: FAIL_ANSI };

    expect(errorExcerpt(logWith(100, errors, own))).toStrictEqual(window([65, 80], errors, own));
  });
});

describe('ci-bewijs/AC-6: limit of 20 markers and log without ##[error]', () => {
  test('ci-bewijs/AC-6: 30 markers give the first 20, …, and the window', () => {
    const own: Record<number, string> = {};
    for (let i = 0; i < 30; i++) own[10 + i] = `FAIL  test/t${String(i)}.test.ts > x`;
    const errors = [200];

    const out = errorExcerpt(logWith(210, errors, own));

    expect(out).toStrictEqual([
      ...Array.from({ length: 20 }, (_, i) => `FAIL  test/t${String(i)}.test.ts > x`),
      '…',
      ...range(185, 200, errors),
    ]);
  });

  test('ci-bewijs/AC-6: without ##[error] a marker outside the last 30 comes first, one inside does not', () => {
    const first = '  1) [chromium] › e2e/a.spec.ts:3:1 › t';
    const own = { 4: first, 89: 'not ok 2 - x' };

    expect(errorExcerpt(logWith(100, [], own))).toStrictEqual([first, '…', ...window([70, 99], [], own)]);
  });
});
