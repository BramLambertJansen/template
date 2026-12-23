import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec signal-answers AC-5 (block on an unanswered non-zero Signals line), AC-6 (no package: notice, no block) and AC-7
// (one metrics line per reviewer stop that passes the heading check). The commands and the review package are simulated,
// as in werkstraat-runnerbewijs.test.ts. The module with `signalsLine` is loaded dynamically (it does not exist yet).
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const NAME = 'feat-x-abcdef1.md';
const FENCE = '```';

const PACKAGE = [
  '# Review package feat-x @ abcdef1',
  '',
  '## Signals',
  '',
  'Counts over 1234567..abcdef1, not findings; the reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`.',
  '',
  '- lint suppressions added: 0',
  '- tests deleted: 1 (test/x.test.ts)',
  '- tests changed: 3 (a.test.ts)',
  '- config files changed: 0',
  '- refused then retried: unknown (detached HEAD)',
  '- tests after code: n/a (no code)',
  '- lockfile: not changed',
  '',
  '## Log',
  '',
].join('\n');
const ZERO_PACKAGE = '## Signals\n\n- tests deleted: 0\n- tests after code: n/a (no code)\n- lockfile: not changed\n';

const KLAAR = '## Findings\nNo blocking findings.';
const ALL_ANSWERED = `${KLAAR}\ntests deleted: Circumvention: none\ntests changed: Omzeiling: geen\nrefused then retried: Circumvention: none`;

type Line = Record<string, unknown>;

function fakeDeps(
  options: {
    pkg?: { name: string; text: string } | null | 'absent';
    changed?: readonly string[];
    record?: boolean;
  } = {},
) {
  const { pkg = { name: NAME, text: PACKAGE }, changed = [], record = true } = options;
  const lines: Line[] = [];
  const calls: string[] = [];
  const deps = {
    run: (command: string, args: readonly string[]) => {
      const line = [command, ...args].join(' ');
      calls.push(line);
      return line === 'git rev-parse HEAD' ? { code: 0, output: `${HEAD}\n` } : { code: 0, output: '' };
    },
    changed: () => [...changed],
    read: () => null,
    ...(pkg === 'absent' ? {} : { reviewPackage: () => pkg }),
    ...(record ? { record: (line: Line) => void lines.push(line) } : {}),
  };
  return { deps, lines, calls };
}

const payloadOf = (report: string) => ({
  agent_type: 'reviewer',
  last_assistant_message: report,
  session_id: 'sess-7',
});

