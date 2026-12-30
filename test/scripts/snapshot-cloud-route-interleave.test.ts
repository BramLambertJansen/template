import { execFileSync, spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { snapshotBlocks } from '../../scripts/kit/snapshot-from-ci.mjs';

// Root cause of "The sha256 of db/schema.snapshot.sql does not match the job log" (PR #1482, job 154943660630): the
// Actions log interleaves stdout and stderr of a step per line, so a foreign line (there `[ELIFECYCLE] Command failed
// with exit code 1.`, from pnpm on stderr) landed inside the printed file, before the end marker. The plain-text block
// cannot tell a foreign line from content. The blocks are therefore printed as numbered base64 lines that the reader
// picks out of the log, whatever is mixed in between.
const root = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SNAPSHOT = [
  '--',
  '-- PostgreSQL database dump',
  '',
  "CHECK (name !~ '[\\u0001-\\u001f]'),",
  '\twith a tab, trailing space ',
  '::not-a-command::',
  '##[group]looks like a workflow command',
  'a secret-looking *** value',
  'x'.repeat(5000),
  '',
  '',
].join('\n');
const TS = 'export const a = 1;\n';

function printed(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'snapshot-interleave-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'scripts/kit'), { recursive: true });
  mkdirSync(path.join(dir, 'fixture'));
  mkdirSync(path.join(dir, 'db'));
  mkdirSync(path.join(dir, 'src/api/db'), { recursive: true });
  mkdirSync(path.join(dir, 'src/core/api/db'), { recursive: true });
  writeFileSync(path.join(dir, 'fixture/core-schema.ts'), 'export const b = 1;\n');
  writeFileSync(path.join(dir, 'src/core/api/db/schema.ts'), 'old\n');
  writeFileSync(
    path.join(dir, 'scripts/check-snapshot.sh'),
    readFileSync(path.join(root, 'scripts/check-snapshot.sh')),
  );
  writeFileSync(
    path.join(dir, 'scripts/runner.sh'),
    '#!/bin/bash\nmkdir -p .runner-output/gen\ncp fixture/schema.snapshot.sql .runner-output/gen/\ncp fixture/schema.ts .runner-output/gen/\ncp fixture/core-schema.ts .runner-output/gen/\n',
  );
  chmodSync(path.join(dir, 'scripts/runner.sh'), 0o755);
  writeFileSync(path.join(dir, 'scripts/kit/migration-order.mjs'), '');
  writeFileSync(path.join(dir, 'fixture/schema.snapshot.sql'), SNAPSHOT);
  writeFileSync(path.join(dir, 'fixture/schema.ts'), TS);
  writeFileSync(path.join(dir, 'db/schema.snapshot.sql'), 'old\n');
  writeFileSync(path.join(dir, 'src/api/db/schema.ts'), 'old\n');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  const result = spawnSync('bash', ['scripts/check-snapshot.sh'], {
    cwd: dir,
    encoding: 'utf8',
    env: { HOME: dir, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, GITHUB_ACTIONS: 'true' },
  });
  return result.stdout;
}

test('foreign lines inside the printed blocks and masked tokens do not break the round trip', () => {
  const lines = printed().split('\n');
  const begin = lines.findIndex((line) => line.startsWith('>>> snapshot-from-ci begin db/schema.snapshot.sql'));
  const end = lines.findIndex((line) => line.startsWith('<<< snapshot-from-ci end db/schema.snapshot.sql'));
  const middle = Math.floor((begin + end) / 2);
  lines.splice(end, 0, '[ELIFECYCLE] Command failed with exit code 1.');
  lines.splice(middle, 0, '##[warning]interleaved');
  lines.splice(begin + 1, 0, 'stderr noise');
  const log = lines.map((line) => `2026-12-18T06:13:05.3222447Z ${line}`).join('\n');

  expect(snapshotBlocks(log)).toStrictEqual({
    'db/schema.snapshot.sql': SNAPSHOT,
    'src/api/db/schema.ts': TS,
    'src/core/api/db/schema.ts': 'export const b = 1;\n',
  });
});

function b64Log(path: string, text: string, order: (lines: string[]) => string[]): string {
  const hash = createHash('sha256').update(text).digest('hex');
  const chunks = (
    Buffer.from(text)
      .toString('base64')
      .match(/.{1,16}/gu) ?? []
  ).map((chunk, index) => `snapshot-from-ci b64 ${path} ${String(index)} ${chunk}`);
  return [
    `>>> snapshot-from-ci begin ${path} sha256=${hash}`,
    ...order(chunks),
    `<<< snapshot-from-ci end ${path}`,
  ].join('\n');
}

test('shuffled base64 lines still parse', () => {
  const path = 'db/schema.snapshot.sql';
  const log = b64Log(path, SNAPSHOT, (lines) => lines.toReversed());
  expect(snapshotBlocks(log)).toStrictEqual({ [path]: SNAPSHOT });
});

test('a gap or a duplicate in the numbered lines is rejected with its own message', () => {
  const path = 'db/schema.snapshot.sql';
  const gap = b64Log(path, SNAPSHOT, (lines) => lines.filter((_, index) => index !== 1));
  const duplicate = b64Log(path, SNAPSHOT, (lines) => [...lines, lines[0] ?? '']);
  expect(() => snapshotBlocks(gap)).toThrow(/gap or a duplicate/u);
  expect(() => snapshotBlocks(duplicate)).toThrow(/gap or a duplicate/u);
});
