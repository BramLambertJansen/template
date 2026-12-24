import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec reviewer-verdict AC-2 to AC-7: the verdict check of the reviewer stop, with fake deps as in
// werkstraat-signal-answers.test.ts.
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const OTHER = '1234567890abcdef1234567890abcdef12345678';
const FENCE = '```';
const PACKAGE = '# Review package feat-x @ abcdef1\n\n## Signals\n\n- tests changed: 0\n';
const UNANSWERED_PACKAGE = '# Review package feat-x @ abcdef1\n\n## Signals\n\n- tests changed: 2 (a.test.ts)\n';
const NAME = 'feat-x-abcdef1.md';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const NO_LINE =
  'Reviewer: end with exactly one verdict line, alone on its line and outside a code block: "Verdict: approved <sha>", "Verdict: approved subject to runner checks <sha>" or "Verdict: blocked <sha>", with the sha of the head you reviewed (7 to 40 characters); for a spec or brief review before the build "Verdict: spec only".';
const BLOCKING_ITEM =
  'Reviewer: an approving verdict cannot stand next to a list item that starts with "blocking": start a handled finding with "resolved", or write "Verdict: blocked <sha>".';
const needsEvidence = (checks: string) =>
  `Reviewer: "Verdict: approved" needs runner evidence for every asked check (${checks}); without it write "Verdict: approved subject to runner checks <sha>".`;
const notRecorded = (verdict: string, cause: string) =>
  `Reviewer: verdict "${verdict}" not recorded: ${cause}. An unrecorded verdict is never an approval.`;
const NOTICE =
  'Reviewer: no review package for this head, so the Signals answers were not checked (run node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" before the review).';
const HEADING_REASON =
  'Reviewer: end with the report under the heading "## Findings" (per finding file:line and the path from input to fault, or "No blocking findings").';
const SIGNALS_REASON = `Reviewer: answer every non-zero line of ## Signals in .reviewpakket/${NAME} on its own line: \`<label>: Circumvention: none\` or \`<label>: signal <file>:<line>\`. Unanswered: tests changed.`;
const runnerReason = (checks: string) =>
  `Reviewer: the diff touches db/, test/security/ or e2e/ and the report has no runner evidence (lesson #683). Put per check a line "Runner evidence: <check> green on <sha of HEAD>" (output or CI evidence from the main session), or write "approved subject to runner checks" with the checks in a code block: the terminal block for the owner. Asked: ${checks}.`;

const WORDS = ['approved', 'approved subject to runner checks'] as const;
const NOT_A_COMMIT_CAUSE = (sha: string) => `${sha} is no commit in this clone`;
const DIRTY = 'uncommitted changes in the worktree, or git status or the trusted base cannot be read';
const elsewhere = (sha7: string) =>
  `it names ${sha7} and HEAD of the session's worktree is abcdef1; start the session in the worktree of the branch and have HEAD reviewed`;

type Options = {
  head?: string | null;
  commits?: string[];
  pkg?: string | null;
  changed?: string[];
  dirty?: string[] | null;
  write?: string | null;
  record?: boolean;
  agent?: string | undefined;
  warning?: string;
};

