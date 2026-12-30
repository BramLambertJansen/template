import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ROOT, run, newDir, write } from './app-path-table-fixture.ts';

// agent-samenvoegen/AC-13: `node scripts/kit/facts.mjs path <path>` puts after the existing line `, merge owner` or
// `, merge main session`. The CLI runs in a fixture directory (cwd) with its own `.claude/gates.json`, derived from the
// real one.
const FACTS = path.join(ROOT, 'scripts/kit/facts.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function realGates(): Record<string, unknown> {
  const raw: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('gates.json is not an object');
  return Object.fromEntries(Object.entries(raw));
}

/** The real path table with `maintenance` (template) or without (app); `merge` by default `non-critical`. */
function gates(setup: { app?: boolean; merge?: string | null }): Record<string, unknown> {
  const rest = Object.fromEntries(
    Object.entries(realGates()).filter(([key]) => key !== 'maintenance' && key !== 'merge'),
  );
  const merge = setup.merge === undefined ? 'non-critical' : setup.merge;
  return {
    ...rest,
    ...(setup.app === true ? {} : { maintenance: { repository: 'BramLambertJansen/template' } }),
    ...(merge === null ? {} : { merge }),
  };
}

function factsPath(path: string, setup: { app?: boolean; merge?: string | null }) {
  const dir = newDir('feiten-pad-merge-', dirs);
  write(dir, { '.claude/gates.json': JSON.stringify(gates(setup)) });
  return run(dir, [process.execPath, FACTS, 'path', path]);
}

/** The first part of the line is the existing output (write …, decision …); the rest is the new `merge` part. */
function endsAt(path: string, setup: { app?: boolean; merge?: string | null }, slot: string) {
  const out = factsPath(path, setup);

  expect(out.status).toBe(0);
  expect(out.stdout.startsWith(`${path}: write `)).toBe(true);
  expect(out.stdout).toMatch(/, decision [^,]+ \([^)]*\)/);
  expect(out.stdout.endsWith(`${slot}\n`)).toBe(true);
  return out.stdout;
}

describe('agent-samenvoegen/AC-13 facts.mjs path: who merges, template', () => {
  test('agent-samenvoegen/AC-13: template, src/web/x.tsx ends with , merge main session', () => {
    const out = endsAt('src/web/x.tsx', {}, ', merge main session');

    expect(out).toContain('decision agent');
  });

  test('agent-samenvoegen/AC-13: template, src/shared/permissions.ts ends with , merge owner', () => {
    endsAt('src/shared/permissions.ts', {}, ', merge owner');
  });

  test('agent-samenvoegen/AC-13: template, the existing line stays unchanged before the merge part', () => {
    const out = factsPath('src/web/x.tsx', {});

    expect(out.stdout).toBe('src/web/x.tsx: write free (default), decision agent (src/**), merge main session\n');
  });
});

describe('agent-samenvoegen/AC-13 facts.mjs path: who merges, app', () => {
  test('agent-samenvoegen/AC-13: app, docs/specs/x.md: merge main session with the status line note', () => {
    endsAt('docs/specs/x.md', { app: true }, ', merge main session (status line of a spec: owner)');
  });

  test('agent-samenvoegen/AC-13: app, docs/template/specs/x.md is core zone: merge owner', () => {
    endsAt('docs/template/specs/x.md', { app: true }, ', merge owner');
  });

  test('agent-samenvoegen/AC-13: app, src/api/app.ts ends with , merge main session', () => {
    endsAt('src/api/app.ts', { app: true }, ', merge main session');
  });

  test('agent-samenvoegen/AC-13: app, a free path such as payments/x.ts ends with , merge main session', () => {
    endsAt('payments/x.ts', { app: true }, ', merge main session');
  });

  test('agent-samenvoegen/AC-13: app, src/core/x.ts ends with , merge owner', () => {
    endsAt('src/core/x.ts', { app: true }, ', merge owner');
  });

  test('agent-samenvoegen/AC-13: app, db/migrations/1_x.sql ends with , merge owner', () => {
    endsAt('db/migrations/1_x.sql', { app: true }, ', merge owner');
  });

  test('agent-samenvoegen/AC-13: app, a decision-pr path (package.json) ends with , merge owner', () => {
    endsAt('package.json', { app: true }, ', merge owner');
  });
});

describe('agent-samenvoegen/AC-13 facts.mjs path: mode', () => {
  test.each([
    ['template, merge missing', 'src/web/x.tsx', { merge: null }],
    ['template, merge is owner', 'src/web/x.tsx', { merge: 'owner' }],
    ['app, merge missing', 'src/api/app.ts', { app: true, merge: null }],
    ['app, merge is owner', 'src/api/app.ts', { app: true, merge: 'owner' }],
    ['app, merge is owner, specpad', 'docs/specs/x.md', { app: true, merge: 'owner' }],
  ])('agent-samenvoegen/AC-13: %s gives , merge owner (mode)', (_name, path, setup) => {
    const out = endsAt(path, setup, ', merge owner (mode)');

    expect(out).not.toContain('main session');
  });

  // CHANGED (english-conversion-contract/AC-1): the values of `merge` are a closed list; was `merge owner (mode)`.
  test('agent-samenvoegen/AC-13: template, merge is unknown refuses the file and names no merger', () => {
    const out = factsPath('src/web/x.tsx', { merge: 'always' });

    expect(out.status).toBe(1);
    expect(out.stderr).toContain('.claude/gates.json: unknown value "always" for "merge"');
    expect(out.stdout).toBe('');
  });

  test('agent-samenvoegen/AC-13: an owner path in mode owner stays , merge owner (mode), not without the suffix', () => {
    endsAt('src/shared/permissions.ts', { merge: 'owner' }, ', merge owner (mode)');
  });
});
