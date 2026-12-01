import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { cloudStop } from '../../scripts/kit/pr-resolve.mjs';

// botgesprekken-sluiten/AC-13: `pnpm pr:resolve` in een cloudsessie. De proxy weigert GitHub GraphQL, en het script leest en
// sluit gesprekken alleen via GraphQL. Het stopt daarom vóór het anker en elke GitHub-aanroep met de letterlijke cloudregel
// uit de spec, in plaats van de algemene reden "niet te lezen" (review 2026-12-01, pr-resolve-cloud-graphql).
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