/** One reviewer stop on fake deps; returns the parsed hook output and the recorded verdicts. */
function stop(report: string, options: Options = {}) {
  const { head = HEAD, commits = [HEAD, OTHER], pkg = PACKAGE, changed = [], dirty = [] } = options;
  const { write = null, record = true, warning = '' } = options;
  const agent = 'agent' in options ? options.agent : 'a1';
  const recorded: unknown[] = [];
  const deps = {
    run: (command: string, args: readonly string[]) => {
      const line = [command, ...args].join(' ');
      if (line === 'git rev-parse HEAD')
        return head === null ? { code: 1, output: 'fatal' } : { code: 0, output: `${head}\n${warning}` };
      const named = /^git rev-parse --verify --quiet --end-of-options (\S+)\^\{commit\}$/.exec(line)?.[1];
      if (named === undefined) return { code: 0, output: '' };
      const found = commits.filter((commit) => commit.startsWith(named));
      return found.length === 1 ? { code: 0, output: `${String(found[0])}\n${warning}` } : { code: 1, output: '' };
    },
    changed: () => [...changed],
    read: () => null,
    reviewPackage: () => (pkg === null ? null : { name: NAME, text: pkg }),
    worktreeChanges: () => dirty,
    ...(record
      ? {
          recordVerdict: (entry: unknown) => {
            recorded.push(entry);
            return write;
          },
        }
      : {}),
  };
  const payload = {
    agent_type: 'reviewer',
    session_id: 'sess-7',
    last_assistant_message: report,
    ...(agent === undefined ? {} : { agent_id: agent }),
  };
  const result = subagentStop(payload, deps);
  const output: unknown = result.stdout === undefined ? {} : JSON.parse(result.stdout);
  return { output, recorded };
}

const report = (...lines: string[]) => ['## Findings', 'No blocking findings.', ...lines].join('\n');
const block = (reason: string) => ({ decision: 'block', reason });
const entry = (verdict: string, extra: Record<string, unknown> = {}) => ({
  head: HEAD,
  agent: 'a1',
  verdict,
  package: sha256(PACKAGE),
  ...extra,
});
const APPROVED = 'Verdict: approved abcdef1';

describe('reviewer-verdict/AC-2: a report without a verdict', () => {
  test.each([
    ['no line', report()],
    ['a line inside a code block', report(FENCE, APPROVED, FENCE)],
    ['two lines', report(APPROVED, APPROVED)],
  ])('reviewer-verdict/AC-2: %s blocks with the first message and records nothing', (_name, text) => {
    const refused = stop(text);

    expect(refused.output).toStrictEqual(block(NO_LINE));
    expect(refused.recorded).toStrictEqual([]);
    expect(stop(report(APPROVED)).recorded).toStrictEqual([entry('approved')]);
  });

  test.each([
    { check: 'the heading', text: `No heading.\n${APPROVED}`, options: {}, reason: HEADING_REASON },
    { check: 'Signals', text: report(APPROVED), options: { pkg: UNANSWERED_PACKAGE }, reason: SIGNALS_REASON },
    {
      check: 'runner evidence',
      text: report(APPROVED),
      options: { changed: ['db/migrations/x.sql'] },
      reason: runnerReason('pnpm test:db'),
    },
  ])('reviewer-verdict/AC-2: a block on $check stays the only reason and records no approval', (row) => {
    const refused = stop(row.text, row.options);

    expect(refused.output).toStrictEqual(block(row.reason));
    expect(refused.recorded).toStrictEqual([]);
    expect(stop(report(APPROVED)).recorded).toStrictEqual([entry('approved')]);
  });
});

describe('reviewer-verdict/AC-3: a list item that starts with "blocking"', () => {
  const BLOCKS = [
    '- **Blocking** src/a.ts:1: x',
    '- blocking: none of the tests fail',
    '* Blocking: x',
    '1. blocking x',
    '2) _BLOCKING_ x',
    '- `blocking` x',
  ];
  const PASSES = [
    '- Blocking: none',
    '- **Blocking:** none.',
    '- resolved: blocking finding 1',
    '- minor: x',
    'No blocking findings',
    '- nonblocking: x',
    'Blocking findings: none left open',
    '- blockings x',
  ];

  test.each(WORDS.flatMap((word) => BLOCKS.map((item) => [word, item] as const)))(
    'reviewer-verdict/AC-3: "%s" next to "%s" blocks with the second message',
    (word, item) => {
      const result = stop(report(item, `Verdict: ${word} abcdef1`));

      expect(result.output).toStrictEqual(block(BLOCKING_ITEM));
      expect(result.recorded).toStrictEqual([]);
    },
  );

  test.each(
    WORDS.flatMap((word) => [...PASSES, `${FENCE}\n- blocking x\n${FENCE}`].map((item) => [word, item] as const)),
  )('reviewer-verdict/AC-3: "%s" next to "%s" passes and is recorded', (word, item) => {
    const result = stop(report(item, `Verdict: ${word} abcdef1`));

    expect(result.output).toStrictEqual({});
    expect(result.recorded).toStrictEqual([entry(word)]);
  });

  test('reviewer-verdict/AC-3: "Verdict: blocked" never gets the second message', () => {
    const result = stop(report('- blocking: x', 'Verdict: blocked abcdef1'));

    expect(result.output).toStrictEqual({});
    expect(result.recorded).toStrictEqual([entry('blocked')]);
  });
});

