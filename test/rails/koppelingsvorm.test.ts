import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { koppelingsmappen, koppelingsvormFouten } from '../../scripts/kit/check-koppelingsvorm.mjs';
import { integrations } from '../../src/api/integrations/index.ts';

// Spec koppelingsvorm, AC-1 to AC-4: the check on the fixed shape per integration. The fixture directories are in a
// temporary directory under TMPDIR (test/setup/tmp-root.ts cleans up), so no .ts fixtures get into typecheck, lint or
// depcruise.

const repo = path.join(import.meta.dirname, '../..');
const PARTS = ['port.ts', 'adapter.ts', 'schemas.ts', 'contract.test.ts', 'fixtures'] as const;

// An empty app root with src/api/integrations/index.ts.
function appRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'koppelingsvorm-'));
  mkdirSync(path.join(root, 'src/api/integrations'), { recursive: true });
  writeFileSync(path.join(root, 'src/api/integrations/index.ts'), 'export const integrations = [];\n');
  return root;
}

function dirOf(root: string, name: string): string {
  return path.join(root, 'src/api/integrations', name);
}

// A directory in the fixed shape: five parts, one fixture, describeContract( with the name as literal text.
function goodMap(root: string, name: string): string {
  const dir = dirOf(root, name);
  mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
  writeFileSync(
    path.join(dir, 'port.ts'),
    'export interface Port { readonly item: (id: string) => Promise<string> }\n',
  );
  writeFileSync(path.join(dir, 'adapter.ts'), 'export const createAdapter = () => () => ({});\n');
  writeFileSync(path.join(dir, 'schemas.ts'), "import { z } from 'zod';\nexport const item = z.object({});\n");
  writeFileSync(path.join(dir, 'contract.test.ts'), `describeContract({ name: '${name}', probe: {} }, []);\n`);
  writeFileSync(path.join(dir, 'fixtures/item.json'), '{ "id": "i-1" }\n');
  return dir;
}

function errorsFor(root: string, names: readonly string[]): string[] {
  return koppelingsvormFouten({ items: koppelingsmappen(root), names });
}

describe('koppelingsvorm/AC-1: a directory in the fixed shape', () => {
  test('koppelingsvorm/AC-1: all five parts, a fixture and describeContract with the name give []', () => {
    const root = appRoot();
    goodMap(root, 'samplepartner');

    expect(errorsFor(root, ['samplepartner'])).toStrictEqual([]);
  });

  test.each(PARTS)('koppelingsvorm/AC-1: without %s exactly one error that names directory and part', (part) => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, part), { recursive: true });

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('samplepartner');
    expect(errors[0]).toContain(part);
  });
});

describe('koppelingsvorm/AC-2: deviations in registry and content', () => {
  test('koppelingsvorm/AC-2: a directory that is not in names', () => {
    const root = appRoot();
    goodMap(root, 'samplepartner');

    const errors = errorsFor(root, []);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('samplepartner');
  });

  test('koppelingsvorm/AC-2: a name in names without a directory', () => {
    const root = appRoot();

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('samplepartner');
  });

  test('koppelingsvorm/AC-2: a loose file beside index.ts', () => {
    const root = appRoot();
    goodMap(root, 'samplepartner');
    writeFileSync(path.join(root, 'src/api/integrations/helper.ts'), 'export const helper = 1;\n');

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('helper.ts');
  });

  test('koppelingsvorm/AC-2: an extra file in a directory', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    writeFileSync(path.join(dir, 'helper.ts'), 'export const helper = 1;\n');

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('samplepartner');
    expect(errors[0]).toContain('helper.ts');
  });

  test('koppelingsvorm/AC-2: an empty fixtures/', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, 'fixtures/item.json'));

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('fixtures');
  });

  test.each([
    ['without describeContract(', "export const contract = { name: 'samplepartner' };\n"],
    ['without the directory name as literal text', 'describeContract({ name: NAAM }, []); // samplepartner\n'],
    ['with another name as literal text', "describeContract({ name: 'samplepartner-two' }, []);\n"],
  ])('koppelingsvorm/AC-2: contract.test.ts %s', (_label, text) => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    writeFileSync(path.join(dir, 'contract.test.ts'), text);

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('contract.test.ts');
  });

  test('koppelingsvorm/AC-2: the name in double quotes counts as literal text', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    writeFileSync(path.join(dir, 'contract.test.ts'), 'describeContract({ name: "samplepartner" }, []);\n');

    expect(errorsFor(root, ['samplepartner'])).toStrictEqual([]);
  });

  test('koppelingsvorm/AC-2: on the repo itself the check gives []', () => {
    expect(koppelingsvormFouten({ items: koppelingsmappen(repo), names: integrations.names })).toStrictEqual([]);
  });
});

