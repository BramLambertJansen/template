import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { cloudStop } from '../../scripts/kit/pr-resolve.mjs';

// botgesprekken-sluiten/AC-13: `pnpm pr:resolve` in a cloud session. The proxy refuses GitHub GraphQL, and the script
// reads and closes conversations only via GraphQL. It therefore stops before the anchor and every GitHub call with the
// literal cloud line from the spec, instead of the general reason "niet te lezen" (review 2026-12-01,
// pr-resolve-cloud-graphql).
const CLOUDREGEL =
  '- pr:resolve werkt niet in een cloudsessie (GitHub GraphQL is daar geblokkeerd): de eigenaar sluit het gesprek op GitHub';

function draai(env: Record<string, string>) {
  return spawnSync(process.execPath, ['scripts/kit/pr-resolve.mjs', '7'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PATH: '', ...env },
  });
}

describe('botgesprekken-sluiten/AC-13: pr:resolve in de cloud', () => {
  test('botgesprekken-sluiten/AC-13: cloudsessie stopt met exit 1 en de letterlijke cloudregel, zonder git of gh', () => {
    const uitkomst = draai({ CLAUDE_CODE_REMOTE: 'true' });
    expect(uitkomst.status).toBe(1);
    expect(uitkomst.stderr).toBe(`Geen gesprek gesloten (ADR 0098):\n${CLOUDREGEL}\n`);
    expect(uitkomst.stdout).toBe('');
  });

  test('botgesprekken-sluiten/AC-13: buiten de cloud geen cloudregel (het anker faalt hier zonder git)', () => {
    const uitkomst = draai({ CLAUDE_CODE_REMOTE: 'false' });
    expect(uitkomst.status).toBe(1);
    expect(uitkomst.stderr).not.toContain('cloudsessie');
  });

  test.each([[{}], [{ CLAUDE_CODE_REMOTE: 'false' }], [{ CLAUDE_CODE_REMOTE: '' }], [{ CLAUDE_CODE_REMOTE: 'TRUE' }]])(
    'botgesprekken-sluiten/AC-13: geen cloud (%j): geen stop',
    (env) => {
      expect(cloudStop(env)).toBeNull();
    },
  );
});
