import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { frictionOf, frictionText } from '../../scripts/kit/friction.mjs';
import { type CiRun, ghCi, ghRuns, envErrors, overview, sessionWindows } from '../../scripts/kit/metrics.mjs';
import { retro, retroText } from '../../scripts/kit/retro.mjs';
import { PRICES_DATE, PRICES_SOURCE } from '../../scripts/kit/token-prices.mjs';
import ts from 'typescript';
import { envWith } from '../support/env-pairs.ts';

// Spec retro (docs/template/specs/retro.md), AC-1 to AC-6: the `## Retro` block from script numbers.
const root = process.cwd();
const script = path.join(root, 'scripts/kit/retro.mjs');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'retro-'));
  dirs.push(dir);
  return dir;
}

const B = 'feat-x';
const at = (hour: number, minute: number): string => new Date(Date.UTC(2026, 11, 1, hour, minute, 0)).toISOString();
const ms = (hour: number, minute: number): number => Date.parse(at(hour, minute));
const event = (s: string, b: string, t: string): Record<string, unknown> => ({ e: 'UserPromptSubmit', s, b, t });

// One metrics file; the line order is the one of the spec: s1, S9 (also on another branch), s3, s4, s5 (Refusal only).
const metricLines: Record<string, unknown>[] = [
  event('s1', B, at(10, 0)),
  event('S9', B, at(10, 30)),
  event('S9', 'other', at(12, 0)),
  event('s3', 'other', at(10, 5)),
  event('s4', B, at(11, 0)),
  { e: 'Refusal', s: 's5', b: B, a: 'main', k: 'git push', r: 'r-x', t: at(10, 10) },
];

