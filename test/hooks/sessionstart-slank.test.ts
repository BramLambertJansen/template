import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// SessionStart lean (roadmap: Follow-up compact knowledge base): no spec list, the doctor as one line, e2e only on a
// result that did not pass. The deps are simulated; the spec list and the doctor output are the current, full forms.
const SPECS = Array.from({ length: 24 }, (_, i) => `docs/specs/spec-number-${String(i)}.md built`).join('\n');
const STACK_UIT = [
  ['Postgres', '54322'],
  ['Mailpit', '54324'],
  ['API', '8787'],
  ['Web', '5173'],
]
  .map(
    ([naam, poort]) =>
      `✗ ${String(naam)} not reachable on 127.0.0.1:${String(poort)}\n  → the owner starts the stack with \`pnpm dev\``,
  )
  .join('\n');
const FEITEN = 'node scripts/kit/feiten.mjs gates specs fase';

interface Opties {
  readonly branch?: string;
  readonly doctor?: string;
  readonly lastRun?: string | null;
  readonly counts?: string;
  /** CHANGED (github-route/AC-20): the PR and its check runs as `gh api` REST gives them, not `gh pr view`. */
  readonly gh?: { readonly pr: Record<string, unknown>; readonly checkRuns: readonly Record<string, unknown>[] };
  readonly changed?: readonly string[];
}

function maak(opties: Opties = {}) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        if (line.startsWith('git rev-parse')) return { code: 0, output: `${opties.branch ?? 'feat/x'}\n` };
        if (line.startsWith('git rev-list')) return { code: 0, output: opties.counts ?? '0\t0' };
        if (command === 'gh') {
          if (opties.gh === undefined) return { code: 1, output: '' };
          const checks = line.includes('/check-runs?') ? opties.gh.checkRuns : [];
          return { code: 0, output: JSON.stringify(line.includes('/pulls?') ? [opties.gh.pr] : checks) };
        }
        if (line.includes('feiten.mjs specs')) return { code: 0, output: SPECS };
        if (command === 'scripts/doctor.sh') return { code: 0, output: opties.doctor ?? STACK_UIT };
        return { code: 0, output: '' };
      },
      changed: () => [...(opties.changed ?? [])],
      read: (rel: string) => (rel.endsWith('.last-run.json') ? (opties.lastRun ?? null) : null),
    },
  };
}

const tekst = (opties?: Opties) => sessionStart(maak(opties).deps).stdout ?? '';

describe('sessionstart-slank AC-1: no spec list', () => {
  test('sessionstart-slank AC-1: the spec list is not in the context', () => {
    expect(tekst()).not.toContain('spec-number-');
  });

  test('sessionstart-slank AC-1: feiten.mjs specs is no longer called', () => {
    const { deps, calls } = maak();
    sessionStart(deps);

    expect(calls.filter((call) => call.includes('feiten.mjs'))).toStrictEqual([]);
  });

  test('sessionstart-slank AC-1: the closing line points to feiten.mjs gates specs fase', () => {
    expect(tekst().split('\n').at(-1)).toContain(FEITEN);
  });
});

