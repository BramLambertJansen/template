import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';

const root = path.join(import.meta.dirname, '../..');
const dir = mkdtempSync(path.join(tmpdir(), 'feiten-imports-'));
const hook = path.join(dir, 'block-catalogue.mjs');
writeFileSync(
  hook,
  `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('/catalog.mjs')) throw new Error('CATALOGUE_IMPORT');
  if (specifier === 'typescript' || specifier.startsWith('typescript/')) throw new Error('TYPESCRIPT_IMPORT');
  return nextResolve(specifier, context);
} });
`,
);
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(section: string) {
  return spawnSync(process.execPath, ['--import', hook, 'scripts/kit/facts.mjs', section, '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
}

test.each(['gates', 'adr', 'specs', 'migrations', 'routes', 'permissions', 'error-codes', 'integrations', 'phase'])(
  '%s loads no UI catalog or TypeScript compiler',
  (section) => {
    const result = run(section);
    expect(result.stderr).not.toContain('CATALOGUE_IMPORT');
    expect(result.stderr).not.toContain('TYPESCRIPT_IMPORT');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveProperty(section);
  },
);

test('an unknown section gives the usage error without loading the catalog', () => {
  const result = run('unknown');
  expect(result.status).toBe(2);
  expect(result.stderr).toContain('unknown subcommand');
  expect(result.stderr).not.toContain('CATALOGUE_IMPORT');
});

test('the import probe detects the catalog when it is needed', () => {
  const result = run('components');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('CATALOGUE_IMPORT');
});
