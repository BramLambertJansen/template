import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('the runner cannot read a host file created for this run', () => {
  const canary = process.env['RUNNER_PRIVATE_CANARY'];
  expect(canary).toMatch(/^\/repo\/\.runner-canary\.[A-Za-z0-9]+$/);
  if (canary === undefined) throw new Error('Run via pnpm test:db');
  expect(() => readFileSync(canary)).toThrow(/ENOENT|EACCES/);
});

test.each(['/repo/.git', '/repo/.env.local', '/repo/.claude/settings.local.json'])(
  'host metadata and private configuration are not mounted: %s',
  (file) => {
    expect(() => readFileSync(file)).toThrow(/ENOENT|EACCES/);
  },
);
