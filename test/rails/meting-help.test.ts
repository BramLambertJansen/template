import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { cli, fixture, geenGh, log, stuur } from './meting-semantiek-kit';

function verwachtHelp(stdout: string) {
  for (const optie of ['--json', '--sessie', '--branch', '--help']) expect(stdout).toContain(optie);
  expect(stdout).toMatch(/(?:gebruik|usage)[^\n]*meting/i);
  expect(stdout).toMatch(/prompts[^\n]*PermissionRequest/i);
  expect(stdout).toMatch(/(?:not|no)[^\n]*UserPromptSubmit/i);
  expect(stdout).toMatch(/(?:not|no)[^\n]*owner messages/i);
  expect(stdout).toMatch(/modus[^\n]*(?:only|exclusively)[^\n]*permission/i);
  expect(stdout).toMatch(/empty[^\n]*(?:no evidence|does not prove)[^\n]*mode/i);
}

test('direct CLI --help explains the counting meaning and all existing options', () => {
  const f = fixture();

  const result = cli(f, ['--help']);

  expect(result.status).toBe(0);
  verwachtHelp(result.stdout);
  expect(result.stderr).toBe('');
  geenGh(f);
});

test.each([
  ['--help'],
  ['--json', '--help', '--sessie', 'sessie', '--branch', 'feat/een'],
  ['--sessie', 'sessie', '--branch', 'feat/een', '--help', '--json'],
])('help takes precedence over filters and JSON: %j', (...args) => {
  const f = fixture();
  stuur(f, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'pnpm lint' } });
  const voor = log(f);

  const result = cli(f, args);

  expect(result.status).toBe(0);
  verwachtHelp(result.stdout);
  expect(result.stdout).not.toContain('"sessies"');
  expect(log(f)).toBe(voor);
  geenGh(f);
});

test('help reads no jsonl: a jsonl directory would cause EISDIR when read', () => {
  const f = fixture();
  mkdirSync(path.join(f.opslag, 'onleesbaar.jsonl'));

  const result = cli(f, ['--json', '--help']);

  expect(result.status).toBe(0);
  verwachtHelp(result.stdout);
  expect(result.stderr).toBe('');
  geenGh(f);
});

test('help also works when the storage directory is blocked by a plain file', () => {
  const f = fixture();
  const blok = path.join(f.dir, 'no-dir');
  writeFileSync(blok, 'invalid storage directory');

  const result = cli(f, ['--help', '--branch', 'feat/een'], path.join(blok, 'sub'));

  expect(result.status).toBe(0);
  verwachtHelp(result.stdout);
  expect(result.stderr).toBe('');
  geenGh(f);
});
