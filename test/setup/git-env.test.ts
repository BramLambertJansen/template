import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';

// When gate:fast runs from a git hook, this proves that test/setup/git-env.ts removed the repo variables of the hook.
test('tijdens de tests staat geen repo-variabele van git in process.env', () => {
  const names = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

  expect(names).toContain('GIT_DIR');
  expect(names.filter((name) => process.env[name] !== undefined)).toStrictEqual([]);
});

// In the runner (ADR 0044) git does not exist; the setup must not make the integration tests fail then.
test('zonder git op het PATH slaagt de setup', () => {
  expect(() =>
    execFileSync(process.execPath, ['test/setup/git-env.ts'], { env: { PATH: '' }, stdio: 'pipe' }),
  ).not.toThrow();
});
