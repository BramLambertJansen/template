import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { expectAbsent } from '../support/absence.ts';

// suitecontract/AC-3 (docs/template/specs/suite-volgt-contract.md, Ontwerp 2): the contract that pnpm new:resource makes
// gives its search a `pageSize: <NAME>_PAGE_SIZE`, so that the list route accepts `limit` up to and including
// that limit and the suite can send it. CHANGED by spec page-buttons: that search is now defineTableSearch. The generated contract module is really loaded (like
// test/rails/new-resource-list.test.ts), now with src/shared/limits.ts added: the contract imports the constant from
// it.

const NEEDED = [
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

const temporaryDirs: string[] = [];

afterAll(() => {
  for (const map of temporaryDirs) rmSync(map, { recursive: true, force: true });
});

function copy(name: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-limit-'));
  temporaryDirs.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, `docs/specs/${name}.md`),
    `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`,
  );
  return root;
}

const modules = z.record(z.string(), z.unknown());
const zodSchema = z.instanceof(z.ZodType);
const listContract = z.object({ input: z.instanceof(z.ZodObject), method: z.literal('GET') });
const searchModule = z.object({ pageSize: z.number().optional(), api: zodSchema, web: zodSchema });

interface Loaded {
  readonly contract: string;
  readonly route: string;
  readonly list: z.infer<typeof listContract> | undefined;
  readonly search: z.infer<typeof searchModule> | undefined;
  readonly limit: number | undefined;
}

const CASES = [
  { name: 'kit-probe-notes', camel: 'kitProbeNotes', constant: 'KIT_PROBE_NOTES_PAGE_SIZE' },
  { name: 'kit-probe-work-items', camel: 'kitProbeWorkItems', constant: 'KIT_PROBE_WORK_ITEMS_PAGE_SIZE' },
] as const;

const loaded = new Map<string, Loaded>();

beforeAll(async () => {
  for (const { name, camel, constant } of CASES) {
    const root = copy(name);
    const p = await plan(root, name, { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const file = (filePath: string) => p.files.find((b) => b.filePath === filePath)?.content ?? '';
    const worktree = path.join(import.meta.dirname, `.tmp-limit-${name}-${String(process.pid)}`);
    temporaryDirs.push(worktree);
    const write = (filePath: string, text: string) => {
      mkdirSync(path.dirname(path.join(worktree, filePath)), { recursive: true });
      writeFileSync(path.join(worktree, filePath), text);
    };
    // The generated files the contract needs; kit.ts is the real file. limits.ts is new in this list:
    // the contract imports <NAME>_PAGE_SIZE from it.
    for (const filePath of [
      `src/shared/contracts/${name}.ts`,
      'src/shared/ids.ts',
      'src/shared/permissions.ts',
      'src/shared/limits.ts',
    ])
      write(filePath, file(filePath));
    cpSync('src/shared/contracts/kit.ts', path.join(worktree, 'src/shared/contracts/kit.ts'));
    const contractModule = modules.parse(
      await import(pathToFileURL(path.join(worktree, `src/shared/contracts/${name}.ts`)).href),
    );
    const limitsModule = modules.parse(await import(pathToFileURL(path.join(worktree, 'src/shared/limits.ts')).href));
    const limit = limitsModule[constant];
    loaded.set(name, {
      contract: file(`src/shared/contracts/${name}.ts`),
      route: file(`src/api/routes/${name}.ts`),
      list: listContract.safeParse(contractModule[`${camel}ListContract`]).data,
      search: searchModule.safeParse(contractModule[`${camel}Search`]).data,
      limit: typeof limit === 'number' ? limit : undefined,
    });
  }
}, 60_000);

function from(name: string): Loaded {
  const found = loaded.get(name);
  if (found === undefined) throw new Error(`no loaded result for ${name}`);
  return found;
}

for (const { name, constant } of CASES) {
  describe(`suitecontract/AC-3: generated list contract of ${name}`, () => {
    test(`suitecontract/AC-3: ${name}: the list contract and <NAME>_PAGE_SIZE are loaded (so the rest of this group proves something)`, () => {
      expect(from(name).list).toBeDefined();
      expect(from(name).limit).toBeGreaterThan(0);
    });

    test(`suitecontract/AC-3: ${name}: the list route accepts limit up to and including ${constant}, also as query text`, () => {
      const { list, limit } = from(name);

      expect(limit).toBeDefined();
      expect(list?.input.safeParse({ limit: 1 }).success).toBe(true);
      expect(list?.input.safeParse({ limit }).success).toBe(true);
      expect(list?.input.safeParse({ limit: String(limit) }).success).toBe(true);
    });

    test(`suitecontract/AC-3: ${name}: the list route refuses limit ${constant} + 1, 0 and nonsense`, () => {
      const { list, limit } = from(name);

      expect(limit).toBeDefined();
      expect(list?.input.safeParse({ limit: (limit ?? 0) + 1 }).success).toBe(false);
      expect(list?.input.safeParse({ limit: 0 }).success).toBe(false);
      expect(list?.input.safeParse({ limit: 'abc' }).success).toBe(false);
    });

    test(`suitecontract/AC-3: ${name}: without limit ${constant} applies`, () => {
      const { list, limit } = from(name);

      expect(limit).toBeDefined();
      expect(list?.input.safeParse({}).data).toMatchObject({ limit });
    });

    test(`suitecontract/AC-3: ${name}: ListSearch.pageSize is ${constant} and the web schema has no limit`, () => {
      const { search, limit } = from(name);

      expect(search?.pageSize).toBe(limit);
      expect(search?.web.safeParse({ limit: 3 }).data).toStrictEqual({});
    });

    test(`suitecontract/AC-3: ${name}: the contract gives defineTableSearch pageSize: ${constant}`, () => {
      const { contract } = from(name);

      expect(contract).toMatch(/defineTableSearch\(/);
      expect(contract).toMatch(new RegExp(`pageSize:\\s*${constant}\\b`));
      expect(contract).toMatch(new RegExp(`import \\{[^}]*\\b${constant}\\b[^}]*\\} from '[^']*limits\\.ts'`));
    });

    test(`suitecontract/AC-3: ${name}: the generated route names input.limit and not the constant as the number of rows`, () => {
      const { route } = from(name);

      expect(route).toContain('input.limit');
      expectAbsent(route, new RegExp(`at\\s+most\\s+${constant}(?:\\s|//)+rows`), {
        recognizes: [`at most ${constant} rows`, `at most ${constant}\n// rows`],
      });
    });
  });
}
