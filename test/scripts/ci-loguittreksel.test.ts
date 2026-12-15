import { describe, expect, test } from 'vitest';
import {
  argumenten,
  foutUittreksel,
  ghArgs,
  leesPr,
  maakApi,
  rodeJobs,
  rodeRuns,
  verslag,
} from '../../scripts/kit/pr-log.mjs';

// Spec ci-log (ADR 0102): the pure parts of `pnpm pr:log <nummer>`, without network.

const stempel = (n: number): string => `2026-11-21T10:48:${String(n % 60).padStart(2, '0')}.0000000Z `;
/** A log of `aantal` lines `regel <i>`, with timestamps; at the indexes from `fouten` a `##[error]` line. */
function log(aantal: number, fouten: readonly number[]): string {
  const regels = Array.from({ length: aantal }, (_, i) =>
    fouten.includes(i) ? `${stempel(i)}##[error]error ${String(i)}` : `${stempel(i)}line ${String(i)}`,
  );
  return `${String.fromCharCode(0xfeff)}${regels.join('\n')}`;
}
const kaal = (i: number, fouten: readonly number[]): string =>
  fouten.includes(i) ? `##[error]error ${String(i)}` : `line ${String(i)}`;
const bereik = (van: number, tot: number, fouten: readonly number[]): string[] =>
  Array.from({ length: tot - van + 1 }, (_, k) => kaal(van + k, fouten));

describe('ci-log/AC-1: arguments', () => {
  test.each([[[]], [['0']], [['12', 'x']], [['abc']], [['-1']]])('ci-log/AC-1: %j gives the usage line', (args) => {
    expect(() => argumenten(args)).toThrow('Usage: pnpm pr:log <nummer>');
  });

  test('ci-log/AC-1: one positive number', () => {
    expect(argumenten(['12'])).toBe(12);
  });
});

describe('ci-log/AC-2: rodeJobs', () => {
  test('ci-log/AC-2: only failure and timed_out remain', () => {
    const antwoord = {
      jobs: [
        { id: 1, name: 'a', conclusion: 'success' },
        { id: 2, name: 'b', conclusion: 'failure' },
        { id: 3, name: 'c', conclusion: 'timed_out' },
        { id: 4, name: 'd', conclusion: 'cancelled' },
        { id: 5, name: 'e', conclusion: null },
      ],
    };
    expect(rodeJobs(antwoord)).toStrictEqual([
      { id: 2, name: 'b', conclusion: 'failure' },
      { id: 3, name: 'c', conclusion: 'timed_out' },
    ]);
  });

  test('ci-log/AC-2: an unreadable response throws', () => {
    expect(() => rodeJobs({ jobs: 'x' })).toThrow('GitHub jobs cannot be read');
  });
});

describe('ci-log/AC-3: foutUittreksel, windows', () => {
  test('ci-log/AC-3: two errors close together give one block without timestamps and BOM', () => {
    const fouten = [30, 35];
    expect(foutUittreksel(log(50, fouten))).toStrictEqual(bereik(15, 35, fouten));
  });

  test('ci-log/AC-3: two errors far apart give two blocks with … between them', () => {
    const fouten = [20, 60];
    expect(foutUittreksel(log(80, fouten))).toStrictEqual([...bereik(5, 20, fouten), '…', ...bereik(45, 60, fouten)]);
  });

  test('ci-log/AC-3: an error at the start begins at line 0', () => {
    expect(foutUittreksel(log(10, [3]))).toStrictEqual(bereik(0, 3, [3]));
  });
});

describe('ci-log/AC-4: foutUittreksel, limits', () => {
  test('ci-log/AC-4: above 120 lines the first 120 and a count line', () => {
    const fouten = Array.from({ length: 30 }, (_, i) => 20 + i * 40);
    const uit = foutUittreksel(log(1300, fouten));
    const volledig = fouten.flatMap((f, i) => [...(i === 0 ? [] : ['…']), ...bereik(f - 15, f, fouten)]);
    expect(uit).toHaveLength(121);
    expect(uit.slice(0, 120)).toStrictEqual(volledig.slice(0, 120));
    expect(uit[120]).toBe(`… (${String(volledig.length - 120)} lines left out)`);
  });

  test('ci-log/AC-4: without ##[error] the last 30 lines', () => {
    expect(foutUittreksel(log(100, []))).toStrictEqual(bereik(70, 99, []));
  });
});

