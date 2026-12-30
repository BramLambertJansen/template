import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { deriveDependencyCruiserOverlay } from '../../scripts/kit/starter-overlays.mjs';
import { expectAbsent } from '../support/absence.ts';

// `check:layers` of the starter: a derived overlay of .dependency-cruiser.mjs plus a plain `depcruise` run.
const REPO = path.join(import.meta.dirname, '../..');
const read = (rel: string): string => readFileSync(path.join(REPO, rel), 'utf8');
const source = read('.dependency-cruiser.mjs');
const overlay = read('starter/.dependency-cruiser.mjs');
const ruleNames = (text: string): string[] => [...text.matchAll(/^ {6}name: '([^']+)',$/gm)].map((m) => m[1] ?? '');

describe('the starter layer config', () => {
  test('has exactly the rules of the template config', () => {
    expect(ruleNames(overlay).length).toBeGreaterThan(0);
    expect(ruleNames(overlay)).toEqual(ruleNames(source));
  });

  test('has no spec, ADR, R-id or ratchet wording', () => {
    expectAbsent(
      overlay,
      /ADR \d|R-[A-Z]+-\d|ratchet|baseline\.json|\bspec [a-z]|framework|koppelingsvorm|integration-form/,
      {
        recognizes: [
          'ADR 0040',
          'R-EXC-07',
          'the ratchet',
          'baseline.json',
          'spec mail-outbox',
          'framework §2',
          'koppelingsvorm',
          'check-integration-form',
        ],
      },
    );
  });

  test('is declared as a check script, a CI job and a required check', () => {
    const pkg = read('starter/package.json');
    const ci = read('starter/github/workflows/ci.yml');
    const ruleset = read('starter/github/ruleset.json');

    expect(pkg).toContain(
      '"check:layers": "node node_modules/dependency-cruiser/bin/dependency-cruiser.mjs src --config .dependency-cruiser.mjs"',
    );
    expect(ci).toMatch(/^ {8}check: \[[^\]]*\bcheck:layers\b[^\]]*\]$/m);
    expect(ruleset).toContain('"context": "check:layers"');
  });
});

describe('the derivation fails loudly when the template no longer matches', () => {
  test('the real template derives without error', () => {
    expect(() => deriveDependencyCruiserOverlay(source)).not.toThrow();
  });

  test.each([
    ['the header', 'const WEB =', 'const WEB_ ='],
    ['the testing modules comment', ' (spec koppelingsvorm, spec schillen): only from tests', 'x'],
    ['the core comment', 'the app passes what core needs as an argument (ADR 0040).', 'x'],
    ['the web comment', 'the contracts are in src/shared/contracts (ADR 0040).', 'x'],
    ['the mail-outbox comment', '(spec mail-outbox, part B)', 'x'],
    ['the integration switch comment', 'spec koppelingsregister) and testing.ts', 'x'],
    ['the outbound client comment', 'the switch always applies (spec koppelingsregister).', 'x'],
    ['the auth testing comment', ' (cheap password hash, spec test-password-hashing)', 'x'],
    ['the fake partner comment', ' (fake partner, R-EXC-07)', 'x'],
    ['the contract factory comment', ' (contract test factory with vitest and test reading, spec koppelingsvorm)', 'x'],
    ['the shell test comment', ' (contract test of a shell with vitest and Testing Library, spec schillen)', 'x'],
    ['the port comment', ' stay behind the port (spec koppelingsvorm). The port', 'x'],
    ['the port rule comment', 'leaks through z.infer to the route; spec koppelingsvorm).', 'x'],
  ])('without %s', (_name, anchor, by) => {
    expect(source).toContain(anchor);
    expect(() => deriveDependencyCruiserOverlay(source.replace(anchor, by))).toThrow(/\.dependency-cruiser\.mjs/);
  });

  test('a cut that matches twice is refused too', () => {
    const twice = `${source}\n// the app passes what core needs as an argument (ADR 0040).`;

    expect(() => deriveDependencyCruiserOverlay(twice)).toThrow(/found 2/);
  });
});

