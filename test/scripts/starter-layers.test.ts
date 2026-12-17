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

describe('the starter layer config', () => {
  test('keeps the app layer rules and drops the kit-only rules', () => {
    for (const name of ['core-niet-naar-app', 'web-niet-naar-api', 'shared-alleen-shared', 'db-alleen-via-index']) {
      expect(overlay, name).toContain(`name: '${name}'`);
    }
    for (const name of ['uitgaande-client-alleen-in-core', 'testing-alleen-in-tests', 'koppeling-via-poort']) {
      expect(overlay, name).not.toContain(name);
    }
    expect(overlay).not.toContain('poort-zonder-http');
  });

  test('has no kit-only wording', () => {
    expectAbsent(overlay, /ADR \d|ratchet|baseline\.json|\bspec [a-z]|framework|koppelingsvorm|TESTING/, {
      recognizes: [
        'ADR 0040',
        'the ratchet',
        'baseline.json',
        'spec mail-outbox',
        'framework §2',
        'koppelingsvorm',
        'TESTING_VAN',
      ],
    });
  });

  test('is declared as a check script, a CI job and a required check', () => {
    const pkg = read('starter/package.json');
    const ci = read('starter/github/workflows/ci.yml');
    const ruleset = read('starter/github/ruleset.json');

    expect(pkg).toContain('"check:layers": "depcruise src --config .dependency-cruiser.mjs"');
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
    ['the TESTING constants', 'const TESTING_VAN =', 'const OTHER ='],
    ['an ADR comment', 'the app passes what core needs as an argument (ADR 0040).', 'x'],
    ['the web comment', 'the contracts are in src/shared/contracts (ADR 0040).', 'x'],
    ['the mail-outbox comment', '(spec mail-outbox, part B)', 'x'],
    ['the registry comment', 'spec koppelingsregister) and testing.ts', 'x'],
    ['a kit-only rule', "name: 'koppeling-via-poort',", "name: 'other',"],
  ])('without %s', (_name, anchor, by) => {
    expect(source).toContain(anchor);
    expect(() => deriveDependencyCruiserOverlay(source.replace(anchor, by))).toThrow(/\.dependency-cruiser\.mjs/);
  });

  test('a kit-only rule that appears twice is refused', () => {
    expect(() => deriveDependencyCruiserOverlay(`${source}\n      name: 'poort-zonder-http',`)).toThrow(
      /expected exactly one rule/,
    );
  });
});

describe('pnpm check:layers on a small app', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'layers-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function put(rel: string, text: string): void {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }

  function run(): { status: number | null; out: string } {
    const bin = path.join(REPO, 'node_modules/.bin/depcruise');
    const result = spawnSync(bin, ['src', '--config', path.join(REPO, 'starter/.dependency-cruiser.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    return { status: result.status, out: result.stdout + result.stderr };
  }

  test('accepts web code that imports shared, and refuses src/web -> src/api', () => {
    put('src/shared/x.ts', 'export const x = 1;\n');
    put('src/api/handler.ts', 'export const handler = 2;\n');
    put('src/web/ok.ts', "import { x } from '../shared/x.ts';\nexport const ok = x;\n");

    expect(run().status).toBe(0);

    put('src/web/bad.ts', "import { handler } from '../api/handler.ts';\nexport const bad = handler;\n");
    const refused = run();

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('web-niet-naar-api');
  });

  test('refuses src/shared -> src/web', () => {
    put('src/shared/leak.ts', "import { ok } from '../web/ok.ts';\nexport const leak = ok;\n");
    const refused = run();

    expect(refused.status).not.toBe(0);
    expect(refused.out).toContain('shared-alleen-shared');
  });
});