describe('koppelingsvorm/AC-3: name, kind and symlinks', () => {
  test('koppelingsvorm/AC-3: a directory Sample_Partner (outside the pattern)', () => {
    const root = appRoot();
    goodMap(root, 'Sample_Partner');

    const errors = errorsFor(root, ['Sample_Partner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Sample_Partner');
  });

  test('koppelingsvorm/AC-3: a directory port.ts instead of a file', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, 'port.ts'));
    mkdirSync(path.join(dir, 'port.ts'));
    writeFileSync(path.join(dir, 'port.ts/index.ts'), 'export {};\n');

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('port.ts');
  });

  test('koppelingsvorm/AC-3: a file fixtures instead of a directory', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, 'fixtures'), { recursive: true });
    writeFileSync(path.join(dir, 'fixtures'), '{}\n');

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('fixtures');
  });

  test('koppelingsvorm/AC-3: a symlink as a part', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    const elsewhere = path.join(root, 'elsewhere.ts');
    writeFileSync(elsewhere, 'export interface Port { readonly item: (id: string) => Promise<string> }\n');
    rmSync(path.join(dir, 'port.ts'));
    symlinkSync(elsewhere, path.join(dir, 'port.ts'));

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors.some((error) => error.includes('port.ts'))).toBe(true);
  });

  test('koppelingsvorm/AC-3: a symlink in fixtures/', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    const elsewhere = path.join(root, 'elsewhere.json');
    writeFileSync(elsewhere, '{}\n');
    symlinkSync(elsewhere, path.join(dir, 'fixtures/gelinkt.json'));

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors.some((error) => error.includes('gelinkt.json'))).toBe(true);
  });
});

describe('koppelingsvorm/AC-4: hidden names, subdirectories and an app without integrations', () => {
  test('koppelingsvorm/AC-4: fixtures/ with only .gitkeep gives "fixtures without a file"', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, 'fixtures/item.json'));
    writeFileSync(path.join(dir, 'fixtures/.gitkeep'), '');

    const errors = errorsFor(root, ['samplepartner']);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('fixtures without a file');
  });

  test('koppelingsvorm/AC-4: fixtures/ with only a file in a subdirectory gives []', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    rmSync(path.join(dir, 'fixtures/item.json'));
    mkdirSync(path.join(dir, 'fixtures/items'));
    writeFileSync(path.join(dir, 'fixtures/items/i-1.json'), '{ "id": "i-1" }\n');

    expect(errorsFor(root, ['samplepartner'])).toStrictEqual([]);
  });

  test('koppelingsvorm/AC-4: a .DS_Store beside the five parts and beside index.ts gives []', () => {
    const root = appRoot();
    const dir = goodMap(root, 'samplepartner');
    writeFileSync(path.join(dir, '.DS_Store'), '');
    writeFileSync(path.join(root, 'src/api/integrations/.DS_Store'), '');

    expect(errorsFor(root, ['samplepartner'])).toStrictEqual([]);
  });

  test('koppelingsvorm/AC-4: without src/api/integrations the check gives [] without an exception', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'koppelingsvorm-empty-'));

    expect(koppelingsmappen(root)).toStrictEqual([]);
    expect(koppelingsvormFouten({ items: koppelingsmappen(root), names: [] })).toStrictEqual([]);
  });
});
