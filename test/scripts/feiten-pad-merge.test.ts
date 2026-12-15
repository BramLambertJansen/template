import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ROOT, draai, nieuweMap, schrijf } from './app-padtabel-fixture';

// agent-samenvoegen/AC-13: `node scripts/kit/feiten.mjs pad <pad>` puts after the existing line `, merge eigenaar` or
// `, merge hoofdsessie`. The CLI runs in a fixture directory (cwd) with its own `.claude/gates.json`, derived from the
// real one.
const FEITEN = path.join(ROOT, 'scripts/kit/feiten.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function echteGates(): Record<string, unknown> {
  const ruw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof ruw !== 'object' || ruw === null || Array.isArray(ruw)) throw new Error('gates.json is not an object');
  return Object.fromEntries(Object.entries(ruw));
}

/** The real path table with `onderhoud` (template) or without (app); `merge` by default `niet-kritiek`. */
function gates(opzet: { app?: boolean; merge?: string | null }): Record<string, unknown> {
  const rest = Object.fromEntries(
    Object.entries(echteGates()).filter(([sleutel]) => sleutel !== 'onderhoud' && sleutel !== 'merge'),
  );
  const merge = opzet.merge === undefined ? 'niet-kritiek' : opzet.merge;
  return {
    ...rest,
    ...(opzet.app === true ? {} : { onderhoud: { repository: 'BramLambertJansen/template' } }),
    ...(merge === null ? {} : { merge }),
  };
}

function feitenPad(pad: string, opzet: { app?: boolean; merge?: string | null }) {
  const dir = nieuweMap('feiten-pad-merge-', dirs);
  schrijf(dir, { '.claude/gates.json': JSON.stringify(gates(opzet)) });
  return draai(dir, [process.execPath, FEITEN, 'pad', pad]);
}

/** The first part of the line is the existing output (schrijven …, besluit …); the rest is the new `merge` part. */
function eindigtOp(pad: string, opzet: { app?: boolean; merge?: string | null }, slot: string) {
  const uit = feitenPad(pad, opzet);

  expect(uit.status).toBe(0);
  expect(uit.stdout.startsWith(`${pad}: schrijven `)).toBe(true);
  expect(uit.stdout).toMatch(/, besluit [^,]+ \([^)]*\)/);
  expect(uit.stdout.endsWith(`${slot}\n`)).toBe(true);
  return uit.stdout;
}

describe('agent-samenvoegen/AC-13 feiten.mjs pad: who merges, template', () => {
  test('agent-samenvoegen/AC-13: template, src/web/x.tsx ends with , merge hoofdsessie', () => {
    const uit = eindigtOp('src/web/x.tsx', {}, ', merge hoofdsessie');

    expect(uit).toContain('besluit agent');
  });

  test('agent-samenvoegen/AC-13: template, src/shared/permissions.ts ends with , merge eigenaar', () => {
    eindigtOp('src/shared/permissions.ts', {}, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: template, the existing line stays unchanged before the merge part', () => {
    const uit = feitenPad('src/web/x.tsx', {});

    expect(uit.stdout).toBe('src/web/x.tsx: schrijven vrij (standaard), besluit agent (src/**), merge hoofdsessie\n');
  });
});

describe('agent-samenvoegen/AC-13 feiten.mjs pad: who merges, app', () => {
  test('agent-samenvoegen/AC-13: app, docs/specs/x.md: merge hoofdsessie with the status line note', () => {
    eindigtOp('docs/specs/x.md', { app: true }, ', merge hoofdsessie (status line of a spec: eigenaar)');
  });

  test('agent-samenvoegen/AC-13: app, docs/template/specs/x.md is core zone: merge eigenaar', () => {
    eindigtOp('docs/template/specs/x.md', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, src/api/app.ts ends with , merge hoofdsessie', () => {
    eindigtOp('src/api/app.ts', { app: true }, ', merge hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: app, a vrij path such as payments/x.ts ends with , merge hoofdsessie', () => {
    eindigtOp('payments/x.ts', { app: true }, ', merge hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: app, src/core/x.ts ends with , merge eigenaar', () => {
    eindigtOp('src/core/x.ts', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, db/migrations/1_x.sql ends with , merge eigenaar', () => {
    eindigtOp('db/migrations/1_x.sql', { app: true }, ', merge eigenaar');
  });

  test('agent-samenvoegen/AC-13: app, a besluit-pr path (package.json) ends with , merge eigenaar', () => {
    eindigtOp('package.json', { app: true }, ', merge eigenaar');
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
  ])('agent-samenvoegen/AC-13: %s gives , merge eigenaar (modus)', (_naam, pad, opzet) => {
    const uit = eindigtOp(pad, opzet, ', merge eigenaar (modus)');

    expect(uit).not.toContain('hoofdsessie');
  });

  test('agent-samenvoegen/AC-13: an eigenaar path in mode eigenaar stays , merge eigenaar (modus), not without the suffix', () => {
    eindigtOp('src/shared/permissions.ts', { merge: 'eigenaar' }, ', merge eigenaar (modus)');
  });
});