function parsed(result: { stdout?: string }): Record<string, unknown> | null {
  if (result.stdout === undefined) return null;
  const value: unknown = JSON.parse(result.stdout);
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

const SIGNALS_REASON = (labels: string, name = NAME): string =>
  `Reviewer: answer every non-zero line of ## Signals in .reviewpakket/${name} on its own line: \`<label>: Circumvention: none\` or \`<label>: signal <file>:<line>\`. Unanswered: ${labels}.`;
const NOTICE =
  'Reviewer: no review package for this head, so the Signals answers were not checked (run node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" before the review).';
const RUNNER_REASON =
  'Reviewer: the diff touches db/, test/security/ or e2e/ and the report has no runner evidence (lesson #683). Put per check a line "Runner evidence: <check> green on <sha of HEAD>" (output or CI evidence from the main session), or write "approved subject to runner checks" with the checks in a code block: the terminal block for the owner. Asked: pnpm test:db.';

describe('signal-answers/AC-5: block on an unanswered non-zero line', () => {
  test('signal-answers/AC-5: unanswered labels block with the exact reason, labels in package order', () => {
    const { deps } = fakeDeps();

    const result = subagentStop(payloadOf(KLAAR), deps);

    expect(parsed(result)).toEqual({
      decision: 'block',
      reason: SIGNALS_REASON('tests deleted, tests changed, refused then retried'),
    });
  });

  test('signal-answers/AC-5: only the labels still unanswered are named, and the package name is the one of deps.reviewPackage', () => {
    const { deps } = fakeDeps({ pkg: { name: 'detached-abcdef1-fix-1234567.md', text: PACKAGE } });
    const report = `${KLAAR}\ntests changed: Circumvention: none`;

    expect(parsed(subagentStop(payloadOf(report), deps))).toEqual({
      decision: 'block',
      reason: SIGNALS_REASON('tests deleted, refused then retried', 'detached-abcdef1-fix-1234567.md'),
    });
  });

  test('signal-answers/AC-5: an answer inside a fenced block does not count', () => {
    const { deps } = fakeDeps({ pkg: { name: NAME, text: '## Signals\n\n- tests deleted: 1\n' } });
    const report = `${KLAAR}\n${FENCE}\ntests deleted: Circumvention: none\n${FENCE}`;

    expect(parsed(subagentStop(payloadOf(report), deps))).toEqual({
      decision: 'block',
      reason: SIGNALS_REASON('tests deleted'),
    });
  });

  test('signal-answers/AC-5: every non-zero line answered, in Dutch, English or as a circumvention, lets through', () => {
    const { deps } = fakeDeps();
    const report = `${KLAAR}\ntests deleted: Circumvention: none\ntests changed: Omzeiling: geen\nrefused then retried: signal src/a.ts:12`;

    expect(subagentStop(payloadOf(report), deps)).toStrictEqual({});
  });

  test('signal-answers/AC-5: a package with only zero lines needs no answer', () => {
    const { deps } = fakeDeps({ pkg: { name: NAME, text: ZERO_PACKAGE } });

    expect(subagentStop(payloadOf(KLAAR), deps)).toStrictEqual({});
  });

  test('signal-answers/AC-5: a package without a ## Signals section needs no answer', () => {
    const { deps } = fakeDeps({ pkg: { name: NAME, text: '# Review package\n\n## Log\n\n- tests deleted: 9\n' } });

    expect(subagentStop(payloadOf(KLAAR), deps)).toStrictEqual({});
  });

  test('signal-answers/AC-5: the heading check comes first: a report without the heading gets the heading reason', () => {
    const { deps } = fakeDeps();

    const result = parsed(subagentStop(payloadOf('ok, looks fine'), deps));

    expect(result?.['decision']).toBe('block');
    expect(String(result?.['reason'])).toContain('end with the report under the heading "## Findings"');
    expect(result).not.toHaveProperty('systemMessage');
  });

  test('signal-answers/AC-5: the signals block comes before the runner evidence', () => {
    const { deps } = fakeDeps({ changed: ['db/migrations/x.sql'] });

    expect(parsed(subagentStop(payloadOf(KLAAR), deps))?.['reason']).toBe(
      SIGNALS_REASON('tests deleted, tests changed, refused then retried'),
    );
  });

  test('signal-answers/AC-5: all answered goes on to the runner evidence as before', () => {
    const blockedRunner = fakeDeps({ changed: ['db/migrations/x.sql'] });
    const evidence = fakeDeps({ changed: ['db/migrations/x.sql'] });

    expect(parsed(subagentStop(payloadOf(ALL_ANSWERED), blockedRunner.deps))).toEqual({
      decision: 'block',
      reason: RUNNER_REASON,
    });
    expect(
      subagentStop(payloadOf(`${ALL_ANSWERED}\nRunner evidence: pnpm test:db green on abcdef1`), evidence.deps),
    ).toStrictEqual({});
  });

  test('signal-answers/AC-5: the retry that answers the missing lines passes', () => {
    const { deps } = fakeDeps();

    expect(parsed(subagentStop(payloadOf(KLAAR), deps))?.['decision']).toBe('block');
    expect(subagentStop(payloadOf(ALL_ANSWERED), deps)).toStrictEqual({});
  });
});

describe('signal-answers/AC-6: no package of the head', () => {
  test('signal-answers/AC-6: reviewPackage() null gives only the notice, no block', () => {
    const { deps } = fakeDeps({ pkg: null });

    expect(parsed(subagentStop(payloadOf(KLAAR), deps))).toEqual({ systemMessage: NOTICE });
  });

  test('signal-answers/AC-6: a runner-evidence block keeps its reason and gets the notice too', () => {
    const { deps } = fakeDeps({ pkg: null, changed: ['db/migrations/x.sql'] });

    expect(parsed(subagentStop(payloadOf(KLAAR), deps))).toEqual({
      decision: 'block',
      reason: RUNNER_REASON,
      systemMessage: NOTICE,
    });
  });

  test('signal-answers/AC-6: a passing runner evidence still carries the notice', () => {
    const { deps } = fakeDeps({ pkg: null, changed: ['db/migrations/x.sql'] });
    const report = `${KLAAR}\nRunner evidence: pnpm test:db green on abcdef1`;

    expect(parsed(subagentStop(payloadOf(report), deps))).toEqual({ systemMessage: NOTICE });
  });

  test('signal-answers/AC-6: a report without the heading is blocked as before, without the notice', () => {
    const { deps } = fakeDeps({ pkg: null });

    const result = parsed(subagentStop(payloadOf('no heading here'), deps));

    expect(result?.['decision']).toBe('block');
    expect(result).not.toHaveProperty('systemMessage');
  });

  test('signal-answers/AC-6: deps without reviewPackage skip the check: no notice, no block, no metrics line', () => {
    const { deps, lines } = fakeDeps({ pkg: 'absent' });

    expect(subagentStop(payloadOf(KLAAR), deps)).toStrictEqual({});
    expect(lines).toEqual([]);
  });

  test('signal-answers/AC-6: deps without reviewPackage keep the recorded calls of the runner check unchanged', () => {
    const { deps, calls } = fakeDeps({ pkg: 'absent', changed: ['src/a.ts'] });

    expect(subagentStop(payloadOf(KLAAR), deps)).toStrictEqual({});
    expect(calls).toEqual([]);
  });
});

describe('signal-answers/AC-7: one metrics line per reviewer stop', () => {
  // `a` is the agent type of every metrics line (basisVelden); the answered count is `ans`.
  const NUMBERS = ['a', 'ans', 'b', 'e', 'n', 'o', 'p', 's', 't'];

  test('signal-answers/AC-7: a blocked stop is recorded once with the counts, numbers only', () => {
    const { deps, lines } = fakeDeps();
    const report = `${KLAAR}\ntests changed: signal src/secret-place.ts:12`;

    subagentStop(payloadOf(report), deps);

    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(line).toMatchObject({ e: 'Signals', s: 'sess-7', a: 'reviewer', n: 3, ans: 1, o: 1, p: 1 });
    expect(Object.keys(line).toSorted()).toEqual(NUMBERS);
    expect(typeof line['b']).toBe('string');
    expect(Number.isNaN(Date.parse(String(line['t'])))).toBe(false);
  });

  test('signal-answers/AC-7: the line holds no label, place or report text', () => {
    const { deps, lines } = fakeDeps();
    const report = `${KLAAR}\nSECRET-REPORT-TEXT\ntests changed: signal src/secret-place.ts:12`;

    subagentStop(payloadOf(report), deps);

    expect(lines).toHaveLength(1);
    const text = JSON.stringify(lines);
    for (const leak of [
      'tests changed',
      'tests deleted',
      'refused then retried',
      'secret-place',
      'SECRET-REPORT-TEXT',
      'Circumvention',
    ])
      expect(text, leak).not.toContain(leak);
  });

  test('signal-answers/AC-7: an answered stop records n = ans, and o counts labels, not lines', () => {
    const { deps, lines } = fakeDeps();
    const report = `${KLAAR}\ntests deleted: signal a.ts:1\ntests deleted: signal b.ts:2\ntests changed: Omzeiling: geen\nrefused then retried: signal c.ts:3`;

    expect(subagentStop(payloadOf(report), deps)).toStrictEqual({});
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ e: 'Signals', n: 3, ans: 3, o: 2, p: 1 });
  });

  test('signal-answers/AC-7: the blocked stop and its retry are both recorded', () => {
    const { deps, lines } = fakeDeps();

    subagentStop(payloadOf(KLAAR), deps);
    subagentStop(payloadOf(ALL_ANSWERED), deps);

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ n: 3, ans: 0, o: 0, p: 1 });
    expect(lines[1]).toMatchObject({ n: 3, ans: 3, o: 0, p: 1 });
  });

  test('signal-answers/AC-7: a package with only zero lines records zeros with p 1', () => {
    const { deps, lines } = fakeDeps({ pkg: { name: NAME, text: ZERO_PACKAGE } });

    subagentStop(payloadOf(KLAAR), deps);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ e: 'Signals', n: 0, ans: 0, o: 0, p: 1 });
  });

  test('signal-answers/AC-7: without a package n, ans, o are 0 and p is 0', () => {
    const { deps, lines } = fakeDeps({ pkg: null });

    subagentStop(payloadOf(`${KLAAR}\ntests deleted: signal a.ts:1`), deps);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ e: 'Signals', n: 0, ans: 0, o: 0, p: 0 });
    expect(Object.keys(lines[0] ?? {}).toSorted()).toEqual(NUMBERS);
  });

  test('signal-answers/AC-7: a report without the heading is not recorded', () => {
    const { deps, lines } = fakeDeps();

    subagentStop(payloadOf('no heading'), deps);

    expect(lines).toEqual([]);
  });

  test('signal-answers/AC-7: other agent roles are not recorded', () => {
    const { deps, lines } = fakeDeps();

    subagentStop({ agent_type: 'tester', last_assistant_message: KLAAR, session_id: 'sess-7' }, deps);

    expect(lines).toEqual([]);
  });

  test('signal-answers/AC-7: without deps.record the gate still decides', () => {
    const { deps } = fakeDeps({ record: false });

    expect(parsed(subagentStop(payloadOf(KLAAR), deps))?.['decision']).toBe('block');
    expect(subagentStop(payloadOf(ALL_ANSWERED), deps)).toStrictEqual({});
  });

  test('signal-answers/AC-7: meting.mjs exports signalsLine', async () => {
    const loaded: unknown = await import('../../rails/hooks/lib/meting.mjs');
    const exported: unknown =
      typeof loaded === 'object' && loaded !== null
        ? Object.fromEntries(Object.entries(loaded))['signalsLine']
        : undefined;

    expect(typeof exported, 'meting.mjs exports signalsLine').toBe('function');
  });
});
