import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// padtabel/AC-13 (ADR 0079 point 7): `node scripts/kit/facts.mjs path <path>` shows the derived level with its sources,
// on the real .claude/gates.json.
const REPO = path.join(import.meta.dirname, '../..');

function facts(...args: string[]) {
  return spawnSync('node', ['scripts/kit/facts.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

describe('padtabel/AC-13 facts.mjs path <path>', () => {
  test('docs/adr/0001-x.md: write gate and decision decision-pr, both from docs/adr/** (padtabel/AC-13)', () => {
    const out = facts('path', 'docs/adr/0001-x.md');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('docs/adr/0001-x.md: ');
    expect(out.stdout).toContain('write gate (docs/adr/**)');
    expect(out.stdout).toContain('decision decision-pr (docs/adr/**)');
  });

  test('notities.md: free and owner from the default (padtabel/AC-13)', () => {
    const out = facts('path', 'notities.md');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('notities.md: write free (default), decision owner (default)');
  });

  test('without an argument: the usage line and exit 1 (padtabel/AC-13)', () => {
    const out = facts('path');
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('Usage: node scripts/kit/facts.mjs path <path>');
  });
});
