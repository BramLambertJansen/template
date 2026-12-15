import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// padtabel/AC-13 (ADR 0079 point 7): `node scripts/kit/feiten.mjs pad <pad>` shows the derived level with its sources,
// on the real .claude/gates.json.
const REPO = path.join(import.meta.dirname, '../..');

function feiten(...args: string[]) {
  return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

describe('padtabel/AC-13 feiten.mjs pad <pad>', () => {
  test('docs/adr/0001-x.md: schrijven gate and besluit besluit-pr, both from docs/adr/** (padtabel/AC-13)', () => {
    const uit = feiten('pad', 'docs/adr/0001-x.md');
    expect(uit.status).toBe(0);
    expect(uit.stdout).toContain('docs/adr/0001-x.md: ');
    expect(uit.stdout).toContain('schrijven gate (docs/adr/**)');
    expect(uit.stdout).toContain('besluit besluit-pr (docs/adr/**)');
  });

  test('notities.md: vrij and eigenaar from the default (padtabel/AC-13)', () => {
    const uit = feiten('pad', 'notities.md');
    expect(uit.status).toBe(0);
    expect(uit.stdout).toContain('notities.md: schrijven vrij (standaard), besluit eigenaar (standaard)');
  });

  test('without an argument: the usage line and exit 1 (padtabel/AC-13)', () => {
    const uit = feiten('pad');
    expect(uit.status).toBe(1);
    expect(uit.stderr).toContain('Usage: node scripts/kit/feiten.mjs pad <pad>');
  });
});
