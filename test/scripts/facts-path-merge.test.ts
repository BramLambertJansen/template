import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ROOT, run, newDir, write } from './app-path-table-fixture.ts';

// agent-samenvoegen/AC-13: `node scripts/kit/feiten.mjs pad <pad>` puts after the existing line `, merge eigenaar` or
// `, merge hoofdsessie`. The CLI runs in a fixture directory (cwd) with its own `.claude/gates.json`, derived from the
// real one.
const FACTS = path.join(ROOT, 'scripts/kit/feiten.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function realGates(): Record<string, unknown> {
  const raw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('gates.json is not an object');
  return Object.fromEntries(Object.entries(raw));
}

/** The real path table with `onderhoud` (template) or without (app); `merge` by default `niet-kritiek`. */
function gates(setup: { app?: boolean; merge?: string | null }): Record<string, unknown> {
  const rest = Object.fromEntries(
    Object.entries(realGates()).filter(([key]) => key !== 'onderhoud' && key !== 'merge'),
  );
  const merge = setup.merge === undefined ? 'niet-kritiek' : setup.merge;
  return {
    ...rest,
    ...(setup.app === true ? {} : { onderhoud: { repository: 'BramLambertJansen/template' } }),
    ...(merge === null ? {} : { merge }),
  };
}

function factsPath(path: string, setup: { app?: boolean; merge?: string | null }) {
  const dir = newDir('feiten-pad-merge-', dirs);
  write(dir, { '.claude/gates.json': JSON.stringify(gates(setup)) });
  return run(dir, [process.execPath, FACTS, 'pad', path]);
}

/** The first part of the line is the existing output (schrijven …, besluit …); the rest is the new `merge` part. */
function endsAt(path: string, setup: { app?: boolean; merge?: string | null }, slot: string) {
  const out = factsPath(path, setup);

  expect(out.status).toBe(0);
  expect(out.stdout.startsWith(`${path}: schrijven `)).toBe(true);
  expect(out.stdout).toMatch(/, besluit [^,]+ \([^)]*\)/);
  expect(out.stdout.endsWith(`${slot}\n`)).toBe(true);
  return out.stdout;
}

describe('agent-samenvoegen/AC-13 feiten.mjs pad: who merges, template', () => {
  test('agent-samenvoegen/AC-13: template, src/web/x.tsx ends with , merge hoofdsessie', () => {
    const out = endsAt('src/web/x.tsx', {}, ', merge hoofdsessie');

    expect(out).toContain('besluit agent');
  });

  test('agent-samenvoegen/AC-13: template, src/shared/permissions.ts ends with , merge eigenaar', () => {
    endsAt('src/shared/permissions.ts', {}, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: template, the existing line stays unchanged before the merge part', () => {
    const out = factsPath('src/web/x.tsx', {});

    expect(out.stdout).toBe('src/web/x.tsx: schrijven vrij (standaard), besluit agent (src/**), merge hoofdsessie\n');
  });
});

describe('agent-samenvoegen/AC-13 feiten.mjs pad: who merges, app', () => {
  test('agent-samenvoegen/AC-13: app, docs/specs/x.md: merge hoofdsessie with the status line note', () => {
    endsAt('docs/specs/x.md', { app: true }, ', merge hoofdsessie (status line of a spec: eigenaar)');
  });

  test('agent-samenvoegen/AC-13: app, docs/template/specs/x.md is core zone: merge eigenaar', () => {
    endsAt('docs/template/specs/x.md', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, src/api/app.ts ends with , merge hoofdsessie', () => {
    endsAt('src/api/app.ts', { app: true }, ', merge hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: app, a vrij path such as payments/x.ts ends with , merge hoofdsessie', () => {
    endsAt('payments/x.ts', { app: true }, ', merge hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: app, src/core/x.ts ends with , merge eigenaar', () => {
    endsAt('src/core/x.ts', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, db/migrations/1_x.sql ends with , merge eigenaar', () => {
    endsAt('db/migrations/1_x.sql', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, a besluit-pr path (package.json) ends with , merge eigenaar', () => {
    endsAt('package.json', { app: true }, ', merge eigenaar');
  });
});

describe('agent-samenvoegen/AC-13 feiten.mjs pad: mode', () => {
  test.each([
    ['template, merge missing', 'src/web/x.tsx', { merge: null }],
    ['template, merge is eigenaar', 'src/web/x.tsx', { merge: 'eigenaar' }],
    ['app, merge missing', 'src/api/app.ts', { app: true, merge: null }],
    ['app, merge is eigenaar', 'src/api/app.ts', { app: true, merge: 'eigenaar' }],
    ['app, merge is eigenaar, specpad', 'docs/specs/x.md', { app: true, merge: 'eigenaar' }],
    ['template, merge is unknown', 'src/web/x.tsx', { merge: 'always' }],
  ])('agent-samenvoegen/AC-13: %s gives , merge eigenaar (modus)', (_name, path, setup) => {
    const out = endsAt(path, setup, ', merge eigenaar (modus)');

    expect(out).not.toContain('hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: an eigenaar path in mode eigenaar stays , merge eigenaar (modus), not without the suffix', () => {
    endsAt('src/shared/permissions.ts', { merge: 'eigenaar' }, ', merge eigenaar (modus)');
  });
});
