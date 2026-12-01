import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { CLOUD_NIET, cloudStop } from '../../scripts/kit/pr-resolve.mjs';

// `pnpm pr:resolve` in een cloudsessie: de proxy weigert GitHub GraphQL, en het script leest en sluit gesprekken alleen via
// GraphQL. Het stopt daarom vóór elke GitHub-aanroep met een zin die de oorzaak en de route noemt, in plaats van de algemene
// reden "niet te lezen" (review 2026-12-01, pr-resolve-cloud-graphql).
describe('pr:resolve in de cloud', () => {
  test('cloudsessie: stop met oorzaak en route', () => {
    expect(cloudStop({ CLAUDE_CODE_REMOTE: 'true' })).toBe(CLOUD_NIET);
    expect(CLOUD_NIET).toMatch(/GraphQL/);
    expect(CLOUD_NIET).toMatch(/de eigenaar sluit het gesprek op GitHub/);
  });

  test.each([[{}], [{ CLAUDE_CODE_REMOTE: 'false' }], [{ CLAUDE_CODE_REMOTE: '' }]])(
    'geen cloud (%j): geen stop',
    (env) => {
      expect(cloudStop(env)).toBeNull();
    },
  );

  test('het script stopt in de cloud met code 1, vóór git of gh', () => {
    const uitkomst = spawnSync(process.execPath, ['scripts/kit/pr-resolve.mjs', '7'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CODE_REMOTE: 'true', PATH: '' },
    });
    expect(uitkomst.status).toBe(1);
    expect(uitkomst.stderr).toContain(CLOUD_NIET);
  });
});