describe('check:layers on a small app', () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  /** A fresh root per test, with the given files. */
  function fixture(files: Record<string, string>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'layers-'));
    roots.push(root);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      writeFileSync(path.join(root, rel), text);
    }
    return root;
  }

  function run(root: string): { status: number | null; out: string } {
    const bin = path.join(REPO, 'node_modules/.bin/depcruise');
    const result = spawnSync(bin, ['src', '--config', path.join(REPO, 'starter/.dependency-cruiser.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    return { status: result.status, out: result.stdout + result.stderr };
  }

  const API = { 'src/api/handler.ts': 'export const handler = 2;\n' };

  test('accepts web code that imports shared', () => {
    const root = fixture({
      'src/shared/x.ts': 'export const x = 1;\n',
      'src/web/ok.ts': "import { x } from '../shared/x.ts';\nexport const ok = x;\n",
    });

    expect(run(root).status).toBe(0);
  });

  test('refuses src/web -> src/api', () => {
    const root = fixture({
      ...API,
      'src/web/bad.ts': "import { handler } from '../api/handler.ts';\nexport const bad = handler;\n",
    });
    const refused = run(root);

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('web-not-to-api');
  });

  test('refuses src/shared -> src/web', () => {
    const root = fixture({
      'src/web/ok.ts': 'export const ok = 1;\n',
      'src/shared/leak.ts': "import { ok } from '../web/ok.ts';\nexport const leak = ok;\n",
    });
    const refused = run(root);

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('shared-only-shared');
  });

  test('refuses src/core -> app code', () => {
    const root = fixture({
      ...API,
      'src/core/api/c.ts': "import { handler } from '../../api/handler.ts';\nexport const c = handler;\n",
    });
    const refused = run(root);

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('core-not-to-app');
  });

  test('refuses production code that imports a testing module, and accepts a test file', () => {
    const testing = { 'src/core/api/db/testing.ts': 'export const pool = 1;\n' };
    const production = fixture({
      ...testing,
      'src/api/prod.ts': "import { pool } from '../core/api/db/testing.ts';\nexport const prod = pool;\n",
    });
    const test_ = fixture({
      ...testing,
      'src/api/prod.test.ts': "import { pool } from '../core/api/db/testing.ts';\nexport const prod = pool;\n",
    });
    const refused = run(production);

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('testing-only-in-tests');
    expect(run(test_).status).toBe(0);
  });

  // The stubs resolve the packages, so that only a layer rule can refuse.
  const DRIZZLE = {
    'node_modules/drizzle-orm/package.json':
      '{"name":"drizzle-orm","type":"module","exports":{".":"./index.js","./pg-core":"./pg-core.js"}}',
    'node_modules/drizzle-orm/index.js': 'export const sql = 1;\n',
    'node_modules/drizzle-orm/pg-core.js': 'export const pgTable = 1;\n',
    'node_modules/pg/package.json': '{"name":"pg","main":"index.js"}',
    'node_modules/pg/index.js': 'export default 1;\n',
  };

  test.each([
    ['a database driver', "import pg from 'pg';\nexport const y = pg;\n", 'api-only-query-builder'],
    [
      'the outbound client factory',
      "import { make } from '../outbound/create.ts';\nexport const y = make;\n",
      'outbound-client-only-in-core',
    ],
  ])('account-module/AC-9: refuses %s in src/core/api/account', (_what, code, rule) => {
    const root = fixture({
      ...DRIZZLE,
      'src/core/api/outbound/create.ts': 'export const make = 1;\n',
      'src/core/api/account/bad.ts': code,
    });
    const refused = run(root);

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain(rule);
  });

  test('account-module/AC-9: accepts the query builder and the core schema in src/core/api/account', () => {
    const root = fixture({
      ...DRIZZLE,
      'src/core/api/db/schema.ts': "import { pgTable } from 'drizzle-orm/pg-core';\nexport const roles = pgTable;\n",
      'src/core/api/account/ok.ts':
        "import { sql } from 'drizzle-orm';\nimport { roles } from '../db/schema.ts';\nexport const ok = [sql, roles];\n",
    });
    const result = run(root);

    expect(result.out).toContain('no dependency violations found');
    expect(result.status).toBe(0);
  });

  test('exits non-zero in a root without src', () => {
    const root = fixture({});

    expect(run(root).status).not.toBe(0);
  });
});
