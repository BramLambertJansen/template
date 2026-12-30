// Red tests for open point D (#1316), part 1: ONE shared loader scripts/kit/word-table.mjs exporting `woordtabel`,
// used by facts.mjs and pnpm-install.mjs. It resolves to the word table (rails/hooks/lib/bilingual.mjs), returns
// null only when that module itself is missing (a copy of scripts/kit/ without rails/) and rethrows every other error.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

const REPO = path.join(import.meta.dirname, '../..');
const MODULE = path.join(REPO, 'scripts/kit/word-table.mjs');
const CALLERS = ['scripts/kit/facts.mjs', 'scripts/kit/pnpm-install.mjs'] as const;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of only scripts/kit/ (all .mjs files, so the new module is included), without rails/. */
function kitCopy(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'woordtabel-'));
  dirs.push(root);
  const kit = path.join(root, 'scripts/kit');
  mkdirSync(kit, { recursive: true });
  for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
    if (name.endsWith('.mjs')) copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
  return root;
}

/** Runs `wordTable()` from the copy in a child process and reports `null`, the export names, or the thrown error. */
function run(root: string): { status: number | null; stdout: string; stderr: string } {
  const script = [
    "import { wordTable } from './scripts/kit/word-table.mjs';",
    'try {',
    '  const table = await wordTable();',
    '  console.log(JSON.stringify(table === null ? null : { exports: Object.keys(table).sort() }));',
    '} catch (error) {',
    '  console.log(JSON.stringify({ threw: String(error instanceof Error ? error.message : error) }));',
    '}',
  ].join('\n');
  writeFileSync(path.join(root, 'run.mjs'), script);
  return spawnSync(process.execPath, ['run.mjs'], { cwd: root, encoding: 'utf8' });
}

interface Loaded {
  wordTable: () => Promise<Record<string, unknown> | null>;
}

async function loadModule(): Promise<Loaded> {
  const mod: unknown = await import(pathToFileURL(MODULE).href);
  return unsafeCast<Loaded>(mod, 'word-table.mjs exports wordTable (asserted by the first test)');
}

function expectModule(): void {
  expect(existsSync(MODULE), 'scripts/kit/word-table.mjs exists').toBe(true);
}

describe('open point D #1316: shared word-table loader', () => {
  test('the module exports a function wordTable', async () => {
    expectModule();
    const mod = await loadModule();
    expect(typeof mod.wordTable).toBe('function');
  });

  test('in the real repo it resolves to the bilingual module with the exports both callers use', async () => {
    expectModule();
    const table = await (await loadModule()).wordTable();
    expect(table).not.toBeNull();
    expect(typeof table?.['dutchFlags'], 'pnpm-install.mjs and facts.mjs use dutchFlags').toBe('function');
    expect(typeof table?.['canonical'], 'facts.mjs uses canonical').toBe('function');
    const real: Record<string, unknown> = await import('../../rails/hooks/lib/bilingual.mjs');
    expect(Object.keys(table ?? {}).sort()).toStrictEqual(Object.keys(real).sort());
  });

  test('in a copy of scripts/kit/ without rails/ it resolves to null', () => {
    const root = kitCopy();
    expectModule();
    expect(existsSync(path.join(root, 'scripts/kit/word-table.mjs')), 'the copy carries the new module').toBe(true);
    const out = run(root);
    expect(out.stderr).toBe('');
    expect(out.stdout.trim()).toBe('null');
  });

  test('another import error of the bilingual module is rethrown, not turned into null', () => {
    const root = kitCopy();
    expectModule();
    const lib = path.join(root, 'rails/hooks/lib');
    mkdirSync(lib, { recursive: true });
    writeFileSync(path.join(lib, 'bilingual.mjs'), "import './missing-dependency.mjs';\nexport const x = 1;\n");
    const out = run(root);
    expect(out.stderr).toBe('');
    const result: unknown = JSON.parse(out.stdout.trim());
    expect(result).toHaveProperty('threw');
    expect(JSON.stringify(result)).toContain('missing-dependency.mjs');
  });
});

describe('open point D #1316: the callers no longer define their own loader (structure)', () => {
  test.each(CALLERS)('%s has no function wordTable of its own and imports the shared module', (file) => {
    const source = readFileSync(path.join(REPO, file), 'utf8');
    expectAbsent(source, /function\s+(?:woordtabel|wordTable)\b/, {
      recognizes: ['async function wordTable() {', 'function  woordtabel('],
    });
    expectAbsent(source, /TABLE_MISSING/, { recognizes: ['const TABLE_MISSING = /x/;'] });
    expect(source).toMatch(/from\s+'\.\/word-table\.mjs'/);
  });
});
