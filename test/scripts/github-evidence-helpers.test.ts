import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { logLines as evidenceLogLines, ZONDER_BIN } from '../../scripts/kit/github-evidence.mjs';
import { foutUittreksel } from '../../scripts/kit/pr-log.mjs';
import * as prMerge from '../../scripts/kit/pr-merge.mjs';
import { shadowLines } from '../../scripts/kit/pr-verify.mjs';

// Follow-up of PR #1221: github-evidence.mjs is the one home of the job-log normalisation (`logLines`) and of
// `ZONDER_BIN` (PATH without node_modules/.bin), and its own `gh` reads (`github()`, `jobLog()`) use that PATH.
const EVIDENCE = path.resolve(import.meta.dirname, '../../scripts/kit/github-evidence.mjs');
const REPOSITORY = 'example/template';
const ROOTS: string[] = [];

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Calls the exported `logLines` of github-evidence.mjs. */
function logLines(log: string): unknown {
  expect(evidenceLogLines, 'github-evidence.mjs exports logLines').toBeTypeOf('function');
  return evidenceLogLines(log);
}

/** A pull request answer whose head branch names the `gh` that gave it. */
function pullRequestJson(marker: string): string {
  const repo = { full_name: REPOSITORY };
  return JSON.stringify({
    number: 7,
    state: 'open',
    merged: false,
    merge_commit_sha: null,
    base: { ref: 'main', repo },
    head: { ref: marker, sha: 'a'.repeat(40), repo },
  });
}

function writeGh(dir: string, marker: string): void {
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'gh');
  writeFileSync(target, `#!/bin/sh\nprintf '%s' '${pullRequestJson(marker)}'\n`);
  chmodSync(target, 0o755);
}

/** A planted `gh` in node_modules/.bin first on PATH, the real `gh` after it, like PATH under `pnpm run`. */
function plantedPath(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'github-evidence-helpers-'));
  ROOTS.push(root);
  const planted = path.join(root, 'node_modules', '.bin');
  const real = path.join(root, 'real-bin');
  writeGh(planted, 'planted');
  writeGh(real, 'real');
  return [planted, real, process.env['PATH'] ?? ''].join(path.delimiter);
}

/** Runs `body` as a module that has github-evidence.mjs imported as `evidence`, with the given PATH. */
function runWithPath(pathValue: string, body: string, extraEnv: Record<string, string> = {}) {
  const source = `import * as evidence from ${JSON.stringify(pathToFileURL(EVIDENCE).href)};\n${body}`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, PATH: pathValue, ...extraEnv },
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

describe('logLines: one normalisation of a job log', () => {
  test('drops a leading BOM', () => {
    expect(logLines('﻿first\nsecond')).toStrictEqual(['first', 'second']);
  });

  test('splits CRLF and drops the trailing carriage return of each line', () => {
    expect(logLines('one\r\ntwo\r\nthree')).toStrictEqual(['one', 'two', 'three']);
  });

  test('drops a GitHub timestamp with a fraction', () => {
    expect(logLines('2026-11-30T09:12:00.1234567Z ##[error]boom')).toStrictEqual(['##[error]boom']);
  });

  test('drops a GitHub timestamp without a fraction', () => {
    expect(logLines('2026-11-30T09:12:00Z FAIL  a.test.ts')).toStrictEqual(['FAIL  a.test.ts']);
  });

  test('drops a bare timestamp on an otherwise empty line', () => {
    expect(logLines('2026-11-30T09:12:00.5Z\r\nnext')).toStrictEqual(['', 'next']);
  });

  test('leaves a line without timestamp as it is', () => {
    expect(logLines('plain line  with  spaces')).toStrictEqual(['plain line  with  spaces']);
  });

  test('does not strip a first word that only ends in Z (the old loose ^\\S+Z prefix would)', () => {
    expect(logLines('XYZ foo\nBUZZ bar')).toStrictEqual(['XYZ foo', 'BUZZ bar']);
  });

  test('BOM, CRLF and timestamps together', () => {
    const log = '﻿2026-11-30T09:12:00.1Z a\r\n2026-11-30T09:12:01Z b\r\nXYZ c\r\n';
    expect(logLines(log)).toStrictEqual(['a', 'b', 'XYZ c', '']);
  });
});

