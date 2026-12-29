import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec ci-bewijs (AC-1 to AC-3): a reviewer who closes a report on a diff in db/, test/security/ or e2e/ needs runner
// evidence or a caveat (lesson #683). The commands are simulated and recorded, as in werkstraat.test.ts.
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';

function fakeDeps(changed: readonly string[], head: string | null = HEAD) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        if (line === 'git rev-parse HEAD')
          return head === null ? { code: 1, output: 'fatal' } : { code: 0, output: `${head}\n` };
        return { code: 0, output: '' };
      },
      changed: () => [...changed],
      read: () => null,
    },
  };
}

function blocked(result: { stdout?: string }): string | null {
  if (result.stdout === undefined) return null;
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : null;
}

const reason = (checks: string): string =>
  `Reviewer: the diff touches db/, test/security/ or e2e/ and the report has no runner evidence (lesson #683). Put per check a line "Runner evidence: <check> green on <sha of HEAD>" (output or CI evidence from the main session), or write "approved subject to runner checks" with the checks in a code block: the terminal block for the owner. Asked: ${checks}.`;

function stop(report: string, changed: readonly string[], head: string | null = HEAD) {
  const { deps, calls } = fakeDeps(changed, head);
  return { calls, result: subagentStop({ agent_type: 'reviewer', last_assistant_message: report }, deps) };
}

const DONE = '## Bevindingen\nGeen blokkerende bevindingen.';
const FENCE = '```';

describe('ci-bewijs/AC-1: block without runner evidence or caveat', () => {
  test('ci-bewijs/AC-1: db/ asks for pnpm test:db, literal reason', () => {
    expect(blocked(stop(DONE, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-1: db/ and e2e/ ask for pnpm test:db, pnpm ui:check in that order', () => {
    expect(blocked(stop(DONE, ['e2e/a.spec.ts', 'db/migrations/x.sql']).result)).toBe(
      reason('pnpm test:db, pnpm ui:check'),
    );
  });

  test('ci-bewijs/AC-1: only e2e/ asks for pnpm ui:check', () => {
    expect(blocked(stop(DONE, ['e2e/a.spec.ts']).result)).toBe(reason('pnpm ui:check'));
  });

  test('ci-bewijs/AC-1: only test/security/ asks for pnpm test:db', () => {
    expect(blocked(stop(DONE, ['test/security/resources.ts']).result)).toBe(reason('pnpm test:db'));
  });
});

describe('ci-bewijs/AC-2: runner evidence on the sha of HEAD', () => {
  test('ci-bewijs/AC-2: an evidence line with a prefix of HEAD lets through, after git rev-parse HEAD', () => {
    const { result, calls } = stop(`${DONE}\nRunnerbewijs: pnpm test:db groen op abcdef1`, ['db/migrations/x.sql']);

    expect(calls).toContain('git rev-parse HEAD');
    expect(result).toStrictEqual({});
  });

  test('ci-bewijs/AC-2: the evidence line as a bullet point counts', () => {
    const report = `${DONE}\n- Runnerbewijs: pnpm test:db groen op ${HEAD}`;

    expect(stop(report, ['db/migrations/x.sql']).calls).toContain('git rev-parse HEAD');
    expect(stop(report, ['db/migrations/x.sql']).result).toStrictEqual({});
  });

  test('ci-bewijs/AC-2: another sha blocks', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op 1234567`;

    expect(blocked(stop(report, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-2: a sha of 6 characters blocks', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op abcdef`;

    expect(blocked(stop(report, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-2: a failing git rev-parse blocks', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op abcdef1`;

    expect(blocked(stop(report, ['db/migrations/x.sql'], null).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-2: uppercase letters in the sha do not count', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op ABCDEF1`;

    expect(blocked(stop(report, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-2: with db/ and e2e/ and only an evidence line for test:db it also blocks', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op abcdef1`;

    expect(blocked(stop(report, ['db/migrations/x.sql', 'e2e/a.spec.ts']).result)).toBe(
      reason('pnpm test:db, pnpm ui:check'),
    );
  });

  test('ci-bewijs/AC-2: evidence lines for both checks let through', () => {
    const report = `${DONE}\nRunnerbewijs: pnpm test:db groen op abcdef1\n* Runnerbewijs: pnpm ui:check groen op abcdef1`;

    const { result, calls } = stop(report, ['db/migrations/x.sql', 'e2e/a.spec.ts']);

    expect(calls).toContain('git rev-parse HEAD');
    expect(result).toStrictEqual({});
  });

  test('ci-bewijs/AC-2: an evidence line in the middle of a sentence does not count', () => {
    const report = `${DONE}\nIk zag dat Runnerbewijs: pnpm test:db groen op abcdef1 in de PR staat.`;

    expect(blocked(stop(report, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });
});

describe('ci-bewijs/AC-3: caveat and no runner path', () => {
  const reservation = (block: string, outside = ''): string =>
    `${DONE}\ngoedgekeurd onder voorbehoud van runnerchecks.\n${outside}\n${FENCE}\n${block}\n${FENCE}`;

  test('ci-bewijs/AC-3: caveat with both checks in a code block lets through', () => {
    const changed = ['db/migrations/x.sql', 'e2e/a.spec.ts'];

    expect(stop(reservation('pnpm test:db\npnpm ui:check'), changed).result).toStrictEqual({});
  });

  test('ci-bewijs/AC-3: a check outside the code block does not count', () => {
    const changed = ['db/migrations/x.sql', 'e2e/a.spec.ts'];
    const report = reservation('pnpm test:db', 'Draai ook pnpm ui:check.');

    expect(blocked(stop(report, changed).result)).toBe(reason('pnpm test:db, pnpm ui:check'));
  });

  test('ci-bewijs/AC-3: caveat without a code block blocks', () => {
    const report = `${DONE}\ngoedgekeurd onder voorbehoud van runnerchecks: pnpm test:db`;

    expect(blocked(stop(report, ['db/migrations/x.sql']).result)).toBe(reason('pnpm test:db'));
  });

  test('ci-bewijs/AC-3: only src/a.ts gives {} with only the heading, without git rev-parse HEAD', () => {
    const { result, calls } = stop(DONE, ['src/a.ts']);

    expect(result).toStrictEqual({});
    expect(calls).not.toContain('git rev-parse HEAD');
  });
});
