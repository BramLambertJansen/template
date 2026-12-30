import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { cli, fixture, noGh, log, send } from './metrics-semantics-kit.ts';

function expectHelp(stdout: string) {
  for (const option of ['--json', '--session', '--branch', '--help']) expect(stdout).toContain(option);
  expect(stdout).toMatch(/(?:gebruik|usage)[^\n]*metrics/i);
  expect(stdout).toMatch(/prompts[^\n]*PermissionRequest/i);
  expect(stdout).toMatch(/(?:not|no)[^\n]*UserPromptSubmit/i);
  expect(stdout).toMatch(/(?:not|no)[^\n]*owner messages/i);
  expect(stdout).toMatch(/per mode[^\n]*(?:only|exclusively)[^\n]*permission/i);
  expect(stdout).toMatch(/empty[^\n]*(?:no evidence|does not prove)[^\n]*mode/i);
}

test('direct CLI --help explains the counting meaning and all existing options', () => {
  const f = fixture();

  const result = cli(f, ['--help']);

  expect(result.status).toBe(0);
  expectHelp(result.stdout);
  expect(result.stderr).toBe('');
  noGh(f);
});

test.each([
  ['--help'],
  ['--json', '--help', '--session', 'sessie', '--branch', 'feat/een'],
  ['--session', 'sessie', '--branch', 'feat/een', '--help', '--json'],
])('help takes precedence over filters and JSON: %j', (...args) => {
  const f = fixture();
  send(f, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'pnpm lint' } });
  const before = log(f);

  const result = cli(f, args);

  expect(result.status).toBe(0);
  expectHelp(result.stdout);
  expect(result.stdout).not.toContain('"sessies"');
  expect(log(f)).toBe(before);
  noGh(f);
});

test('help reads no jsonl: a jsonl directory would cause EISDIR when read', () => {
  const f = fixture();
  mkdirSync(path.join(f.storage, 'onleesbaar.jsonl'));

  const result = cli(f, ['--json', '--help']);

  expect(result.status).toBe(0);
  expectHelp(result.stdout);
  expect(result.stderr).toBe('');
  noGh(f);
});

test('help also works when the storage directory is blocked by a plain file', () => {
  const f = fixture();
  const block = path.join(f.dir, 'no-dir');
  writeFileSync(block, 'invalid storage directory');

  const result = cli(f, ['--help', '--branch', 'feat/een'], path.join(block, 'sub'));

  expect(result.status).toBe(0);
  expectHelp(result.stdout);
  expect(result.stderr).toBe('');
  noGh(f);
});
