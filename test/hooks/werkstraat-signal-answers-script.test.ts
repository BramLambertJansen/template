import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec signal-answers AC-13: the real hook `node rails/hooks/werkstraat.mjs subagent-stop` on a temporary git repository
// with a package of its head in `.reviewpakket/` and METING_DIR set to a temporary folder (as werkstraat-script.test.ts).
const root = process.cwd();
const BLOCK_REASON = 'answer every non-zero line of ## Signals';

const PACKAGE = [
  '# Review package feat-x',
  '',
  '## Signals',
  '',
  'Counts, not findings; the reviewer answers each non-zero line.',
  '',
  '- lint suppressions added: 0',
  '- tests changed: 2 (a.test.ts, b.test.ts)',
  '- lockfile: not changed',
  '',
  '## Log',
  '',
].join('\n');

/** A temporary repository on branch feat/x with the package of its head; returns it with a fresh metrics folder. */
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'werkstraat-signals-'));
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tmp' }));
  git('init', '-b', 'feat/x');
  git('add', '.');
  git('commit', '-m', 'init');
  const head = git('rev-parse', 'HEAD').stdout.trim();
  mkdirSync(path.join(dir, '.reviewpakket'));
  writeFileSync(path.join(dir, '.reviewpakket', `feat-x-${head.slice(0, 7)}.md`), PACKAGE);
  return { dir, metrics: mkdtempSync(path.join(tmpdir(), 'werkstraat-signals-meting-')) };
}

function stop(report: string) {
  const { dir, metrics } = fixture();
  const payload = { agent_type: 'reviewer', cwd: dir, session_id: 'sess-signals', last_assistant_message: report };
  const result = spawnSync('node', [path.join(root, 'rails/hooks/werkstraat.mjs'), 'subagent-stop'], {
    cwd: root,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, METING_DIR: metrics },
  });
  const lines = readdirSync(metrics)
    .filter((name) => name.endsWith('.jsonl'))
    .flatMap((name) => readFileSync(path.join(metrics, name), 'utf8').split('\n'))
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line));
  return { status: result.status, stdout: result.stdout, lines };
}

const isSignals = (line: unknown): boolean =>
  typeof line === 'object' && line !== null && 'e' in line && line.e === 'Signals';

describe('signal-answers/AC-13: the real subagent-stop hook', () => {
  test('signal-answers/AC-13: a report that leaves a non-zero line unanswered is blocked with the AC-5 reason', () => {
    const result = stop('## Bevindingen\n\nNo blocking findings.\n');

    expect(result.status).toBe(0);
    const decision: unknown = JSON.parse(result.stdout);
    expect(decision).toMatchObject({ decision: 'block' });
    expect(result.stdout).toContain(BLOCK_REASON);
    expect(result.stdout).toContain('tests changed');
  });

  test('signal-answers/AC-13: one Signals metrics line with p 1 is written to the session file', () => {
    const signals = stop('## Bevindingen\n\nNo blocking findings.\n').lines.filter(isSignals);

    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ e: 'Signals', n: 1, ans: 0, o: 0, p: 1 });
  });

  test('signal-answers/AC-13: a report that answers every line is not blocked on signals', () => {
    const result = stop('## Bevindingen\n\nNo blocking findings.\n\ntests changed: Circumvention: none\n');

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(BLOCK_REASON);
    expect(result.lines.filter(isSignals)).toHaveLength(1);
    expect(result.lines.find(isSignals)).toMatchObject({ n: 1, ans: 1, p: 1 });
  });
});
