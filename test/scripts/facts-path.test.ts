import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// padtabel/AC-13 (ADR 0079 point 7): `node scripts/kit/feiten.mjs pad <pad>` shows the derived level with its sources,
// on the real .claude/gates.json.
const REPO = path.join(import.meta.dirname, '../..');

function facts(...args: string[]) {
  return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

describe('padtabel/AC-13 feiten.mjs pad <pad>', () => {
  test('docs/adr/0001-x.md: schrijven gate and besluit besluit-pr, both from docs/adr/** (padtabel/AC-13)', () => {
    const out = facts('pad', 'docs/adr/0001-x.md');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('docs/adr/0001-x.md: ');
    expect(out.stdout).toContain('schrijven gate (docs/adr/**)');
    expect(out.stdout).toContain('besluit besluit-pr (docs/adr/**)');
  });

  test('notities.md: vrij and eigenaar from the default (padtabel/AC-13)', () => {
    const out = facts('pad', 'notities.md');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('notities.md: schrijven vrij (standaard), besluit eigenaar (standaard)');
  });

  test('without an argument: the usage line and exit 1 (padtabel/AC-13)', () => {
    const out = facts('pad');
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('Usage: node scripts/kit/feiten.mjs pad <pad>');
  });
});
