import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// Acceptance tests resource-generator/AC-1 (docs/template/specs/resource-generator.md): the generated contract checks
// `:id` as a UUID, before the handler and so before the database. The contract is really loaded.

const NODIG = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
];

const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: notities\n---\n\n# notities\n';
const werkmap = path.join(import.meta.dirname, `.tmp-id-${String(process.pid)}`);
const tijdelijk: string[] = [];

const schema = z.instanceof(z.ZodType);
const moduleSchema = z.object({
  notitiesUpdateInput: schema,
  notitiesDeleteContract: z.object({ input: schema }),
});
let contract: z.infer<typeof moduleSchema> | undefined;

beforeAll(async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-id-'));
  tijdelijk.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/notities.md'), goedgekeurd);
  const p = await plan(root, 'notities', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  const schrijf = (pad: string, tekst: string) => {
    mkdirSync(path.dirname(path.join(werkmap, pad)), { recursive: true });
    writeFileSync(path.join(werkmap, pad), tekst);
  };
  for (const pad of [
    'src/shared/contracts/notities.ts',
    'src/shared/ids.ts',
    'src/shared/limits.ts',
    'src/shared/permissions.ts',
  ])
    schrijf(pad, p.bestanden.find((b) => b.pad === pad)?.inhoud ?? '');
  schrijf('src/shared/contracts/kit.ts', readFileSync('src/shared/contracts/kit.ts', 'utf8'));
  const mod: unknown = await import(pathToFileURL(path.join(werkmap, 'src/shared/contracts/notities.ts')).href);
  const geparsed = moduleSchema.safeParse(mod);
  contract = geparsed.success ? geparsed.data : undefined;
});

afterAll(() => {
  rmSync(werkmap, { recursive: true, force: true });
  for (const map of tijdelijk) rmSync(map, { recursive: true, force: true });
});

const geldig = '3f2c1a9e-8b7d-4c6e-9f1a-2b3c4d5e6f70';

describe('padparameter :id van het gegenereerde contract (resource-generator/AC-1)', () => {
  test('resource-generator/AC-1: het contract exporteert notitiesUpdateInput en notitiesDeleteContract.input', () => {
    expect(contract).toBeDefined();
  });

  test('resource-generator/AC-1: notitiesUpdateInput weigert abc en een pad-achtige waarde, de UUID als basis slaagt', () => {
    expectNegativeTable({
      base: { id: geldig },
      check: (invoer) => contract?.notitiesUpdateInput.safeParse(invoer).success === true,
      cases: [
        { name: 'id is abc', change: () => ({ id: 'abc' }) },
        { name: 'id is een pad-achtige waarde', change: () => ({ id: '..%2F..%2Fx' }) },
      ],
    });
  });

  test('resource-generator/AC-1: de input van notitiesDeleteContract weigert abc en een pad-achtige waarde, de UUID als basis slaagt', () => {
    expectNegativeTable({
      base: { id: geldig },
      check: (invoer) => contract?.notitiesDeleteContract.input.safeParse(invoer).success === true,
      cases: [
        { name: 'id is abc', change: () => ({ id: 'abc' }) },
        { name: 'id is een pad-achtige waarde', change: () => ({ id: '..%2F..%2Fx' }) },
      ],
    });
  });

  test('resource-generator/AC-1: een geldige UUID slaagt bij notitiesUpdateInput', () => {
    expect(contract?.notitiesUpdateInput.safeParse({ id: geldig }).success).toBe(true);
  });

  test('resource-generator/AC-1: een geldige UUID slaagt bij de input van notitiesDeleteContract', () => {
    expect(contract?.notitiesDeleteContract.input.safeParse({ id: geldig }).success).toBe(true);
  });
});