describe('ci-log/AC-5: verslag', () => {
  test('ci-log/AC-5: two red jobs and a run that is still running', () => {
    const tekst = verslag({
      nummer: 12,
      sha: 'abc',
      jobs: [
        { run: 'ci', job: 'gate:fast', conclusion: 'failure', regels: ['##[error]x'] },
        { run: 'lesson-evidence', job: 'lesson-evidence', conclusion: 'timed_out', regels: ['y'] },
      ],
      bezig: 1,
    });
    expect(tekst).toBe(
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
    expect(verslag({ nummer: 12, sha: 'abc', jobs: [], bezig: 0 })).toBe('PR #12 · abc\nNo red jobs on abc.');
  });
});

describe('ci-log/AC-2: rodeRuns', () => {
  test('ci-log/AC-2: red and running runs, and the number still running', () => {
    const antwoord = {
      workflow_runs: [
        { id: 1, name: 'ci', status: 'completed', conclusion: 'failure' },
        { id: 2, name: 'codeql', status: 'completed', conclusion: 'success' },
        { id: 3, name: 'osv', status: 'completed', conclusion: 'cancelled' },
        { id: 4, name: 'lesson', status: 'in_progress', conclusion: null },
      ],
    };
    expect(rodeRuns(antwoord)).toStrictEqual({
      runs: [
        { id: 1, name: 'ci' },
        { id: 4, name: 'lesson' },
      ],
      bezig: 1,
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
    const gevraagd: string[] = [];
    const antwoorden: Record<string, unknown> = {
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
        gevraagd.push(endpoint);
        return antwoorden[endpoint];
      },
      tekst: (endpoint: string): string => {
        gevraagd.push(endpoint);
        return endpoint.endsWith('/11/logs') ? 'x\n##[error]broken' : 'done';
      },
    };
    expect(leesPr(api, { repository: REPO, nummer: 12 })).toBe(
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
    expect(gevraagd.every((endpoint) => endpoint.startsWith(`repos/${REPO}/`))).toBe(true);
    expect(gevraagd).toHaveLength(6);
  });

  test('ci-log/AC-6: ghArgs gives exactly api and the endpoint', () => {
    expect(ghArgs('repos/x/y/pulls/1')).toStrictEqual(['api', 'repos/x/y/pulls/1']);
  });

  test('ci-log/AC-6: an Api that throws passes the message on', () => {
    const api = {
      json: (endpoint: string): unknown => {
        throw new Error(`GitHub cannot be read: ${endpoint}`);
      },
      tekst: (): string => '',
    };
    expect(() => leesPr(api, { repository: REPO, nummer: 12 })).toThrow(
      `GitHub cannot be read: repos/${REPO}/pulls/12`,
    );
  });
});

describe('ci-log/AC-3: adjoining windows', () => {
  test('ci-log/AC-3: a window that directly adjoins the previous one becomes one block', () => {
    const fouten = [20, 36];
    expect(foutUittreksel(log(40, fouten))).toStrictEqual(bereik(5, 36, fouten));
  });
});

describe('ci-log/AC-6: maakApi and wrong shapes', () => {
  test('ci-log/AC-6: an exec that throws or gives no JSON becomes the message with the endpoint', () => {
    const gooit = maakApi(() => {
      throw new Error('HTTP 401');
    });
    expect(() => gooit.tekst('repos/x/y/actions/jobs/1/logs')).toThrow(
      'GitHub cannot be read: repos/x/y/actions/jobs/1/logs',
    );
    expect(() => maakApi(() => 'no json').json('repos/x/y/pulls/1')).toThrow(
      'GitHub cannot be read: repos/x/y/pulls/1',
    );
    expect(maakApi(() => '{"a":1}').json('repos/x/y/pulls/1')).toStrictEqual({ a: 1 });
  });

  test('ci-log/AC-6: runs with a wrong shape give the message with the endpoint', () => {
    const endpoint = `repos/${REPO}/actions/runs?head_sha=${SHA}&per_page=100`;
    const api = {
      json: (gevraagd: string): unknown => (gevraagd === endpoint ? { workflow_runs: 'x' } : PR),
      tekst: (): string => '',
    };
    expect(() => leesPr(api, { repository: REPO, nummer: 12 })).toThrow(`GitHub cannot be read: ${endpoint}`);
  });

  test('ci-log/AC-6: a head that is no sha does not get into an endpoint', () => {
    const gevraagd: string[] = [];
    const api = {
      json: (endpoint: string): unknown => {
        gevraagd.push(endpoint);
        return { ...PR, head: { ...PR.head, sha: 'abc&x=1' } };
      },
      tekst: (): string => '',
    };
    expect(() => leesPr(api, { repository: REPO, nummer: 12 })).toThrow(
      `GitHub cannot be read: repos/${REPO}/pulls/12`,
    );
    expect(gevraagd).toStrictEqual([`repos/${REPO}/pulls/12`]);
  });
});

// Spec ci-bewijs AC-5 and AC-6: failure markers (vitest, Playwright, TAP) come first, before the existing excerpt.
const ESC = String.fromCharCode(27);
const FAIL_ANSI = `${ESC}[31mFAIL${ESC}[39m  test/a.test.ts > x`;

/** Like `log()`, with its own line per index (after the timestamp). */
function logMet(aantal: number, fouten: readonly number[], eigen: Readonly<Record<number, string>>): string {
  const regels = log(aantal, fouten)
    .slice(1)
    .split('\n')
    .map((regel, i) => {
      const vervangen = eigen[i];
      return vervangen === undefined ? regel : `${stempel(i)}${vervangen}`;
    });
  return `${String.fromCharCode(0xfeff)}${regels.join('\n')}`;
}
const venster = (
  reeks: readonly [number, number],
  fouten: readonly number[],
  eigen: Readonly<Record<number, string>>,
): string[] => bereik(reeks[0], reeks[1], fouten).map((regel, k) => eigen[reeks[0] + k] ?? regel);

describe('ci-bewijs/AC-5: failure markers first', () => {
  test('ci-bewijs/AC-5: a FAIL line far before the ##[error] comes first, without timestamp and with ANSI codes', () => {
    const fouten = [80];
    const eigen = { 10: FAIL_ANSI };

    expect(foutUittreksel(logMet(100, fouten, eigen))).toStrictEqual([FAIL_ANSI, '…', ...bereik(65, 80, fouten)]);
  });

  test('ci-bewijs/AC-5: a marker inside the window does not come first', () => {
    const fouten = [80];
    const eigen = { 70: FAIL_ANSI };

    expect(foutUittreksel(logMet(100, fouten, eigen))).toStrictEqual(venster([65, 80], fouten, eigen));
  });
});

describe('ci-bewijs/AC-6: limit of 20 markers and log without ##[error]', () => {
  test('ci-bewijs/AC-6: 30 markers give the first 20, …, and the window', () => {
    const eigen: Record<number, string> = {};
    for (let i = 0; i < 30; i++) eigen[10 + i] = `FAIL  test/t${String(i)}.test.ts > x`;
    const fouten = [200];

    const uit = foutUittreksel(logMet(210, fouten, eigen));

    expect(uit).toStrictEqual([
      ...Array.from({ length: 20 }, (_, i) => `FAIL  test/t${String(i)}.test.ts > x`),
      '…',
      ...bereik(185, 200, fouten),
    ]);
  });

  test('ci-bewijs/AC-6: without ##[error] a marker outside the last 30 comes first, one inside does not', () => {
    const eerste = '  1) [chromium] › e2e/a.spec.ts:3:1 › t';
    const eigen = { 4: eerste, 89: 'not ok 2 - x' };

    expect(foutUittreksel(logMet(100, [], eigen))).toStrictEqual([eerste, '…', ...venster([70, 99], [], eigen)]);
  });
});
