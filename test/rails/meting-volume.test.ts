import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)
import { branch, cli, fixture, veld, type Fixture } from './meting-semantiek-kit';

// meting-volume (issue #412): large metrics files may not crash or slow down quadratically.
const BRANCH = 'feat/volume';
const BASIS = Date.parse('2026-10-15T10:00:00.000Z');
const root = process.cwd();

/** Like `cli` from the kit, but with a generous timeout for large input. */
function groot(f: Fixture, args: string[]) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/kit/meting.mjs'), ...args], {
    cwd: f.cwd,
    env: envWith(process.env, { METING_DIR: f.opslag, METING_GH: f.gh, METING_GH_TIMEOUT_MS: '1000' }), // GEWIJZIGD (english-conversion-expand/AC-44)
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function bestand(f: Fixture, naam: string, regels: Record<string, unknown>[]) {
  writeFileSync(path.join(f.opslag, `${naam}.jsonl`), regels.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

test('meting-volume AC-1: --pr-tabel does not crash on 150.000 events over 150 sessions and counts correctly', () => {
  const f = fixture();
  branch(f, BRANCH);
  for (let i = 0; i < 150; i += 1) {
    const s = `session-${String(i).padStart(3, '0')}`;
    const regels = Array.from({ length: 1000 }, (_, j) => ({
      e: 'Stop',
      s,
      b: BRANCH,
      t: new Date(BASIS + (i * 1000 + j) * 1000).toISOString(),
    }));
    bestand(f, s, regels);
  }

  const result = groot(f, ['--pr-tabel', '--json', '--branch', BRANCH]);

  expect(result.stderr).not.toMatch(/Maximum call stack|RangeError/);
  expect(result.status).toBe(0);
  const data: unknown = JSON.parse(result.stdout);
  expect(veld(data, 'prTabel', 'doorlooptijd')).toBe(149_999);
  expect(veld(data, 'prTabel', 'reviewrondes')).toBe(0);
});

test('meting-volume AC-2: one session with 40.000 events is processed linearly', () => {
  const f = fixture();
  const regels = Array.from({ length: 40_000 }, (_, j) => ({
    e: 'Stop',
    s: 'large',
    b: BRANCH,
    t: new Date(BASIS + j * 1000).toISOString(),
  }));
  bestand(f, 'large', regels);

  const start = performance.now();
  const result = groot(f, ['--json', '--branch', BRANCH]);
  const ms = performance.now() - start;

  expect(result.status).toBe(0);
  const data: unknown = JSON.parse(result.stdout);
  expect(veld(data, 'sessies', 'large', 'beurten')).toBe(40_000);
  expect(veld(data, 'sessies', 'large', 'branches', BRANCH, 'beurten')).toBe(40_000);
  expect(ms).toBeLessThan(3000);
});

// CHANGED (ADR 0091): the effect counters are gone from the metrics; the expected count no longer names them.

test('meting-volume AC-3: mixed events give unchanged counts per session and branch', () => {
  const f = fixture();
  bestand(f, 'sessie', [
    { e: 'UserPromptSubmit', b: 'feat/a' },
    { e: 'UserPromptSubmit', b: 'feat/a' },
    { e: 'PermissionRequest', b: 'feat/a', m: 'default', k: 'git push' },
    { e: 'PreToolUse', b: 'feat/a', id: 'p1', k: 'git push', tool: 'Bash' },
    { e: 'PermissionDenied', b: 'feat/a', id: 'd1', k: 'rm', tool: 'Bash' },
    { e: 'PreToolUse', b: 'feat/a', id: 'd1', k: 'rm', tool: 'Bash' },
    { e: 'PreToolUse', b: 'feat/a', id: 'ok1', k: 'git push', tool: 'Bash' },
    { e: 'PostToolUse', b: 'feat/a', id: 'ok1', k: 'git push', tool: 'Bash' },
    { e: 'Stop', b: 'feat/a' },
    { e: 'UserPromptSubmit', b: 'feat/b' },
    { e: 'PermissionRequest', b: 'feat/b', m: 'plan', k: 'Edit' },
    { e: 'Stop', b: 'feat/b' },
    { e: 'Stop', b: 'feat/b' },
    { e: 'PreToolUse', b: 'feat/b', id: 'ok2', k: 'git push', tool: 'Bash' },
    { e: 'PostToolUse', b: 'feat/b', id: 'ok2', k: 'git push', tool: 'Bash' },
  ]);

  const result = cli(f, ['--json']);

  expect(result.status).toBe(0);
  const data: unknown = JSON.parse(result.stdout);
  // CHANGED (spec agents-leveren, PR-1): the counts per role are next to weigeringenPerSleutel; the rest is the same.
  expect(veld(data, 'sessies', 'sessie')).toEqual({
    prompts: 2,
    promptsPerSleutel: { 'git push': 1, Edit: 1 },
    promptsPerModus: { default: 1, plan: 1 },
    weigeringen: 2,
    weigeringenPerSleutel: { 'git push': 1, rm: 1 },
    weigeringenPerRol: { onbekend: 2 },
    subagentsPerRol: {},
    beurten: 3,
    eigenaarberichten: 2,
    pushes: 2,
    ciRondes: 'onbekend',
    branches: {
      'feat/a': {
        prompts: 1,
        promptsPerSleutel: { 'git push': 1 },
        promptsPerModus: { default: 1 },
        weigeringen: 2,
        weigeringenPerSleutel: { 'git push': 1, rm: 1 },
        weigeringenPerRol: { onbekend: 2 },
        subagentsPerRol: {},
        beurten: 1,
        eigenaarberichten: 1,
        pushes: 1,
        ciRondes: 'onbekend',
      },
      'feat/b': {
        prompts: 1,
        promptsPerSleutel: { Edit: 1 },
        promptsPerModus: { plan: 1 },
        weigeringen: 0,
        weigeringenPerSleutel: {},
        weigeringenPerRol: {},
        subagentsPerRol: {},
        beurten: 2,
        eigenaarberichten: 1,
        pushes: 1,
        ciRondes: 'onbekend',
      },
    },
  });
});
