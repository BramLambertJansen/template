import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { branch, cli, fixture, field, type Fixture } from './metrics-semantics-kit.ts';

// meting-kerncijfers/AC-2: findings from the review (without a branch, subagents versus ordinary commands).
const BRANCH = 'feat/core';

function write(f: Fixture, lines: Record<string, unknown>[]) {
  const textLines = lines.map((r) => JSON.stringify({ s: 'sessie', b: BRANCH, a: 'main-session', ...r }));
  writeFileSync(path.join(f.storage, 'sessie.jsonl'), textLines.join('\n') + '\n');
}

test('meting-kerncijfers/AC-2: --pr-table without --branch gives an error message and exit 1, no gh call', () => {
  const f = fixture();
  write(f, [{ e: 'Stop', t: '2026-10-15T10:00:00.000Z' }]);
  for (const args of [['--pr-table'], ['--pr-table', '--branch'], ['--pr-table', '--branch', '']]) {
    const r = cli(f, args);
    expect(r.status, args.join(' ')).toBe(1);
    expect(r.stderr).toMatch(/--branch/);
    expect(r.stdout).toBe('');
  }
});

test('meting-kerncijfers/AC-2: an Agent or Task call alone is no refusal; a Bash or Read with key agent is', () => {
  const f = fixture();
  branch(f, BRANCH);
  write(f, [
    { e: 'PreToolUse', t: '2026-10-15T10:00:00.000Z', tool: 'Agent', id: 'a1', k: 'agent reviewer' },
    { e: 'PreToolUse', t: '2026-10-15T10:00:01.000Z', tool: 'Task', id: 'a2', k: 'agent' },
    { e: 'PreToolUse', t: '2026-10-15T10:00:02.000Z', tool: 'Bash', id: 'b1', k: 'agent' },
    { e: 'PreToolUse', t: '2026-10-15T10:00:03.000Z', tool: 'Read', id: 'b2', k: 'agent x' },
  ]);
  const r = cli(f, ['--pr-table', '--json', '--branch', BRANCH]);
  expect(r.status).toBe(0);
  expect(field(JSON.parse(r.stdout), 'prTable', 'refusals')).toBe(2);
});