describe('ZONDER_BIN lives in github-evidence.mjs', () => {
  test('github-evidence.mjs exports ZONDER_BIN', () => {
    expect(ZONDER_BIN, 'github-evidence.mjs exports ZONDER_BIN').toBeTypeOf('object');
  });

  test('pr-merge.mjs no longer exports its own ZONDER_BIN', () => {
    expect(Reflect.has(prMerge, 'ZONDER_BIN')).toBe(false);
  });

  test('ZONDER_BIN.PATH has no node_modules/.bin entry when PATH starts with one', () => {
    const result = runWithPath(
      plantedPath(),
      'process.stdout.write(JSON.stringify(evidence.ZONDER_BIN?.PATH ?? null));',
    );
    expect(result.status, result.err).toBe(0);
    const zonderPath: unknown = JSON.parse(result.out);
    expect(zonderPath, 'ZONDER_BIN.PATH is a string').toBeTypeOf('string');
    const entries = String(zonderPath).split(path.delimiter);
    expect(entries.filter((entry) => /(?:^|\/)node_modules\/\.bin\/?$/.test(entry))).toStrictEqual([]);
    expect(entries.some((entry) => entry.endsWith(`${path.sep}real-bin`))).toBe(true);
  });

  test('ZONDER_BIN.PATH keeps only absolute entries: no empty, ".", "./bin" or "bin" entry', () => {
    const result = runWithPath(
      ['', '.', './bin', 'bin', plantedPath(), ''].join(path.delimiter),
      'process.stdout.write(JSON.stringify(evidence.ZONDER_BIN?.PATH ?? null));',
    );
    expect(result.status, result.err).toBe(0);
    const zonderPath: unknown = JSON.parse(result.out);
    expect(zonderPath, 'ZONDER_BIN.PATH is a string').toBeTypeOf('string');
    const entries = String(zonderPath).split(path.delimiter);
    expect(entries.filter((entry) => !path.isAbsolute(entry))).toStrictEqual([]);
    expect(entries.filter((entry) => /(?:^|\/)node_modules\/\.bin\/?$/.test(entry))).toStrictEqual([]);
    expect(entries.some((entry) => entry.endsWith(`${path.sep}real-bin`))).toBe(true);
  });

  test.each([
    ['an empty entry', '', '.'],
    ['a "." entry', '.', '.'],
    ['a "./bin" entry', './bin', 'bin'],
    ['a "bin" entry', 'bin', 'bin'],
  ])('a gh in the working directory does not answer with %s on PATH', (_name, entry, subdir) => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'github-evidence-cwd-'));
    ROOTS.push(cwd);
    writeGh(path.join(cwd, subdir), 'planted-in-cwd');
    const realBin = path.join(cwd, 'real-bin');
    writeGh(realBin, 'real');
    const result = runWithPath(
      [entry, realBin].join(path.delimiter),
      `process.chdir(${JSON.stringify(cwd)});\nprocess.stdout.write(evidence.pullRequest('${REPOSITORY}', 7).branch);`,
    );
    expect(result.status, result.err).toBe(0);
    expect(result.out).toBe('real');
  });

  test('fails closed: with no absolute entry on PATH a gh in the working directory does not answer', () => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'github-evidence-cwd-'));
    ROOTS.push(cwd);
    writeGh(cwd, 'planted-in-cwd');
    writeGh(path.join(cwd, 'bin'), 'planted-in-cwd');
    const ghConfig = mkdtempSync(path.join(tmpdir(), 'github-evidence-ghconfig-'));
    ROOTS.push(ghConfig);
    // Hermetic: a system gh (default path) can neither authenticate nor reach a real host.
    const result = runWithPath(
      'bin',
      `process.chdir(${JSON.stringify(cwd)});\nprocess.stdout.write(evidence.pullRequest('${REPOSITORY}', 7).branch);`,
      {
        GH_TOKEN: '',
        GITHUB_TOKEN: '',
        GH_ENTERPRISE_TOKEN: '',
        GH_HOST: 'gh.invalid',
        GH_CONFIG_DIR: ghConfig,
      },
    );
    expect(result.out).not.toContain('planted-in-cwd');
    expect(result.status).not.toBe(0);
    expect(result.err).toContain('GitHub evidence is not readable');
  });

  test('ZONDER_BIN.PATH is never an empty string when no PATH entry survives', () => {
    const result = runWithPath('.:bin', 'process.stdout.write(JSON.stringify(evidence.ZONDER_BIN?.PATH ?? null));');
    expect(result.status, result.err).toBe(0);
    expect(JSON.parse(result.out), 'an empty PATH makes execFileSync search the working directory').not.toBe('');
  });
});

describe('github() and jobLog() skip a gh planted in node_modules/.bin', () => {
  test('jobLog reads through the gh after node_modules/.bin', () => {
    const result = runWithPath(plantedPath(), `process.stdout.write(evidence.jobLog('${REPOSITORY}', 42));`);
    expect(result.status, result.err).toBe(0);
    expect(result.out).toContain('"ref":"real"');
    expect(result.out).not.toContain('"ref":"planted"');
  });

  test('pullRequest (via github()) reads through the gh after node_modules/.bin', () => {
    const result = runWithPath(plantedPath(), `process.stdout.write(evidence.pullRequest('${REPOSITORY}', 7).branch);`);
    expect(result.status, result.err).toBe(0);
    expect(result.out).toBe('real');
  });
});

describe('the log readers use the shared normalisation', () => {
  const CRLF_LOG = '﻿2026-11-30T09:12:00.1Z schaduw: first\r\n2026-11-30T09:12:01Z schaduw: second\r\nother\r\n';

  test('shadowLines on a CRLF log gives lines without a carriage return', () => {
    expect(shadowLines(CRLF_LOG)).toStrictEqual(['schaduw: first', 'schaduw: second']);
  });

  test('shadowLines does not strip a first word that only ends in Z', () => {
    expect(shadowLines('XYZ schaduw: not a hit\nschaduw: hit')).toStrictEqual(['schaduw: hit']);
  });

  test('foutUittreksel on a CRLF log gives lines without a carriage return', () => {
    const lines = foutUittreksel('2026-11-30T09:12:00Z a\r\n2026-11-30T09:12:01Z ##[error]boom\r\nb\r\n');
    expect(lines).toStrictEqual(['a', '##[error]boom']);
    expect(lines.filter((line) => line.includes('\r'))).toStrictEqual([]);
  });

  test('foutUittreksel keeps a first word that only ends in Z', () => {
    expect(foutUittreksel('XYZ foo\n##[error]boom')).toStrictEqual(['XYZ foo', '##[error]boom']);
  });
});
