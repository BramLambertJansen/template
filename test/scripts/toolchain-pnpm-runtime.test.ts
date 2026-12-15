import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PNPM_TIMEOUT_MS, toolchainProbleemIn } from '../../scripts/kit/toolchain.mjs';

// claude-sandbox-werkstraat/AC-2 (fixture part): the synchronous preflight checks the found CLI and the exact pin.
// Only the external pnpm CLI is a fixture; no API/database or private helper is replaced.
// New shells and real Git hooks after setup each need separate native evidence in the PR.
const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(manager: unknown = 'pnpm@11.28.2') {
  const root = mkdtempSync(path.join(tmpdir(), 'toolchain-pnpm-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'bin'));
  mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules/.modules.yaml'), 'layoutVersion: 5\n');
  writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}\n');
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: manager }));
  writeFileSync(path.join(root, 'mise.toml'), '[tools]\nnode = "26.11.1"\n');
  // A missing CLI may not fall back on the pnpm that Vitest itself was started with.
  vi.stubEnv('PATH', path.join(root, 'bin'));
  return root;
}

function cli(root: string, body: string) {
  const file = path.join(root, 'bin/pnpm');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}

function expectDiagnosis(root: string, versions: string[]) {
  const result = toolchainProbleemIn(root);
  expect(result).not.toBeNull();
  expect(result).toMatch(/^✗ toolchain missing:/);
  expect(result).not.toContain('\n');
  expect(result).toContain('pnpm');
  expect(result).toContain('scripts/cloud-setup.sh');
  expect(result).toContain('docs/ENVIRONMENT.md');
  for (const version of versions) expect(result).toContain(version);
}

test.each(['11.28.2', '12.3.4'])('exact CLI %s with the same packageManager pin: passes', (version) => {
  const root = fixture(`pnpm@${version}`);
  cli(root, `printf '%s\\n' '${version}'`);
  expect(toolchainProbleemIn(root)).toBeNull();
});

test('wrong CLI with exit 0: diagnosis names expected and found', () => {
  const root = fixture();
  cli(root, "printf '%s\\n' '11.28.5'");
  expectDiagnosis(root, ['11.28.2', '11.28.5']);
});

test('SQLite warning followed by wrong CLI and exit 0: no false success', () => {
  const root = fixture();
  cli(root, "printf '%s\\n' 'WARN Failed to update SQLite cache: readonly database' >&2\nprintf '%s\\n' '11.28.5'");
  expectDiagnosis(root, ['11.28.2', '11.28.5']);
});

test('CLI is missing despite present install markers: stop with setup diagnosis', () => {
  expectDiagnosis(fixture(), ['11.28.2']);
});

test('CLI prints the right version but fails: no success on stdout alone', () => {
  const root = fixture();
  cli(root, "printf '%s\\n' '11.28.2'\nexit 7");
  expectDiagnosis(root, ['11.28.2']);
});

test.each(['', 'pnpm@11', 'pnpm@^11.28.2', 'pnpm@11.28.2junk', 'pnpm@v11.28.2', 'yarn@11.28.2', null, 11])(
  'invalid packageManager %j is refused closed',
  (manager) => {
    const root = fixture(manager);
    cli(root, "printf '%s\\n' '11.28.2'");
    expectDiagnosis(root, ['packageManager']);
  },
);

test('missing packageManager is refused closed', () => {
  const root = fixture();
  writeFileSync(path.join(root, 'package.json'), '{}\n');
  cli(root, "printf '%s\\n' '11.28.2'");
  expectDiagnosis(root, ['packageManager']);
});

// fix/toolchain-pnpm-timeout: under a full suite (many parallel feiten.mjs processes) `pnpm --version` takes
// longer than the old 5 s; a slow pnpm is not a missing pnpm and gets its own diagnosis.
test('PNPM_TIMEOUT_MS is 20000', () => {
  expect(PNPM_TIMEOUT_MS).toBe(20000);
});

test('pnpm slower than the limit: own timeout diagnosis with expected version, not "is missing or does not start"', () => {
  const root = fixture();
  // Absolute path: in the fixture PATH holds only the fake pnpm.
  cli(root, 'exec /bin/sleep 3');
  const result = toolchainProbleemIn(root, { pnpmTimeoutMs: 1000 });
  expect(result).not.toBeNull();
  expect(result).toMatch(/^✗ toolchain missing:/);
  expect(result).not.toContain('\n');
  expect(result).toContain('does not respond within 1 s');
  expect(result).toContain('11.28.2');
  expect(result).toContain('scripts/cloud-setup.sh');
  expect(result).toContain('docs/ENVIRONMENT.md');
  expect(result).not.toContain('is missing or does not start');
  // The bootstrap does not help against a slow pnpm; the fix points to the pnpm on PATH.
  expect(result).toContain('pnpm --version');
  expect(result).not.toContain('scripts/bootstrap.sh');
});

test('pnpm that needs 6 s and then prints the right version: passes with the default limit (failed after 5 s)', () => {
  const root = fixture();
  cli(root, "/bin/sleep 6 || exit 1\nprintf '%s\\n' '11.28.2'");
  expect(toolchainProbleemIn(root)).toBeNull();
}, 30_000);

test('CLI is missing with a short limit: still "is missing or does not start", no timeout message', () => {
  const root = fixture();
  const result = toolchainProbleemIn(root, { pnpmTimeoutMs: 1000 });
  expect(result).not.toBeNull();
  expect(result).toContain('is missing or does not start');
  expect(result).toContain('11.28.2');
  expect(result).not.toContain('does not respond within');
});

test('CLI fails directly with exit 7 and a short limit: no timeout message', () => {
  const root = fixture();
  cli(root, 'exit 7');
  // Generous limit: the test is about the exit code, not the limit, and may not itself time out under a full suite.
  const result = toolchainProbleemIn(root, { pnpmTimeoutMs: 10_000 });
  expect(result).toContain('is missing or does not start');
  expect(result).not.toContain('does not respond within');
});