describe('reviewer-verdict/AC-4: runner evidence', () => {
  const DB = { changed: ['db/migrations/x.sql'] };
  const BLOCK = [FENCE, 'pnpm test:db', FENCE];

  test.each([
    { diff: 'db/', changed: DB.changed, checks: 'pnpm test:db', code: BLOCK },
    {
      diff: 'db/ and e2e/',
      changed: ['db/x.sql', 'e2e/a.spec.ts'],
      checks: 'pnpm test:db, pnpm ui:check',
      code: [FENCE, 'pnpm test:db', 'pnpm ui:check', FENCE],
    },
  ])('reviewer-verdict/AC-4: "approved" with a reservation but no evidence on $diff blocks', (row) => {
    const text = report('Else: approved subject to runner checks.', ...row.code, APPROVED);
    const result = stop(text, { changed: row.changed });

    expect(result.output).toStrictEqual(block(needsEvidence(row.checks)));
    expect(result.recorded).toStrictEqual([]);
  });

  test.each(['pnpm test:db', 'pnpm ui:check'])(
    'reviewer-verdict/AC-4: evidence for only %s of two asked checks blocks "approved", also with a reservation',
    (check) => {
      const options = { changed: ['db/x.sql', 'e2e/a.spec.ts'] };
      const code = [FENCE, 'pnpm test:db', 'pnpm ui:check', FENCE];
      const evidence = (name: string) => `Runner evidence: ${name} green on abcdef1`;
      const reserved = 'Else: approved subject to runner checks.';

      const result = stop(report(reserved, ...code, evidence(check), APPROVED), options);
      const both = report(reserved, ...code, evidence('pnpm test:db'), evidence('pnpm ui:check'), APPROVED);

      expect(result.output).toStrictEqual(block(needsEvidence('pnpm test:db, pnpm ui:check')));
      expect(result.recorded).toStrictEqual([]);
      expect(stop(both, options).recorded).toStrictEqual([entry('approved')]);
    },
  );

  test('reviewer-verdict/AC-4: the reservation as verdict line passes and is recorded', () => {
    const result = stop(report(...BLOCK, 'Verdict: approved subject to runner checks abcdef1'), DB);

    expect(result.output).toStrictEqual({});
    expect(result.recorded).toStrictEqual([entry('approved subject to runner checks')]);
  });

  test('reviewer-verdict/AC-4: "approved" with an evidence line on HEAD passes and is recorded', () => {
    const result = stop(report('Runner evidence: pnpm test:db green on abcdef1', APPROVED), DB);

    expect(result.output).toStrictEqual({});
    expect(result.recorded).toStrictEqual([entry('approved')]);
  });

  test.each(['Verdict: blocked abcdef1', 'Verdict: spec only'])(
    'reviewer-verdict/AC-4: "%s" passes without evidence and reservation, also without deps.recordVerdict',
    (line) => {
      expect(stop(report(line), DB).output).toStrictEqual({});
      expect(stop(report(line), { ...DB, record: false }).output).toStrictEqual({});
    },
  );

  test('reviewer-verdict/AC-4: without a valid verdict line the ci-bewijs reason stays', () => {
    expect(stop(report('Verdict: blocked'), DB).output).toStrictEqual(block(runnerReason('pnpm test:db')));
  });
});

