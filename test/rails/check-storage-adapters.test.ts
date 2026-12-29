import { cpSync, mkdtempSync, readdirSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { adapterErrors } from '../../scripts/kit/check-storage-adapters.mjs';

// Spec files, AC-30 (second part): `pnpm check:storage-adapters` fails for a defineFileStorage adapter without a test
// file that runs fileStorageContract on that adapter. The fixture repos are in
// test/rails/fixtures/storage-adapters/<geval>/ as files with the extension .fixture (so they stay out of typecheck,
// lint and depcruise); each test copies one to a temporary directory under TMPDIR (test/setup/tmp-root.ts cleans up)
// and strips the extension. What the check reports (the name adapterFouten, source file and the word
// fileStorageContract) is in the integration note of part A.

const repo = path.join(import.meta.dirname, '../..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/storage-adapters');
const SUITE = 'fileStorageContract';
const ADAPTER = 'src/api/storage/mijn-adapter.ts';

function fixtureRoot(testCase: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-storage-adapters-'));
  cpSync(path.join(FIXTURES, testCase), root, { recursive: true });
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.fixture')) continue;
    const file = path.join(entry.parentPath, entry.name);
    renameSync(file, file.slice(0, -'.fixture'.length));
  }
  return root;
}

describe('files/AC-30: an adapter without a suite fails', () => {
  test('files/AC-30: a defineFileStorage adapter without a test file fails with the source file and fileStorageContract', () => {
    const errors = adapterErrors(fixtureRoot('zonder-suite'));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
  });

  test('files/AC-30: a suite on another adapter does not count for this adapter', () => {
    const errors = adapterErrors(fixtureRoot('suite-op-andere-adapter'));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
    expect(errors[0]).not.toContain('andere-adapter.ts');
  });

  test('files/AC-30: defineFileStorage through a re-export under another name is still found and fails without a suite', () => {
    const errors = adapterErrors(fixtureRoot('re-export-andere-naam'));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
  });

  test('files/AC-30: defineFileStorage through an import alias is still found and fails without a suite', () => {
    const errors = adapterErrors(fixtureRoot('import-alias'));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
  });
});

describe('files/AC-30: the check cannot be evaded', () => {
  test.each([
    ['a namespace import (import * as storage; storage.defineFileStorage)', 'namespace-import'],
    ['a barrel with export * that passes the port on', 'barrel-export-star'],
    ['a destructuring of a namespace import (const { defineFileStorage: d } = s)', 'destructurering'],
    ['an own fileStorageContract in a helper file that "covers" the adapter', 'nep-contract'],
    ['a suite that names the adapter only as an argument (the suite runs on another adapter)', 'suite-alleen-argument'],
  ])('files/AC-30: %s fails with the adapter file and fileStorageContract', (_, testCase) => {
    const errors = adapterErrors(fixtureRoot(testCase));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
  });
});

describe('files/AC-30: more ways to evade the check', () => {
  test.each([
    ['an alias variable (const define = storage.defineFileStorage)', 'alias-variabele'],
    ["an element access (storage['defineFileStorage'](…))", 'element-access'],
    ['a comma call ((0, storage.defineFileStorage)(…))', 'comma-aanroep'],
    ['a call through .call(undefined, …)', 'call-aanroep'],
    ['a factory whose suite calls the factory but returns another covered adapter', 'fabriek-andere-storage'],
    [
      'a suite in which storage: mijnAdapter sits in an object that the setup does not return',
      'object-niet-teruggegeven',
    ],
  ])('files/AC-30: %s fails with the adapter file and fileStorageContract', (_, testCase) => {
    const errors = adapterErrors(fixtureRoot(testCase));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(ADAPTER);
    expect(errors[0]).toContain(SUITE);
  });

  test('files/AC-30: a factory with a suite whose setup (block body) calls the factory and returns that storage gives []', () => {
    expect(adapterErrors(fixtureRoot('fabriek-blok-body'))).toStrictEqual([]);
  });
});

describe('files/AC-30: the check scans deploy/ too', () => {
  test('files/AC-30: an adapter in deploy/mijnhost/opslag.ts with a suite in deploy/mijnhost/opslag.test.ts gives []', () => {
    expect(adapterErrors(fixtureRoot('deploy-met-suite'))).toStrictEqual([]);
  });

  test('files/AC-30: the same adapter without a suite fails with the source file and fileStorageContract', () => {
    const errors = adapterErrors(fixtureRoot('deploy-zonder-suite'));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('deploy/mijnhost/opslag.ts');
    expect(errors[0]).toContain(SUITE);
  });
});

describe('files/AC-30: an adapter with a suite passes', () => {
  test('files/AC-30: an adapter with a test file that runs fileStorageContract on it gives []', () => {
    expect(adapterErrors(fixtureRoot('met-suite'))).toStrictEqual([]);
  });

  test('files/AC-30: a suite that imports the adapter through a re-export counts (the import is followed to the source)', () => {
    expect(adapterErrors(fixtureRoot('suite-via-reexport'))).toStrictEqual([]);
  });

  test('files/AC-30: a suite with fileStorageContractCases counts too', () => {
    expect(adapterErrors(fixtureRoot('suite-met-cases'))).toStrictEqual([]);
  });

  test('files/AC-30: defineFileStorage in a test file is no adapter and gives []', () => {
    expect(adapterErrors(fixtureRoot('alleen-in-testbestand'))).toStrictEqual([]);
  });

  test('files/AC-30: an empty repo gives []', () => {
    expect(adapterErrors(mkdtempSync(path.join(tmpdir(), 'check-storage-adapters-leeg-')))).toStrictEqual([]);
  });

  // Reads the whole repo: 10 s alone, above the default 15 s in a full gate:fast run on a slow machine.
  test('files/AC-30: the real repo gives []', () => {
    expect(adapterErrors(repo)).toStrictEqual([]);
  }, 60_000);
});
