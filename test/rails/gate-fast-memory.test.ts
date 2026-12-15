import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { snelleGates } from '../../scripts/kit/gate-fast.mjs';
import { envWithout } from '../support/env-pairs.ts'; // CHANGED (english-conversion-expand/AC-44)

/** Wide window: on a slow host the second heavy gate reports well within this time; run serially it never comes. */
const WINDOW_MS = 3000;
const env = envWithout(process.env, 'GATE_WEINIG_GEHEUGEN'); // CHANGED (english-conversion-expand/AC-44)

function run(memoryGiB: number, red = '') {
  const dir = mkdtempSync(path.join(tmpdir(), 'gate-memory-'));
  try {
    const hook = path.join(dir, 'memory.mjs');
    // Total and available memory and CPU load fixed (scripts/kit/geheugen.mjs); GATE_WEINIG_GEHEUGEN is filtered out of
    // env.
    writeFileSync(
      hook,
      `import os from 'node:os';
const bytes = ${String(memoryGiB)} * 1024 ** 3;
Object.defineProperty(process, 'availableMemory', { value: () => bytes });
Object.defineProperty(os, 'totalmem', { value: () => bytes });
Object.defineProperty(os, 'loadavg', { value: () => [0, 0, 0] });`,
    );
    const stub = path.join(dir, 'pnpm');
    writeFileSync(
      stub,
      `#!${process.execPath}
const fs = require('node:fs');
const script = process.argv[2];
const root = process.env.GATE_MEMORY_FIXTURE;
fs.appendFileSync(root + '/calls', script + '\\n');
if (script !== 'lint' && script !== 'test:unit') process.exit(0);
let owner = false;
try { fs.mkdirSync(root + '/heavy'); owner = true; }
catch (error) { if (error.code !== 'EEXIST') throw error; fs.writeFileSync(root + '/overlap', 'yes'); }
// The first heavy gate waits until the second reports (overlap) or until the wide window is over; no fixed 200 ms.
const start = Date.now();
const tick = () => {
  if (owner && !fs.existsSync(root + '/overlap') && Date.now() - start < ${String(WINDOW_MS)}) return setTimeout(tick, 20);
  if (owner) fs.rmdirSync(root + '/heavy');
  process.exit(script === process.env.GATE_MEMORY_RED ? 2 : 0);
};
tick();
`,
    );
    chmodSync(stub, 0o755);
    const result = spawnSync(process.execPath, ['--import', hook, 'scripts/kit/gate-fast.mjs'], {
      encoding: 'utf8',
      env: { ...env, PATH: `${dir}:${process.env.PATH ?? ''}`, GATE_MEMORY_FIXTURE: dir, GATE_MEMORY_RED: red },
    });
    return {
      ...result,
      overlap: existsSync(path.join(dir, 'overlap')),
      calls: readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('low memory: lint and tests do not overlap; all fast gates run once', () => {
  const result = run(1);
  expect(result.status).toBe(0);
  expect(result.overlap).toBe(false);
  expect(result.calls.toSorted()).toStrictEqual(snelleGates().toSorted());
}, 30_000);

test('enough memory: the existing parallel heavy lanes stay available', () => {
  // Memory and load fixed in the hook, no override: the real decision of weinigGeheugen is tested.
  const result = run(64);
  expect(result.status).toBe(0);
  expect(result.overlap).toBe(true);
}, 30_000);

test('with low memory too, a failed test stays red and the other checks run', () => {
  const result = run(1, 'test:unit');
  expect(result.status).toBe(1);
  expect(result.overlap).toBe(false);
  expect(result.calls.toSorted()).toStrictEqual(snelleGates().toSorted());
  expect(result.stdout).toContain('gate:fast red: test:unit');
}, 30_000);