describe('reviewer-verdict/AC-5: what is recorded', () => {
  test.each([...WORDS, 'blocked'])('reviewer-verdict/AC-5: "%s" records once and passes without a message', (word) => {
    const result = stop(report(`Verdict: ${word} abcdef1`), { agent: 'agent_X-9' });

    expect(result.recorded).toStrictEqual([entry(word, { agent: 'agent_X-9' })]);
    expect(result.output).toStrictEqual({});
  });

  test('reviewer-verdict/AC-5: "spec only" passes without a call and without a message', () => {
    const spec = stop(report('Verdict: spec only'));

    expect(spec.output).toStrictEqual({});
    expect(spec.recorded).toStrictEqual([]);
    expect(stop(report(APPROVED)).recorded).toHaveLength(1);
  });
});

describe('reviewer-verdict/AC-6: an approval that is not recorded', () => {
  const CAUSES: [string, string, Options, string][] = [
    ['HEAD cannot be read', 'abcdef1', { head: null }, 'HEAD cannot be read'],
    ['another sha', '1234567890', {}, elsewhere('1234567')],
    ['no agent id', 'abcdef1', { agent: undefined }, 'the hook got no agent id'],
    ['an invalid agent id', 'abcdef1', { agent: '../x' }, 'the hook got no agent id'],
    ['an agent id of 129 characters', 'abcdef1', { agent: 'a'.repeat(129) }, 'the hook got no agent id'],
    ['no package', 'abcdef1', { pkg: null }, 'no review package for this head'],
    ['a changed path', 'abcdef1', { dirty: ['src/a.ts'] }, DIRTY],
    ['unreadable git status', 'abcdef1', { dirty: null }, DIRTY],
    ['HEAD and agent', 'abcdef1', { head: null, agent: undefined }, 'HEAD cannot be read'],
    ['sha and agent', '1234567', { agent: undefined }, elsewhere('1234567')],
    ['agent and package', 'abcdef1', { agent: undefined, pkg: null }, 'the hook got no agent id'],
    ['package and worktree', 'abcdef1', { pkg: null, dirty: null }, 'no review package for this head'],
  ];

  const ROWS = WORDS.flatMap((word) =>
    CAUSES.map(([name, sha, options, cause]) => ({ word, name, sha, options, cause })),
  );

  test.each(ROWS)(
    'reviewer-verdict/AC-6: "$word", $name: the fourth message, no block, no call',
    ({ word, sha, options, cause }) => {
      const result = stop(report(`Verdict: ${word} ${sha}`), options);
      const message = notRecorded(word, cause);

      expect(result.output).toStrictEqual({
        systemMessage: options.pkg === null ? `${NOTICE} ${message}` : message,
      });
      expect(result.recorded).toStrictEqual([]);
    },
  );

  test.each(WORDS)(
    'reviewer-verdict/AC-6: "%s": a cause returned by recordVerdict gives the message with it',
    (word) => {
      const result = stop(report(`Verdict: ${word} abcdef1`), { write: 'writing failed (EACCES)' });

      expect(result.output).toStrictEqual({ systemMessage: notRecorded(word, 'writing failed (EACCES)') });
      expect(result.recorded).toStrictEqual([entry(word)]);
    },
  );
});

describe('reviewer-verdict/AC-6 and AC-7: a warning of git behind the sha', () => {
  const warning = 'warning: unable to access something\n';

  test.each(WORDS)('reviewer-verdict/AC-6: "%s" is recorded under the bare sha', (word) => {
    const result = stop(report(`Verdict: ${word} abcdef1`), { warning });

    expect(result.recorded).toStrictEqual([entry(word)]);
    expect(result.output).toStrictEqual({});
  });

  test('reviewer-verdict/AC-7: a block is recorded under the bare sha', () => {
    const result = stop(report('Verdict: blocked abcdef1'), { warning });

    expect(result.recorded).toStrictEqual([entry('blocked')]);
    expect(result.output).toStrictEqual({});
  });
});

