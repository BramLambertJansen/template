import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { cloudStop } from '../../scripts/kit/pr-resolve.mjs';

// botgesprekken-sluiten/AC-13: `pnpm pr:resolve` in a cloud session. The proxy refuses GitHub GraphQL, and the script
// reads and closes conversations only via GraphQL. It therefore stops before the anchor and every GitHub call with the
// literal cloud line from the spec, instead of the general reason "niet te lezen" (review 2026-12-01,
// pr-resolve-cloud-graphql).
const CLOUDREGEL =
  '- pr:resolve does not work in a cloud session (GitHub GraphQL is blocked there): the owner resolves the thread on GitHub';

function draai(env: Record<string, string>) {
  return spawnSync(process.execPath, ['scripts/kit/pr-resolve.mjs', '7'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PATH: '', ...env },
  });
}

describe('botgesprekken-sluiten/AC-13: pr:resolve in the cloud', () => {
  test('botgesprekken-sluiten/AC-13: a cloud session stops with exit 1 and the literal cloud line, without git or gh', () => {
    const uitkomst = draai({ CLAUDE_CODE_REMOTE: 'true' });
    expect(uitkomst.status).toBe(1);
    expect(uitkomst.stderr).toBe(`No thread resolved (ADR 0098):\n${CLOUDREGEL}\n`);
    expect(uitkomst.stdout).toBe('');
  });

  test('botgesprekken-sluiten/AC-13: outside the cloud no cloud line (the anchor fails here without git)', () => {
    const uitkomst = draai({ CLAUDE_CODE_REMOTE: 'false' });
    expect(uitkomst.status).toBe(1);
    expect(uitkomst.stderr).not.toContain('cloud session');
  });

  test.each([[{}], [{ CLAUDE_CODE_REMOTE: 'false' }], [{ CLAUDE_CODE_REMOTE: '' }], [{ CLAUDE_CODE_REMOTE: 'TRUE' }]])(
    'botgesprekken-sluiten/AC-13: no cloud (%j): no stop',
    (env) => {
      expect(cloudStop(env)).toBeNull();
    },
  );
});
