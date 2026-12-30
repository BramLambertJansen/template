import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { APP_PAYMENTS } from '../rails/app-path-table-kit.ts';
import { fresh } from '../rails/path-table-kit.ts';
import { ROOT, run, newDir, write } from './app-path-table-fixture.ts';

// app-padtabel/AC-10: `node scripts/kit/facts.mjs path <pad>` reads `.claude/gates.json` and the app file from the
// worktree and names a source from the app file as `<glob> (app)`. The CLI runs in a fixture directory (cwd), the script is
// the repo's.
const FACTS = path.join(ROOT, 'scripts/kit/facts.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function factsPath(path: string, setup: { app?: string | object }) {
  const dir = newDir('app-padtabel-feiten-', dirs);
  write(dir, { '.claude/gates.json': JSON.stringify(fresh()) });
  if (setup.app !== undefined)
    write(dir, { '.claude/gates.app.json': typeof setup.app === 'string' ? setup.app : JSON.stringify(setup.app) });
  return run(dir, [process.execPath, FACTS, 'pad', path]);
}

describe('app-padtabel/AC-10 facts.mjs path with the app file', () => {
  test('app-padtabel/AC-10: payments/x.ts shows write beforeReview and decision decision-pr, both from payments/** (app)', () => {
    const out = factsPath('payments/x.ts', { app: APP_PAYMENTS });

    expect(out.status).toBe(0);
    expect(out.stdout).toBe(
      'payments/x.ts: write beforeReview (payments/** (app)), decision decision-pr (payments/** (app)), merge owner\n',
    );
  });

  test('app-padtabel/AC-10: without an app file payments/x.ts is vrij and eigenaar from the default (as now)', () => {
    const out = factsPath('payments/x.ts', {});

    expect(out.status).toBe(0);
    expect(out.stdout).toBe('payments/x.ts: write free (default), decision owner (default), merge main session\n');
  });

  test('app-padtabel/AC-10: a template row stays without (app); without an app file and with an app file', () => {
    const without = factsPath('src/core/x.ts', {});
    const withIt = factsPath('src/core/x.ts', { app: APP_PAYMENTS });

    expect(without.status).toBe(0);
    expect(without.stdout).toContain('write gate (src/core/**)');
    expect(without.stdout).not.toContain('(app)');
    expect(withIt.stdout).toBe(without.stdout);
  });

  test('app-padtabel/AC-10: an app row that tightens one column names the app as the source of that column and the template of the other', () => {
    const out = factsPath('src/core/api/x.ts', { app: { paden: { 'src/core/api/**': { besluit: 'besluit-pr' } } } });

    expect(out.status).toBe(0);
    expect(out.stdout).toBe(
      'src/core/api/x.ts: write gate (src/core/**), decision decision-pr (src/core/api/** (app)), merge owner\n',
    );
  });

  test('app-padtabel/AC-10: an app row with agent counts as eigenaar and names the app glob as the source', () => {
    const out = factsPath('payments/x.ts', { app: { paden: { 'payments/**': { besluit: 'agent' } } } });

    expect(out.status).toBe(0);
    expect(out.stdout).toContain('decision owner');
    expect(out.stdout).not.toContain('decision agent');
  });

  test('app-padtabel/AC-10: an app file with invalid JSON gives exit 1, no level', () => {
    const out = factsPath('payments/x.ts', { app: '{kapot' });

    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
  });

  test('app-padtabel/AC-10: an app file without paden gives exit 1, no level', () => {
    const out = factsPath('payments/x.ts', { app: '{}' });

    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
  });
});
