import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { strict } from '../../scripts/kit/ratchet.mjs';

// Lesson #1786: the sandbox hides a file under a read refusal, so bringing in main and pushing get stuck on it.
const repoRoot = path.resolve(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repoWith(files: readonly string[]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'hidden-names-'));
  dirs.push(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), 'x\n');
  }
  execFileSync('git', ['add', '-f', '--', ...files], { cwd: root });
  return root;
}

/** What the strict channel of the ratchet reports when it runs in `root`. */
async function violationsIn(root: string): Promise<{ key: string; message: string }[]> {
  const check = strict['hidden-names'];
  expect(check).toBeDefined();
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  return (await check?.()) ?? [];
}

const keysFor = async (files: readonly string[]): Promise<string[]> =>
  (await violationsIn(repoWith(files))).map((violation) => violation.key).sort();

test('a tracked file or directory with `secret` in its name, in any case and at any depth, is a violation of the ratchet channel `hidden-names` with its path as key', async () => {
  const hidden = ['secret', 'docs/my-Secrets.md', 'a/b/c/SECRET.ts', 'src/secrets/plain.ts', 'x/TopSecretStuff/y/z.ts'];
  expect(await keysFor([...hidden, 'src/plain.ts'])).toEqual([...hidden].sort());
});

test('a tracked file or directory named `.env` or `.env.<x>`, in any case and at any depth, is a violation; only the file `.env.example` in the root is not', async () => {
  const hidden = [
    '.env',
    '.env.local',
    'a/b/.env',
    'a/.env.production.local',
    'b/.ENV',
    'c/.Env.Test',
    'sub/.env.example',
    'd/.env/plain.ts',
    'e/.env.d/plain.ts',
    'é/.env',
  ];
  expect(await keysFor([...hidden, '.env.example'])).toEqual([...hidden].sort());
  expect(await keysFor(['.env.example/plain.ts'])).toEqual(['.env.example/plain.ts']);
  expect(await keysFor(['.Env.Example'])).toEqual(['.Env.Example']);
});

test('names that only look like it (`env-credentials.test.ts`, `.envrc`, `my.env`, `secre.md`) give no violation', async () => {
  const fine = [
    'src/env-credentials.test.ts',
    '.envrc',
    'my.env',
    'docs/secre.md',
    'a/my.env.local',
    'b/env/plain.ts',
    'c/denv.md',
  ];
  expect(await keysFor(fine)).toEqual([]);
});

test('the message names the fix: choose another name', async () => {
  const found = await violationsIn(repoWith(['secret.md', '.env']));
  expect(found).toHaveLength(2);
  for (const { message } of found) expect(message).toContain('choose another name');
});

/** One path per read refusal of the sandbox, written by hand. A new refusal in the settings gets a line here. */
const SAMPLES: Record<string, string> = {
  'Read(.env)': '.env',
  'Read(.env.*)': '.env.local',
  'Read(**/.env)': 'a/b/.env',
  'Read(**/.env.*)': 'a/.env.local',
  'Read(/*secret*)': 'a-secret.md',
  'Read(./.claude/*secret*)': '.claude/a-secret.md',
  'Read(./.claude/agents/**/*secret*)': '.claude/agents/a-secret.md',
  'Read(./.claude/hooks/**/*secret*)': '.claude/hooks/a-secret.mjs',
  'Read(./.claude/review/**/*secret*)': '.claude/review/a-secret.md',
  'Read(./.claude/rules/**/*secret*)': '.claude/rules/a-secret.md',
  'Read(./.claude/skills/**/*secret*)': '.claude/skills/x/a-secret.md',
  'Read(./.github/**/*secret*)': '.github/workflows/a-secret.yml',
  'Read(./.kit/**/*secret*)': '.kit/a-secret.json',
  'Read(./.vscode/**/*secret*)': '.vscode/a-secret.json',
  'Read(./db/**/*secret*)': 'db/tests/a-secret.sql',
  'Read(./deploy/**/*secret*)': 'deploy/host/a-secret.ts',
  'Read(./designs/**/*secret*)': 'designs/a-secret.html',
  'Read(./docs/**/*secret*)': 'docs/adr/a-secret.md',
  'Read(./e2e/**/*secret*)': 'e2e/a-secret.spec.ts',
  'Read(./plugins/**/*secret*)': 'plugins/x/a-secret.md',
  'Read(./rails/**/*secret*)': 'rails/hooks/a-secret.mjs',
  'Read(./scripts/**/*secret*)': 'scripts/kit/a-secret.mjs',
  'Read(./src/**/*secret*)': 'src/api/a-secret.ts',
  'Read(./starter/**/*secret*)': 'starter/a-secret.md',
  'Read(./test/**/*secret*)': 'test/rails/a-secret.test.ts',
};

/** The `Read(...)` refusals of the settings, without the ones for the home directory. */
function readRefusals(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(path.join(repoRoot, '.claude/settings.json'), 'utf8'));
  const { permissions } = z.object({ permissions: z.object({ deny: z.array(z.string()) }) }).parse(parsed);
  return permissions.deny.filter((rule) => rule.startsWith('Read(') && !rule.startsWith('Read(~/'));
}

test('every `Read(...)` refusal in `.claude/settings.json` except the `~/` ones has a sample path that the check refuses, and a refusal without a sample is red', async () => {
  expect(readRefusals().sort()).toEqual(Object.keys(SAMPLES).sort());
  expect(await keysFor(Object.values(SAMPLES))).toEqual(Object.values(SAMPLES).sort());
});

test('the tracked files of this repo give no violation', async () => {
  expect(await violationsIn(repoRoot)).toEqual([]);
});
