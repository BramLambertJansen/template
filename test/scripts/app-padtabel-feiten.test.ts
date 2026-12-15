import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { APP_PAYMENTS } from '../rails/app-padtabel-kit';
import { nieuw } from '../rails/padtabel-kit';
import { ROOT, draai, nieuweMap, schrijf } from './app-padtabel-fixture';

// app-padtabel/AC-10: `node scripts/kit/feiten.mjs pad <pad>` reads `.claude/gates.json` and the app file from the
// worktree and names a source from the app file as `<glob> (app)`. The CLI runs in a fixture directory (cwd), the script is
// the repo's.
const FEITEN = path.join(ROOT, 'scripts/kit/feiten.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function feitenPad(pad: string, opzet: { app?: string | object }) {
  const dir = nieuweMap('app-padtabel-feiten-', dirs);
  schrijf(dir, { '.claude/gates.json': JSON.stringify(nieuw()) });
  if (opzet.app !== undefined)
    schrijf(dir, { '.claude/gates.app.json': typeof opzet.app === 'string' ? opzet.app : JSON.stringify(opzet.app) });
  return draai(dir, [process.execPath, FEITEN, 'pad', pad]);
}

describe('app-padtabel/AC-10 feiten.mjs pad with the app file', () => {
  test('app-padtabel/AC-10: payments/x.ts shows schrijven voorReview and besluit besluit-pr, both from payments/** (app)', () => {
    const uit = feitenPad('payments/x.ts', { app: APP_PAYMENTS });

    expect(uit.status).toBe(0);
    expect(uit.stdout).toBe(
      'payments/x.ts: schrijven voorReview (payments/** (app)), besluit besluit-pr (payments/** (app)), merge eigenaar\n',
    );
  });

  test('app-padtabel/AC-10: without an app file payments/x.ts is vrij and eigenaar from the default (as now)', () => {
    const uit = feitenPad('payments/x.ts', {});

    expect(uit.status).toBe(0);
    expect(uit.stdout).toBe(
      'payments/x.ts: schrijven vrij (standaard), besluit eigenaar (standaard), merge hoofdsessie\n',
    );
  });

  test('app-padtabel/AC-10: a template row stays without (app); without an app file and with an app file', () => {
    const zonder = feitenPad('src/core/x.ts', {});
    const met = feitenPad('src/core/x.ts', { app: APP_PAYMENTS });

    expect(zonder.status).toBe(0);
    expect(zonder.stdout).toContain('schrijven gate (src/core/**)');
    expect(zonder.stdout).not.toContain('(app)');
    expect(met.stdout).toBe(zonder.stdout);
  });

  test('app-padtabel/AC-10: an app row that tightens one column names the app as the source of that column and the template of the other', () => {
    const uit = feitenPad('src/core/api/x.ts', { app: { paden: { 'src/core/api/**': { besluit: 'besluit-pr' } } } });

    expect(uit.status).toBe(0);
    expect(uit.stdout).toBe(
      'src/core/api/x.ts: schrijven gate (src/core/**), besluit besluit-pr (src/core/api/** (app)), merge eigenaar\n',
    );
  });

  test('app-padtabel/AC-10: an app row with agent counts as eigenaar and names the app glob as the source', () => {
    const uit = feitenPad('payments/x.ts', { app: { paden: { 'payments/**': { besluit: 'agent' } } } });

    expect(uit.status).toBe(0);
    expect(uit.stdout).toContain('besluit eigenaar');
    expect(uit.stdout).not.toContain('besluit agent');
  });

  test('app-padtabel/AC-10: an app file with invalid JSON gives exit 1, no level', () => {
    const uit = feitenPad('payments/x.ts', { app: '{kapot' });

    expect(uit.status).toBe(1);
    expect(uit.stdout).toBe('');
  });

  test('app-padtabel/AC-10: an app file without paden gives exit 1, no level', () => {
    const uit = feitenPad('payments/x.ts', { app: '{}' });

    expect(uit.status).toBe(1);
    expect(uit.stdout).toBe('');
  });
});
