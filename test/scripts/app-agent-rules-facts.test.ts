import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// app-agentregels/AC-6 (docs/template/specs/app-agentregels.md): `docs/app.md` falls under `docs/**` in the path table, so
// every role writes it and the main session merges a PR that touches only such paths (R-REPO-01). On the real
// .claude/gates.json.
const REPO = path.join(import.meta.dirname, '../..');

describe('app-agentregels/AC-6 feiten.mjs pad docs/app.md', () => {
  test('app-agentregels/AC-6: gives schrijven vrij and besluit agent', () => {
    const out = spawnSync(process.execPath, ['scripts/kit/feiten.mjs', 'pad', 'docs/app.md'], {
      cwd: REPO,
      encoding: 'utf8',
    });

    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain('docs/app.md: ');
    expect(out.stdout).toContain('schrijven vrij');
    expect(out.stdout).toContain('besluit agent');
  });
});
