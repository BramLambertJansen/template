import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// app-agentregels/AC-6 (docs/template/specs/app-agentregels.md): `docs/app.md` falls under `docs/**` in the path table, so
// every role writes it and the main session merges a PR that touches only such paths (R-REPO-01). On the real
// .claude/gates.json.
const REPO = path.join(import.meta.dirname, '../..');

describe('app-agentregels/AC-6 facts.mjs path docs/app.md', () => {
  test('app-agentregels/AC-6: gives write free and decision agent', () => {
    const out = spawnSync(process.execPath, ['scripts/kit/facts.mjs', 'path', 'docs/app.md'], {
      cwd: REPO,
      encoding: 'utf8',
    });

    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain('docs/app.md: ');
    expect(out.stdout).toContain('write free');
    expect(out.stdout).toContain('decision agent');
  });
});