describe('reviewer-verdict/AC-7: a blocked verdict is recorded', () => {
  const BLOCKED = 'Verdict: blocked abcdef1';

  test.each([
    { name: 'with HEAD at that commit', text: report(BLOCKED), options: {}, extra: {}, output: {} },
    {
      name: 'under the full commit of the sha, HEAD elsewhere',
      text: report('Verdict: blocked 1234567'),
      options: {},
      extra: { head: OTHER, package: null },
      output: {},
    },
    {
      name: 'when HEAD cannot be read',
      text: report(BLOCKED),
      options: { head: null },
      extra: { package: null },
      output: {},
    },
    {
      name: 'without a package',
      text: report(BLOCKED),
      options: { pkg: null },
      extra: { package: null },
      output: { systemMessage: NOTICE },
    },
    {
      name: 'with uncommitted changes',
      text: report(BLOCKED),
      options: { dirty: ['src/a.ts'] },
      extra: {},
      output: {},
    },
    {
      name: 'without an agent id',
      text: report(BLOCKED),
      options: { agent: undefined },
      extra: { agent: 'unknown' },
      output: {},
    },
    {
      name: 'with an invalid agent id',
      text: report(BLOCKED),
      options: { agent: '../x' },
      extra: { agent: 'unknown' },
      output: {},
    },
    {
      name: 'in a report that blocks on the heading',
      text: `No heading.\n${BLOCKED}`,
      options: {},
      extra: {},
      output: block(HEADING_REASON),
    },
  ])('reviewer-verdict/AC-7: $name, exactly once', ({ text, options, extra, output }) => {
    const result = stop(text, options);

    expect(result.recorded).toStrictEqual([entry('blocked', extra)]);
    expect(result.output).toStrictEqual(output);
  });

  test('reviewer-verdict/AC-7: in a report that blocks on Signals', () => {
    const result = stop(report(BLOCKED), { pkg: UNANSWERED_PACKAGE });

    expect(result.recorded).toStrictEqual([entry('blocked', { package: sha256(UNANSWERED_PACKAGE) })]);
    expect(result.output).toStrictEqual(block(SIGNALS_REASON));
  });

  test.each([
    ['no commit', { commits: [HEAD] }, '7777777'],
    ['more than one commit', { commits: [`7777777${'1'.repeat(33)}`, `7777777${'2'.repeat(33)}`] }, '7777777'],
  ])('reviewer-verdict/AC-7: a sha that names %s gives the fourth message and no call', (_name, options, sha) => {
    const result = stop(report(`Verdict: blocked ${sha}`), options);

    expect(result.output).toStrictEqual({ systemMessage: notRecorded('blocked', NOT_A_COMMIT_CAUSE(sha)) });
    expect(result.recorded).toStrictEqual([]);
  });

  test('reviewer-verdict/AC-7: an unknown sha keeps the block reason next to the message', () => {
    const result = stop('No heading.\nVerdict: blocked 7777777');

    expect(result.output).toStrictEqual({
      ...block(HEADING_REASON),
      systemMessage: notRecorded('blocked', NOT_A_COMMIT_CAUSE('7777777')),
    });
  });

  test.each([
    ['without a block', report(BLOCKED), {}],
    ['next to a block reason', `No heading.\n${BLOCKED}`, block(HEADING_REASON)],
  ])('reviewer-verdict/AC-7: a failed write gives the fourth message %s', (_name, text, reason) => {
    const result = stop(text, { write: 'writing failed (EACCES)' });

    expect(result.output).toStrictEqual({
      ...reason,
      systemMessage: notRecorded('blocked', 'writing failed (EACCES)'),
    });
    expect(result.recorded).toStrictEqual([entry('blocked')]);
  });
});
