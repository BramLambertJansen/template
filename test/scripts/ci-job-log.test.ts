import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

const flag = '--allow-escape-sequences';
const refusal = `the response contains terminal escape sequences; pass ${flag} to output it anyway`;
const endpoint = 'repos/example/template/actions/jobs/42/logs';
const color = '\x1b[1;31mFAIL\x1b[0m\tcase';
const sha = 'a'.repeat(40);
const repo = { full_name: 'example/template' };
const pr = { number: 7, state: 'open', merged: false, base: { ref: 'main', repo }, head: { ref: 'fix', repo, sha } };

const git = `#!/bin/sh
case "$1" in
  rev-parse) echo ${sha} ;;
  config) echo https://github.com/example/template.git ;;
  branch) echo fix ;;
  *) exit 1 ;;
esac
`;

const gh = `#!/bin/sh
echo "$*" >> "$CALLS"
if [ "$MODE" != json ]; then
  case "$2" in
    */pulls/7) echo '${JSON.stringify(pr)}'; exit 0 ;;
    */runs[?]*) echo '{"workflow_runs":[{"id":1,"name":"CI","conclusion":"failure","status":"completed"}]}'; exit 0 ;;
    */jobs[?]*) printf '{"jobs":[{"id":%s,"name":"test","conclusion":"failure"}]}' "$JOB_ID"; exit 0 ;;
  esac
fi
case "$MODE:$*" in
  plain:*|retry:*${flag}*) printf '%s' "$LOG"; exit 0 ;;
  other:*) printf 'unrelated: ' >&2 ;;
esac
echo '${refusal}' >&2
if [ "$MODE" = status ]; then exit 2; fi
exit 1
`;

type Reader = 'shadow' | 'red';

function read(reader: Reader, mode: string) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-job-log-'));
  const calls = join(dir, 'calls');
  try {
    writeFileSync(join(dir, 'git'), git, { mode: 0o755 });
    writeFileSync(join(dir, 'gh'), gh, { mode: 0o755 });
    const shadow = `import {jobLog, pullRequest} from './scripts/kit/github-evidence.mjs';
      try { process.stdout.write(${mode === 'json' ? 'pullRequest' : 'jobLog'}('example/template', 42)) }
      catch (error) { console.error(error.message); process.exitCode = 1 }`;
    const args = reader === 'red' ? ['scripts/kit/pr-log.mjs', '7'] : ['--input-type=module', '-e', shadow];
    const result = spawnSync(process.execPath, args, {
      encoding: 'utf8',
      timeout: 10000,
      env: {
        PATH: dir,
        MODE: mode,
        JOB_ID: mode === 'invalid' ? '-1' : '42',
        CALLS: calls,
        LOG: `${color}\r\nnext\n\x1b[2J\x1b]0;title\x07\rX\x7f\x9b`,
      },
    });
    const requests = readFileSync(calls, 'utf8').trim().split('\n');
    return { ...result, requests, logs: requests.filter((line) => line.includes('/logs')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.each<Reader>(['red', 'shadow'])('ci-log/AC-10 %s reader', (reader) => {
  test.each(['plain', 'retry'])('%s keeps color and filters terminal commands', (mode) => {
    const result = read(reader, mode);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.logs[0]).toBe(`api ${endpoint}`);
    expect(result.logs).toHaveLength(mode === 'plain' ? 1 : 2);
    if (mode === 'retry') expect(result.logs[1]?.split(' ').sort()).toEqual(['api', endpoint, flag].sort());
    expect(result.stdout).toContain(`${color}${reader === 'red' ? '\n' : '\r\n'}next\n`);
    const rest = result.stdout.replace(color, '').replaceAll('\r\n', '\n');
    expectAbsent(rest.replaceAll('\n', ''), /\p{Cc}/u, { recognizes: ['\x1b', '\x07', '\r', '\x7f', '\x9b'] });
  });

  test.each(['other', 'status', 'failed'])('%s preserves unreadable log outcome', (mode) => {
    const result = read(reader, mode);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(
      `${reader === 'red' ? 'GitHub cannot be read' : 'GitHub log is not readable'}: ${endpoint}`,
    );
    expect(result.logs).toHaveLength(mode === 'failed' ? 2 : 1);
    expect(result.logs[0]).toBe(`api ${endpoint}`);
    if (mode === 'failed') expect(result.logs[1]).toContain(flag);
  });

  test('never retries JSON on the same refusal', () => {
    const result = read(reader, 'json');
    expect(result.status).toBe(1);
    expect(result.requests).toEqual([`api repos/example/template/pulls/${reader === 'red' ? '7' : '42'}`]);
  });
});

test('ci-log/AC-10 red reader rejects a negative job id before reading its log', () => {
  const result = read('red', 'invalid');
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe('GitHub cannot be read: repos/example/template/actions/jobs/-1/logs');
  expect(result.logs).toEqual([]);
});