function metricsDir(lines: Record<string, unknown>[] = metricLines): string {
  const dir = tmp();
  writeFileSync(path.join(dir, 'm.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  return dir;
}

type Tokens = [number, number, number, number];
const call = (id: string, model: string, [input, creation, read, output]: Tokens): string =>
  JSON.stringify({
    type: 'assistant',
    message: {
      id,
      model,
      usage: {
        input_tokens: input,
        cache_creation_input_tokens: creation,
        cache_read_input_tokens: read,
        output_tokens: output,
      },
      content: [],
    },
  });

function write(file: string, lines: string[]): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${lines.join('\n')}\n`);
}

const HUGE: Tokens = [90_000_000, 0, 90_000_000, 90_000_000];

function transcripts(): string {
  const dir = tmp();
  write(path.join(dir, 's1.jsonl'), [call('m1', 'model-m', [100_000, 0, 1_000_000, 1000])]);
  write(path.join(dir, 'S9.jsonl'), [
    call('m1', 'model-m', [100_000, 0, 1_000_000, 1000]),
    call('m2', 'model-m', [200_000, 0, 500_000, 2000]),
  ]);
  write(path.join(dir, 's3.jsonl'), [call('m3', 'model-m', HUGE)]);
  write(path.join(dir, 's5.jsonl'), [call('m5', 'model-m', HUGE)]);
  const sub = path.join(dir, 's1', 'subagents');
  // model-a appears first in the transcript, model-z has more calls.
  write(path.join(sub, 'agent-r1.jsonl'), [
    call('r1', 'model-a', [1_000_000, 0, 2_000_000, 5000]),
    call('r2', 'model-z', [2_000_000, 500_000, 6_000_000, 7000]),
    call('r3', 'model-z', [1_000_000, 0, 2_000_000, 3000]),
  ]);
  writeFileSync(path.join(sub, 'agent-r1.meta.json'), JSON.stringify({ agentType: 'reviewer' }));
  return dir;
}

const noRuns = (): null => null;
// CHANGED (ticket 39, retro/AC-2): a run has a head SHA, and one round is one head SHA.
const ciRun = (t: number | undefined, sha?: string): CiRun => ({ t, sha });

describe('retro/AC-1 sessions, windows and tokens of the branch', () => {
  test('retro/AC-1 sessionWindows gives the branch sessions in code-unit order with their window', () => {
    const windows = sessionWindows(metricsDir(), B);
    expect([...windows.keys()]).toEqual(['S9', 's1', 's4']);
    expect(windows.get('S9')).toEqual({ from: ms(10, 30), until: ms(11, 30) });
    expect(windows.get('s1')).toEqual({ from: ms(10, 0), until: ms(11, 0) });
  });

  test('retro/AC-1 retro counts whole sessions with subagents, a repeated message once, nothing of other sessions', () => {
    const result = retro({ measurementDir: metricsDir(), transcriptDir: transcripts(), branch: B, runs: noRuns });
    expect([...result.sessions.keys()]).toEqual(['S9', 's1', 's4']);
    expect(result.report.total.tokens).toBe(16_318_000);
    expect(result.report.roles.map((r) => [r.role, r.calls])).toEqual([
      ['reviewer', 3],
      ['main', 2],
    ]);
    expect(result.friction.refusals).toBe(1);
    expect(result.friction).toEqual(frictionOf(metricsDir(), B));
  });

  test('retro/AC-1 a missing transcript directory adds no tokens', () => {
    const result = retro({ measurementDir: metricsDir(), transcriptDir: '/does/not/exist', branch: B, runs: noRuns });
    expect(result.sessions.size).toBe(3);
    expect(result.report.total.tokens).toBe(0);
  });
});

describe('retro/AC-2 CI rounds', () => {
  const two = [event('s1', B, at(10, 0)), event('s2', B, at(10, 30))];
  const rounds = (lines: Record<string, unknown>[], runs: CiRun[] | null) =>
    retro({ measurementDir: metricsDir(lines), transcriptDir: tmp(), branch: B, runs: () => runs }).ciRounds;

  test('retro/AC-2 counts each run once over overlapping windows and none outside', () => {
    // windows 10:00-11:00 and 10:30-11:30: 10:45 is in both, 11:20 in one, 12:30 in none.
    const runs = [ciRun(ms(10, 45), 'a'), ciRun(ms(11, 20), 'b'), ciRun(ms(12, 30), 'c'), ciRun(undefined, 'd')];
    expect(rounds(two, runs)).toBe(2);
  });

  test('retro/AC-2 counts one round per head SHA, also over two windows; a run without a SHA is its own round', () => {
    // One push starts three workflow runs: two in the first window, one only in the second.
    const push = [ciRun(ms(10, 5), 'a'), ciRun(ms(10, 6), 'a'), ciRun(ms(11, 20), 'a')];
    expect(rounds(two, push)).toBe(1);
    expect(rounds(two, [...push, ciRun(ms(10, 50), 'b')])).toBe(2);
    expect(rounds(two, [...push, ciRun(ms(10, 7)), ciRun(ms(10, 8))])).toBe(3);
  });

  test('retro/AC-2 gives the number of pnpm metrics --branch for one session', () => {
    const env = {
      METING_GH: fakeGh([at(10, 5), at(10, 6), at(10, 40), at(20, 0)], ['a', 'a', 'b', 'c']),
      METING_GH_TIMEOUT_MS: undefined,
    };
    const dir = metricsDir([event('s1', B, at(10, 0))]);
    const window = sessionWindows(dir, B).get('s1') ?? null;
    const result = retro({ measurementDir: dir, transcriptDir: tmp(), branch: B, runs: ghRuns(env) });
    expect(result.ciRounds).toBe(2);
    expect(ghCi(env)(B, window)).toBe(2);
  });

  test('retro/AC-2 passes the branch to runs', () => {
    const seen: string[] = [];
    retro({
      measurementDir: metricsDir(two),
      transcriptDir: tmp(),
      branch: B,
      runs: (name: string) => {
        seen.push(name);
        return [];
      },
    });
    expect(seen).toEqual([B]);
  });

  test('retro/AC-2 unknown on a gh error, without a branch session and with a session without any time', () => {
    expect(rounds(two, null)).toBeNull();
    expect(rounds([event('s1', 'other', at(10, 0))], [ciRun(ms(10, 5), 'a')])).toBeNull();
    expect(rounds([{ e: 'Stop', s: 's1', b: B }], [ciRun(ms(10, 5), 'a')])).toBeNull();
  });
});

// CHANGED (owner decision 23 December 2026): the cost table and the cost in the total line.
// CHANGED (signal-answers/AC-8): both blocks gain the Signals line after the CI rounds line.
// CHANGED (retro/AC-9, ticket 69): the form follows the numbers.
// CHANGED (ticket 87, retro/AC-9): the form gains the `Skills loaded:` line, a second value the script knows.
// CHANGED (retro/AC-9, owner decision 25 December 2026): the form loses the line about what was read but not used; AC-tekst klopt.
const form = (
  green: string,
  skills = '[fill in]',
): string => `Need, with evidence (a number, \`file:line\` or a PR), or "nothing":

- Was this ticket needed: [fill in]

What to do better, one line each. No evidence, no finding: write "nothing".

- Agents: [fill in]
- Way of working: [fill in]
- Use of subagents: [fill in]
- Interaction with the owner: [fill in]

What the numbers miss; "not measured" when nobody counted it:

- Green on the first CI run of the branch: ${green}
- Skills loaded: ${skills}
- Blocking review findings: [fill in]
- Questions to the owner after the yes: [fill in]

Signals, one line each, or "nothing". The name is a rule id, a check name, a command prefix, or a path with two or three words.
Write \`+\` for \`:\`; of a pnpm or gh command only the part after it, joined with \`+\` (\`pr+merge\`); no backticks around the name.
A weakness that opens a running app, also in template code that apps run, goes to the owner directly, not in this text.

- signal: [name]; [place]; [evidence]
`;

const fixtureBlock = (friction: string): string => `## Retro

From \`node scripts/kit/retro.mjs --branch ${B}\`: local measurement data, 3 sessions on the branch (whole sessions with their subagents).

Tokens per role and model:

| Role | Model | Calls | Input+create | Cache read | Output |
|---|---|---|---|---|---|
| reviewer | model-z | 2 | 3.50M | 8.00M | 10K |
| reviewer | model-a | 1 | 1.00M | 2.00M | 5K |
| main | model-m | 2 | 0.30M | 1.50M | 3K |

Cost per model in dollars, at list price of ${PRICES_DATE} (${PRICES_SOURCE}):

| Role | Model | Input | Cache write | Cache read | Output | Total |
|---|---|---|---|---|---|---|
| reviewer | model-z | ? | ? | ? | ? | ? |
| reviewer | model-a | ? | ? | ? | ? | ? |
| main | model-m | ? | ? | ? | ? | ? |
| all | all | ? | ? | ? | ? | ? |

Total tokens 16.32M; cost ? at list price (5 calls without a list price: model-a, model-m, model-z)

CI rounds: 1 (gh runs of the branch in the session windows, one round per head SHA)

Signals: 0 of 0 non-zero lines answered, 0 as a circumvention, summed over 0 reviewer stops; 0 stops without a package

\`\`\`text
${friction}
\`\`\`

${/* CHANGED (ticket 87, retro/AC-9): s4 has no transcript, so one of the three sessions was not read. */ ''}${form('[fill in]', '1 of 3 sessions not read')}`;

describe('retro/AC-7 events without a session id', () => {
  const noSession: Record<string, unknown>[] = [
    event('onbekend', B, at(9, 0)),
    { e: 'Refusal', s: 'onbekend', b: B, a: 'main', k: 'git push', r: 'r-x', t: at(9, 1) },
    { e: 'Signals', s: 'onbekend', b: B, a: 'reviewer', n: 2, ans: 1, o: 0, p: 1, t: at(9, 2) },
  ];
  const both = (): string => {
    const dir = metricsDir();
    writeFileSync(path.join(dir, 'onbekend.jsonl'), `${noSession.map((l) => JSON.stringify(l)).join('\n')}\n`);
    return dir;
  };

  test('retro/AC-7 they change nothing in the retro block', () => {
    const input = { transcriptDir: tmp(), branch: B, runs: () => [ciRun(ms(9, 30), 'a'), ciRun(ms(10, 15), 'b')] };
    const without = retro({ measurementDir: metricsDir(), ...input });
    expect(retro({ measurementDir: both(), ...input })).toEqual(without);
    expect(without.ciRounds).toBe(1);
    expect(without.friction.refusals).toBe(1);
  });

  test('retro/AC-7 pnpm metrics shows no session for them', () => {
    expect([...overview(both(), { branch: B }, () => 0).keys()]).toEqual(['S9', 's1', 's4']);
  });
});

describe('retro/AC-3 the block', () => {
  test('retro/AC-3 prints the exact block in the exact order', () => {
    const result = retro({
      measurementDir: metricsDir(),
      transcriptDir: transcripts(),
      branch: B,
      runs: () => [ciRun(ms(10, 15), 'a'), ciRun(ms(10, 16), 'a'), ciRun(ms(20, 0), 'b')],
    });
    const friction = frictionText(result.friction, B).replace(/\n$/, '');
    const text = retroText(result, B);
    expect(text).toBe(fixtureBlock(friction));
  });

  test('retro/AC-3 shows the cost at list price per kind of token', () => {
    const dir = tmp();
    write(path.join(dir, 's1.jsonl'), [call('m1', 'claude-opus-5-6', [1_000_000, 1_000_000, 5_000_000, 100_000])]);
    const text = retroText(retro({ measurementDir: metricsDir(), transcriptDir: dir, branch: B, runs: noRuns }), B);
    expect(text).toContain('| main | claude-opus-5-6 | $4.00 | $5.00 | $1.00 | $2.00 | $12.00 |\n');
    expect(text).toContain('\nTotal tokens 7.10M; cost $12.00 at list price\n');
  });

  // CHANGED (retro/AC-10, ticket 69): what was not measured says so instead of empty tables and `$0.00`. Title kept.
  test('retro/AC-3 without a branch session: 0 sessions, only the table header, unknown CI rounds', () => {
    const result = retro({
      measurementDir: metricsDir([event('s3', 'other', at(10, 0))]),
      transcriptDir: transcripts(),
      branch: B,
      runs: () => [ciRun(ms(10, 15), 'a')],
    });
    expect(retroText(result, B)).toBe(`## Retro

From \`node scripts/kit/retro.mjs --branch ${B}\`: local measurement data, 0 sessions on the branch (whole sessions with their subagents).

${NO_SESSION}

${NO_ANSWERS}

${form('[fill in]')}`);
  });
});

const NO_SESSION = 'Not measured: tokens, cost and CI rounds (no session of this branch in the local metrics).';
const NO_TRANSCRIPT = 'Not measured: tokens and cost (no transcript of these sessions here).';
const NO_ANSWERS = 'Not measured: reviewer answers and role-gate refusals.';

describe('retro/AC-9 green on the first CI run', () => {
  const lines = [event('s1', B, at(10, 0))];
  const run = (sha: string | undefined, conclusion: unknown, extra: Partial<CiRun> = {}): CiRun => ({
    t: ms(10, 5),
    sha,
    conclusion,
    runAttempt: 1,
    ...extra,
  });
  const green = (runs: CiRun[] | null, metrics: Record<string, unknown>[] = lines): string | undefined => {
    const input = { measurementDir: metricsDir(metrics), transcriptDir: tmp(), branch: B, runs: () => runs };
    return /^- Green on the first CI run of the branch: (.*)$/m.exec(retroText(retro(input), B))?.[1];
  };

  test.each<[string, CiRun[], string]>([
    ['success, skipped and neutral', [run('a', 'success'), run('a', 'skipped'), run('a', 'neutral')], 'yes'],
    ['a later head that fails', [run('a', 'success'), run('b', 'failure', { t: ms(10, 20) })], 'yes'],
    ['the earliest head, listed last', [run('b', 'success', { t: ms(10, 20) }), run('a', 'failure')], 'no'],
    ['a failure', [run('a', 'success'), run('a', 'failure')], 'no'],
    ['a timeout', [run('a', 'timed_out')], 'no'],
    ['a startup failure', [run('a', 'startup_failure')], 'no'],
    ['a run still going', [run('a', 'success'), run('a', null)], '[fill in]'],
    ['a cancelled run', [run('a', 'cancelled')], '[fill in]'],
    ['a rerun after a success', [run('a', 'success', { runAttempt: 2 })], '[fill in]'],
    ['a failure next to a rerun', [run('a', 'failure'), run('a', 'success', { runAttempt: 2 })], '[fill in]'],
    ['a missing run_attempt', [{ t: ms(10, 5), sha: 'a', conclusion: 'success' }], '[fill in]'],
    ['no head SHA', [run(undefined, 'success')], '[fill in]'],
    ['no run in a window', [run('a', 'success', { t: ms(8, 0) })], '[fill in]'],
    ['an earlier run outside every window', [run('b', 'success'), run('a', 'failure', { t: ms(8, 0) })], '[fill in]'],
  ])('retro/AC-9 %s', (_case, runs, expected) => {
    expect(green(runs)).toBe(expected);
  });

  test('retro/AC-9 null runs and no branch session give [fill in]', () => {
    expect(green(null)).toBe('[fill in]');
    expect(green([run('a', 'success')], [event('s1', 'other', at(10, 0))])).toBe('[fill in]');
  });

  test('retro/AC-9 reads conclusion and runAttempt from the gh runs', () => {
    const file = path.join(tmp(), 'gh');
    const out = JSON.stringify([{ createdAt: at(10, 5), headSha: 'a', conclusion: 'success', runAttempt: 1 }]);
    writeFileSync(file, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(out)});\n`);
    chmodSync(file, 0o755);
    const runs = ghRuns({ METING_GH: file })(B);
    expect(runs).toEqual([{ t: ms(10, 5), conclusion: 'success', sha: 'a', runAttempt: 1 }]);
  });
});

describe('retro/AC-10 what was not measured says so', () => {
  const text = (metrics: Record<string, unknown>[], transcriptDir = tmp()): string =>
    retroText(
      retro({ measurementDir: metricsDir(metrics), transcriptDir, branch: B, runs: () => [ciRun(ms(10, 15), 'a')] }),
      B,
    );
  const refusal = { e: 'Refusal', s: 's5', b: B, a: 'main', k: 'git push', r: 'r-x', t: at(10, 10) };
  const signals = { e: 'Signals', s: 's5', b: B, a: 'reviewer', n: 0, ans: 0, o: 0, p: 0, t: at(10, 11) };

  test('retro/AC-10 sessions without tokens keep the CI rounds, the signals and the friction', () => {
    const out = text([event('s1', B, at(10, 0))]);
    expect(out).toContain(`\n\n${NO_TRANSCRIPT}\n\nCI rounds: 1 `);
    expect(out).toContain('\nSignals: 0 of 0 non-zero lines answered');
    expect(out).toContain('\n```text\n');
    for (const absent of ['Tokens per role', 'Total tokens', '$0.00', '0.00M', NO_SESSION, NO_ANSWERS])
      expect(out).not.toContain(absent);
  });

  test.each([
    ['a refusal', refusal],
    ['a stop without a package', signals],
  ])('retro/AC-10 without a branch session, %s prints the Signals line and the friction block', (_case, line) => {
    const out = text([line]);
    expect(out).toContain(`\n\n${NO_SESSION}\n\nSignals: `);
    expect(out).toContain('\n```text\n');
    expect(out).not.toContain(NO_ANSWERS);
  });

  test('retro/AC-10 the form follows and the command exits 0', () => {
    const result = run(['--branch', B, '--transcripts', tmp()], { METING_DIR: tmp() });
    expect(result.status).toBe(0);
    expect(result.stdout.endsWith(form('[fill in]'))).toBe(true);
    for (const absent of ['$0.00', '0.00M']) expect(result.stdout).not.toContain(absent);
  });
});

function fakeGh(runs: string[], shas: string[] = []): string {
  const file = path.join(tmp(), 'gh');
  const out = JSON.stringify(runs.map((createdAt, i) => ({ databaseId: i + 1, createdAt, headSha: shas[i] })));
  writeFileSync(file, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(out)});\n`);
  chmodSync(file, 0o755);
  return file;
}

function run(args: string[], env: Record<string, string | undefined>, cwd = root) {
  const result = spawnSync('node', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: undefined, METING_GH: undefined, METING_GH_TIMEOUT_MS: undefined, ...env }),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('retro/AC-4 the command', () => {
  test('retro/AC-4 prints the block of AC-3 for METING_DIR, --transcripts and a fake METING_GH', () => {
    const result = run(['--branch', B, '--transcripts', transcripts()], {
      METING_DIR: metricsDir(),
      METING_GH: fakeGh([at(10, 15), at(10, 16), at(20, 0)], ['a', 'a', 'b']),
    });
    expect(result.status).toBe(0);
    const friction = frictionText(frictionOf(metricsDir(), B), B).replace(/\n$/, '');
    expect(result.stdout).toBe(fixtureBlock(friction));
  });

  test('retro/AC-4 a failing gh gives unknown CI rounds and exit 0', () => {
    const result = run(['--branch', B, '--transcripts', transcripts()], {
      METING_DIR: metricsDir(),
      METING_GH: '/does/not/exist/gh',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('CI rounds: unknown');
  });

  test('retro/AC-4 without a metrics directory: zero sessions and exit 0', () => {
    const result = run(['--branch', B, '--transcripts', tmp()], {}, tmp());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('0 sessions on the branch');
    // CHANGED (retro/AC-10, ticket 69): no measurement at all says so.
    expect(result.stdout).toContain(NO_SESSION);
    expect(result.stdout).toContain(NO_ANSWERS);
  });

  test.each([
    [['--branch']],
    [['--branch', '']],
    [['--branch', '--x']],
    [['--transcripts']],
    [['--transcripts', '']],
    [['--transcripts', '-x']],
    [['--nope']],
  ])('retro/AC-4 usage error %j exits 1 with one stderr line', (args) => {
    const result = run(args, { METING_DIR: metricsDir() });
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stdout).toBe('');
  });

  test('retro/AC-4 a metrics variable under both names exits 1 with the error of envErrors', () => {
    const env = { METING_DIR: metricsDir(), METRICS_DIR: metricsDir() };
    const result = spawnSync('node', [script, '--branch', B], {
      cwd: root,
      encoding: 'utf8',
      env: { ...envWith(process.env, { METING_DIR: undefined }), ...env },
    });
    expect(result.status).toBe(1);
    const errors = envErrors(env);
    expect(errors.length).toBeGreaterThan(0);
    expect(result.stderr).toBe(errors.map((f) => `${f}\n`).join(''));
  });

  test('retro/AC-4 --help explains the numbers and the scope', () => {
    const { status, stdout } = run(['--help'], {});
    expect(status).toBe(0);
    for (const part of [
      'whole',
      'before the branch',
      'other branches',
      'another project directory',
      'role-gate refusals',
      'candidates',
      '## Retro',
    ])
      expect(stdout).toContain(part);
  });

  test('retro/AC-4 the source imports no process, network or dns module and calls no fetch', () => {
    // Through the AST (R-CODE-01): any string or template literal naming the module (import, import(), require()) and any
    // call of `fetch`, whatever the spacing; comments do not count. The fixtures prove the check recognizes each form.
    for (const forbidden of [
      "import { spawn } from 'node:child_process';",
      'const m = await import(`node:net`);',
      "const h = require('http');",
      "export * from 'https';",
      "import dns from 'node:dns';",
      'await fetch (url);',
      'await globalThis.fetch(url);',
    ])
      expect(forbiddenUses(forbidden), forbidden).not.toEqual([]);
    expect(forbiddenUses("// 'node:http' and fetch(url) in a comment\nconst x = 'nethttp';")).toEqual([]);
    expect(forbiddenUses(readFileSync(script, 'utf8'))).toEqual([]);
    // CHANGED (ticket 87, retro/AC-9): the skills line has its own file, under the same ban.
    expect(forbiddenUses(readFileSync(path.join(root, 'scripts/kit/retro-skills.mjs'), 'utf8'))).toEqual([]);
  });
});

const FORBIDDEN_MODULES = new Set(['child_process', 'net', 'http', 'https', 'dns']);

/** Module literals and `fetch` calls in a source, through the TypeScript AST. */
function forbiddenUses(text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (FORBIDDEN_MODULES.has(node.text.replace(/^node:/, ''))) found.push(node.text);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      if (name === 'fetch') found.push('fetch()');
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.mjs', text, ts.ScriptTarget.Latest, true));
  return found;
}

describe('retro/AC-5 metrics.mjs runs only as the entry point', () => {
  test('retro/AC-5 importing it prints nothing and calls no gh', () => {
    const log = path.join(tmp(), 'called');
    const gh = path.join(tmp(), 'gh');
    writeFileSync(
      gh,
      `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(log)}, 'yes');process.stdout.write('[]');\n`,
    );
    chmodSync(gh, 0o755);
    const target = path.join(root, 'scripts/kit/metrics.mjs');
    const result = spawnSync('node', ['--input-type=module', '-e', `await import(${JSON.stringify(target)});`], {
      cwd: root,
      encoding: 'utf8',
      env: envWith(process.env, { METING_DIR: metricsDir(), METING_GH: gh, METING_GH_TIMEOUT_MS: undefined }),
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    expect(existsSync(log)).toBe(false);
  });
});

describe('retro/AC-6 the documentation', () => {
  test('retro/AC-6 agent-doorloop names the command, what it reads and that whole branch sessions count', () => {
    const doc = readFileSync(path.join(root, 'docs/operations/agent-walkthrough.md'), 'utf8');
    expect(doc).toContain('node scripts/kit/retro.mjs');
    const paragraph = doc.split('\n\n').find((part) => part.startsWith('`node scripts/kit/retro.mjs')) ?? '';
    expect(paragraph).toMatch(/whole branch sessions/);
    expect(paragraph).toContain('agent-meting');
    expect(paragraph).toContain('transcripts');
  });

  test('retro/AC-6 the skill deliver names the command and `## Retro`', () => {
    const skill = readFileSync(path.join(root, '.claude/skills/deliver/pull-request.md'), 'utf8');
    expect(skill).toContain('node scripts/kit/retro.mjs --branch <branch>');
    expect(skill).toContain('## Retro');
  });
});