describe('sessionstart-slank AC-2: the doctor in one line', () => {
  test('sessionstart-slank AC-2: four unreachable services become one stack-down line', () => {
    const regels = tekst().split('\n');

    expect(regels).toContain('stack down: Postgres, Mailpit, API, Web — the owner starts it with pnpm dev');
    expect(regels.filter((regel) => regel.includes('✗') || regel.includes('→'))).toStrictEqual([]);
  });

  test('sessionstart-slank AC-2: empty doctor output gives nothing', () => {
    expect(tekst({ doctor: '' })).not.toContain('stack down');
  });

  test('sessionstart-slank AC-2: ✓ lines (everything works) are no warning and drop out, without a stack-down line', () => {
    const text = tekst({ doctor: '✓ Postgres listening on 127.0.0.1:54322' });

    expect(text).not.toContain('stack down');
    expect(text).not.toContain('✓');
  });

  test('sessionstart-slank AC-2: a partly running stack names only the services that are down', () => {
    const doctor =
      '✓ Postgres listening on 127.0.0.1:54322\n✗ Web not reachable on 127.0.0.1:5173\n  → the owner starts the stack with `pnpm dev`';
    const text = tekst({ doctor });

    expect(text).toContain('stack down: Web — the owner starts it with pnpm dev');
    expect(text).not.toContain('Postgres');
  });

  test('sessionstart-slank AC-2: a mix of stack ✗ and another ✗ stays fully unchanged, the → lines too', () => {
    const doctor = `${STACK_UIT}\n✗ Node version 20 instead of 26\n  → install Node 26`;
    const text = tekst({ doctor });

    expect(text).toContain(doctor);
    expect(text).not.toContain('stack down:');
  });

  test('sessionstart-slank AC-3: an unreadable result reports last e2e run: unknown', () => {
    expect(tekst({ lastRun: 'no json' })).toContain('last e2e run: unknown');
  });

  test('sessionstart-slank AC-2: a ✗ that is not "niet bereikbaar" stays unchanged', () => {
    const doctor = '✗ Node version 20 instead of 26\n  → install Node 26';
    const text = tekst({ doctor });

    expect(text).toContain(doctor);
    expect(text).not.toContain('stack down');
  });

  test('sessionstart-slank AC-2: a warning next to the stack-down line stays', () => {
    const text = tekst({ doctor: `${STACK_UIT}\n⚠ .env.local missing` });

    expect(text).toContain('stack down: Postgres, Mailpit, API, Web');
    expect(text.split('\n')).toContain('⚠ .env.local missing');
  });
});

describe('sessionstart-slank AC-3: e2e only on a result that did not pass', () => {
  test('sessionstart-slank AC-3: without a result no e2e line', () => {
    expect(tekst({ lastRun: null })).not.toContain('e2e');
  });

  test('sessionstart-slank AC-3: a passed result stays out', () => {
    expect(tekst({ lastRun: '{"status": "passed", "failedTests": []}' })).not.toContain('e2e');
  });

  test('sessionstart-slank AC-3: a failed result is reported', () => {
    expect(tekst({ lastRun: '{"status": "failed", "failedTests": ["a"]}' }).split('\n')).toContain(
      'last e2e run: failed',
    );
  });
});

describe('sessionstart-slank AC-4: lag and PR status stay', () => {
  test('sessionstart-slank AC-4: a lag ends with the hint git merge origin/main', () => {
    const regel = tekst({ counts: '7\t1' })
      .split('\n')
      .find((r) => r.includes('behind origin/main'));

    expect(regel).toContain('7 commits behind origin/main');
    expect(regel).toContain('git merge origin/main');
  });

  test('sessionstart-slank AC-4: a merged PR reports the fresh origin/main', () => {
    const pr = { number: 9, state: 'closed', draft: false, merged_at: '2026-10-20T10:00:00Z', sha: 'abc' };
    const gh = { pr, checkRuns: [] };

    expect(tekst({ gh })).toContain('fresh origin/main');
  });

  test('sessionstart-slank AC-4: a PR with a red check stays visible', () => {
    const pr = { number: 9, state: 'open', draft: false, merged_at: null, sha: 'abc' };
    const gh = { pr, checkRuns: [{ name: 'lint', conclusion: 'failure' }] };

    expect(tekst({ gh })).toContain('PR #9 (open): checks 0 green, 1 red (lint), 0 running');
  });
});

describe('sessionstart-slank AC-5: short output', () => {
  test('sessionstart-slank AC-5: a clean branch without a PR and changes with the stack down is shorter than 700 bytes', () => {
    const bytes = Buffer.byteLength(tekst(), 'utf8');

    expect(bytes).toBeLessThan(700);
  });
});
