import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

const root = path.join(import.meta.dirname, '../..');
const password = `snapshot-fixture-${randomUUID()} @`;
const encodedPassword = encodeURIComponent(password);
const url = `postgres://u:${encodedPassword}@127.0.0.1:1/test`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runGenerator(args = ['scripts/db-introspect.mjs']) {
  const dir = mkdtempSync(path.join(tmpdir(), 'db-introspect-error-'));
  dirs.push(dir);
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { MIGRATOR_DATABASE_URL: url, RUNNER_OUTPUT_DIR: dir },
  });
  return { result, errorFile: path.join(dir, 'gen/schema-error.txt') };
}

test('when db-introspect fails, it writes the message to schema-error.txt and still ends with an error', () => {
  const { result, errorFile } = runGenerator();
  const message = 'connect ECONNREFUSED 127.0.0.1:1';

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Error: ${message}`);
  expect(readFileSync(errorFile, 'utf8').trimEnd()).toBe(message);
});

test('the error file holds no password and no connection string', () => {
  // Make pg include credentials in a controlled error, then run the same generator entry point.
  const source = `
import pg from 'pg';

pg.Client.prototype.connect = async function () {
  const url = process.env.MIGRATOR_DATABASE_URL;
  const password = new URL(url).password;
  throw new Error(['Connection failed', url, password, decodeURIComponent(password)].join('\\n'));
};

await import('./scripts/db-introspect.mjs');
`;
  const { result, errorFile } = runGenerator(['--input-type=module', '--eval', source]);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(['Connection failed', url, encodedPassword, password].join('\n'));
  expect(readFileSync(errorFile, 'utf8').trimEnd()).toBe(
    ['Connection failed', '[redacted]', '[redacted]', '[redacted]'].join('\n'),
  );
});
