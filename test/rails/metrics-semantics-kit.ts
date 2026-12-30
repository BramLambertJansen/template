import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

const root = process.cwd();
const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-semantics-'));
  temporary.push(dir);
  const storage = path.join(dir, 'metrics');
  const cwd = path.join(dir, 'repo');
  const sentinel = path.join(dir, 'gh-called');
  const gh = path.join(dir, 'gh');
  mkdirSync(storage);
  mkdirSync(path.join(cwd, '.git'), { recursive: true });
  writeFileSync(path.join(cwd, '.git', 'HEAD'), 'ref: refs/heads/feat/een\n');
  writeFileSync(
    gh,
    `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(sentinel)}, 'gh');process.stdout.write('[]');\n`,
  );
  chmodSync(gh, 0o755);
  return { dir, storage, cwd, gh, sentinel };
}

export type Fixture = ReturnType<typeof fixture>;

export function cli(f: Fixture, args: string[], storage = f.storage) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/kit/metrics.mjs'), ...args], {
    cwd: f.cwd,
    env: envWith(process.env, { METING_DIR: storage, METING_GH: f.gh, METING_GH_TIMEOUT_MS: '1000' }), // GEWIJZIGD (english-conversion-expand/AC-44, AC text holds)
    encoding: 'utf8',
    timeout: 2500,
  });
}

export function send(f: Fixture, event: Record<string, unknown>) {
  const result = spawnSync(process.execPath, [path.join(root, 'rails/hooks/metrics.mjs')], {
    input: JSON.stringify({ session_id: 'sessie', cwd: f.cwd, ...event }),
    env: envWith(process.env, { METING_DIR: f.storage, METING_GH: undefined, METING_GH_TIMEOUT_MS: undefined }), // GEWIJZIGD (english-conversion-expand/AC-44, AC text holds)
    encoding: 'utf8',
    timeout: 2500,
  });
  expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual({
    status: 0,
    stdout: '',
    stderr: '',
  });
}

export function json(f: Fixture): unknown {
  const result = cli(f, ['--json']);
  expect(result.status).toBe(0);
  const value: unknown = JSON.parse(result.stdout);
  return value;
}

export function log(f: Fixture): string {
  return readFileSync(path.join(f.storage, 'sessie.jsonl'), 'utf8');
}

export function noGh(f: Fixture) {
  expect(existsSync(f.sentinel)).toBe(false);
}

export function branch(f: Fixture, name: string) {
  writeFileSync(path.join(f.cwd, '.git', 'HEAD'), `ref: refs/heads/${name}\n`);
}

export function field(value: unknown, ...names: string[]): unknown {
  for (const name of names) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = Object.entries(value).find(([key]) => key === name)?.[1];
  }
  return value;
}
