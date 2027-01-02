import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, test } from 'vitest';
import { assemble, classRules, globToRegExp, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Ticket 49 (docs/plans/backlog/app-updates.md §3): every file of the assembled starter has exactly one class, kit, seed,
// merged or generated, by its place in the app.

const REPO = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-classes-'));
  dirs.push(dir);
  return dir;
}

/** A small repo: two manifest files and one overlay that lands under .github/. */
function fakeRepo(classes: unknown): string {
  const repo = tmp();
  const files: Record<string, string> = {
    '.kit/starter.json': JSON.stringify({ files: ['core/a.ts', 'app/b.ts'], classes }),
    'core/a.ts': 'a',
    'app/b.ts': 'b',
    'starter/github/CODEOWNERS': 'owners',
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    writeFileSync(path.join(repo, rel), text);
  }
  return repo;
}

const GOOD = { kit: ['core/**', '.kit/classes.json'], seed: ['app/**', '.github/CODEOWNERS'] };

describe('the class of a path', () => {
  test('plan() gives every path its class, an overlay by its place in the app', () => {
    expect(Object.fromEntries(plan(fakeRepo(GOOD)).classes)).toEqual({
      'core/a.ts': 'kit',
      'app/b.ts': 'seed',
      '.github/CODEOWNERS': 'seed',
      '.kit/classes.json': 'kit',
    });
  });

  test('a path without a class stops the assembly, with the path in the message and nothing written', () => {
    const target = path.join(tmp(), 'out');
    const repo = fakeRepo({ ...GOOD, seed: ['app/**'] });

    expect(() => assemble(target, { repo, trial: true })).toThrow(/no class: \.github\/CODEOWNERS/);
    expect(() => readFileSync(path.join(target, 'core/a.ts'))).toThrow(/ENOENT/);
  });

  test('a path with two classes stops the assembly, with the path and both classes in the message', () => {
    const repo = fakeRepo({ ...GOOD, generated: ['app/b.ts'] });

    expect(() => assemble(path.join(tmp(), 'out'), { repo, trial: true })).toThrow(
      /more than one class: app\/b\.ts \(seed, generated\)/,
    );
  });

  test('a pattern leaves out what its except names, so that path needs its own class', () => {
    const seed = [{ path: '**', except: ['core/**'] }];

    expect(plan(fakeRepo({ kit: ['core/**'], seed })).classes.get('core/a.ts')).toBe('kit');
    expect(() => plan(fakeRepo({ seed }))).toThrow(/no class: core\/a\.ts/);
  });

  test('two patterns of the same class may match one path', () => {
    const repo = fakeRepo({ ...GOOD, kit: ['core/**', 'core/a.ts', '.kit/classes.json'] });

    expect(plan(repo).classes.get('core/a.ts')).toBe('kit');
  });

  test.each([
    ['no classes', undefined],
    ['a list', ['core/**']],
    ['null', null],
    ['an unknown class', { ...GOOD, kits: [] }],
    ['a pattern that is no text', { ...GOOD, kit: [1] }],
    ['a class that is no list', { ...GOOD, kit: 'core/**' }],
    ['a pattern with an empty except', { ...GOOD, kit: [{ path: 'core/**', except: [] }, '.kit/classes.json'] }],
    ['a merged file without lists', { ...GOOD, merged: ['package.json'] }],
    ['a merged file with an empty list', { ...GOOD, merged: [{ path: 'package.json', appMayAdd: [] }] }],
    ['a merged file without a path', { ...GOOD, merged: [{ appMayAdd: ['scripts'] }] }],
  ])('refuses %s', (_name, classes) => {
    expect(() => plan(fakeRepo(classes))).toThrow(/"classes/);
  });
});

function realRules(): ReturnType<typeof classRules> {
  return classRules(JSON.parse(readFileSync(path.join(REPO, '.kit/starter.json'), 'utf8')));
}

describe('the classes of the real starter', () => {
  const classes = inTemplate(REPO) ? plan(REPO).classes : new Map<string, string>();
  const of = (name: string): string[] => [...classes].flatMap(([rel, cls]) => (cls === name ? [rel] : [])).sort();

  test('merged and generated are the fixed files of the design', () => {
    if (!inTemplate(REPO)) return;

    expect(of('merged')).toEqual(['.github/ruleset.json', 'osv-scanner.toml', 'package.json', 'pnpm-workspace.yaml']);
    expect(of('generated')).toEqual([
      'db/schema.snapshot.sql',
      'pnpm-lock.yaml',
      'src/api/db/schema.ts',
      'src/core/api/db/schema.ts',
      'src/web/routeTree.gen.ts',
    ]);
  });

  test('every merged file names the lists an app may add to', () => {
    if (!inTemplate(REPO)) return;

    expect(Object.fromEntries(realRules().appMayAdd)).toEqual({
      '.github/ruleset.json': ['required_status_checks'],
      'osv-scanner.toml': ['IgnoredVulns'],
      'package.json': ['scripts', 'dependencies', 'devDependencies'],
      'pnpm-workspace.yaml': ['allowBuilds', 'trustPolicyExclude', 'minimumReleaseAgeExclude'],
    });
  });

  test.each([
    ['src/core/api/server.ts', 'kit'],
    ['.claude/hooks/guard.mjs', 'kit'],
    ['.github/workflows/ci.yml', 'kit'],
    ['.github/workflows/kit.yml', 'kit'],
    ['.github/workflows/codeql.yml', 'seed'],
    ['src/api/app.ts', 'seed'],
    ['src/shared/roles.ts', 'seed'],
    ['src/web/features/design-system/design-system-page.tsx', 'kit'],
    ['src/web/features/files/files-page.tsx', 'seed'],
    ['test/api/files.int.test.ts', 'seed'],
    ['db/tests/files.sql', 'kit'],
    // kit-app-parts/AC-62
    ['db/tests/app/security.psql', 'seed'],
    ['db/tests/kit/tables.psql', 'kit'],
    ['test/rails/pgtap-repo.test.ts', 'kit'],
    ['eslint.config.js', 'kit'],
    // This one needs the home page, which an app may replace.
    ['e2e/shell.spec.ts', 'seed'],
    ['e2e/rate-limit.spec.ts', 'kit'],
    ['e2e/bottom-menu.spec.ts', 'kit'],
    ['.github/CODEOWNERS', 'seed'],
    ['.kit/release-notes.md', 'kit'],
    ['.kit/classes.json', 'kit'],
    ['docs/operations/auth-key-rotation.md', 'kit'],
    // The app fills in its first table.
    ['docs/operations/incidents.md', 'seed'],
  ])('%s is %s', (rel, cls) => {
    if (!inTemplate(REPO)) return;

    expect(classes.get(rel)).toBe(cls);
  });

  test.each(['src/web/features/invoices/queries.ts', 'src/web/routes/_app/invoices.tsx'])(
    'a new screen from pnpm new:resource is seed without a new pattern: %s',
    (rel) => {
      if (!inTemplate(REPO)) return;

      const matches = (glob: string): boolean => globToRegExp(glob).test(rel);
      const found = realRules().patterns.filter(({ glob, except }) => matches(glob) && !except.some(matches));

      expect(found.map(({ cls }) => cls)).toEqual(['seed']);
    },
  );

  test('every pattern matches at least one file, so a dead pattern does not stay behind', () => {
    if (!inTemplate(REPO)) return;

    const paths = [...classes.keys()];
    const dead = realRules().patterns.filter(({ glob }) => !paths.some((rel) => globToRegExp(glob).test(rel)));

    expect(dead).toEqual([]);
  });
});

// The app files that kit files import today. This list may only shrink: ticket 51 splits these files in a kit part and an
// app part. A new entry means that a kit update can break on a file it does not own; an entry that is no longer imported
// has to go.
const APP_FILES_THE_KIT_IMPORTS = [
  'src/api/app.ts',
  'src/api/dev/seed-accounts.ts',
  'src/api/integrations/index.ts',
  'src/api/kit.ts',
  'src/api/services.ts',
  'src/shared/account.ts',
  'src/shared/app.ts',
  'src/shared/contracts/kit.ts',
  'src/shared/errors.ts',
  'src/shared/limits.ts',
  'src/shared/permissions.ts',
  'src/shared/roles.ts',
  'src/web/bundle-budget.ts',
  'src/web/copy/ui.ts',
  'src/web/features/layout/shell-example.ts',
  'src/web/lib/account.ts',
  'src/web/lib/router.ts',
  'src/web/lib/session.ts',
  'src/web/styles/themes.ts',
];

const ALIASES = [
  ['#core/', 'src/core/'],
  ['#api/', 'src/api/'],
  ['#web/', 'src/web/'],
  ['#shared/', 'src/shared/'],
] as const;

/** The path in the app that an import of `file` points to; null for a package. */
function importTarget(file: string, spec: string): string | null {
  const bare = spec.replace(/\?.*$/, '');
  const alias = ALIASES.find(([from]) => bare.startsWith(from));
  if (alias !== undefined) return alias[1] + bare.slice(alias[0].length);
  return bare.startsWith('.') ? path.posix.join(path.posix.dirname(file), bare) : null;
}

function importsOf(file: string, text: string): string[] {
  return ts
    .preProcessFile(text, true, true)
    .importedFiles.flatMap(({ fileName }) => importTarget(file, fileName) ?? []);
}

describe('kit files import app files only from a fixed list', () => {
  test('the reader sees static, type, dynamic and require imports, by alias and relative path', () => {
    const text = [
      "import { a } from '#shared/a.ts';",
      "import type { B } from '#web/b.ts';",
      "export * from './c.ts';",
      "const d = await import('../d.ts');",
      "const e = require('#api/e.ts');",
      "import x from 'pkg';",
      "// import f from './f.ts'",
    ].join('\n');

    expect(importsOf('src/core/x.ts', text).sort()).toEqual([
      'src/api/e.ts',
      'src/core/c.ts',
      'src/d.ts',
      'src/shared/a.ts',
      'src/web/b.ts',
    ]);
  });

  test('the aliases are those of the starter', () => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(REPO, 'starter/package.json'), 'utf8'));

    const imports = Object.fromEntries(ALIASES.map(([from, to]) => [`${from}*`, `./${to}*`]));
    expect(manifest).toHaveProperty('imports', imports);
  });

  test('the list is exactly what the kit files of the starter import', () => {
    if (!inTemplate(REPO)) return;

    const { copy, overlay, classes } = plan(REPO);
    // An overlay replaces the manifest file at the same place.
    const sources = new Map([
      ...copy.map((rel) => [rel, rel] as const),
      ...overlay.map(({ from, to }) => [to, from] as const),
    ]);
    const found = [...sources]
      .filter(([rel]) => classes.get(rel) === 'kit' && /\.(ts|tsx|mts|js|mjs|cjs)$/.test(rel))
      .flatMap(([rel, from]) => importsOf(rel, readFileSync(path.join(REPO, from), 'utf8')))
      .filter((target) => classes.get(target) === 'seed');

    expect([...new Set(found)].sort()).toEqual([...APP_FILES_THE_KIT_IMPORTS, ...APP_PARTS_THE_KIT_IMPORTS].sort());
  });
});

// kit-app-parts/AC-48 and AC-44: the second list, the app parts that kit files read.
const APP_PARTS_THE_KIT_IMPORTS = [
  // The app's own table of screens: e2e/screens.spec.ts checks each entry (spec screen-check).
  'e2e/screens.ts',
  // The app's own examples: the catalogue shows them in its last tab.
  'src/web/features/app-examples/examples.tsx',
  // The app's own error texts: the kit specs in e2e/ expect the text in force, not one they write themselves.
  'src/web/copy/errors.ts',
  // The app's own permissions and MFA roles in the security suite.
  'test/security/app/oracle.ts',
  // The app's own routes, resources and samples in the security suite.
  'test/security/app/resources.ts',
];

describe('kit files import the app parts', () => {
  test('kit-app-parts/AC-48: the kit imports exactly the first list and the app parts', () => {
    if (!inTemplate(REPO)) return;

    const { copy, overlay, classes } = plan(REPO);
    const sources = new Map([
      ...copy.map((rel) => [rel, rel] as const),
      ...overlay.map(({ from, to }) => [to, from] as const),
    ]);
    const found = new Set(
      [...sources]
        .filter(([rel]) => classes.get(rel) === 'kit' && /\.(ts|tsx|mts|js|mjs|cjs)$/.test(rel))
        .flatMap(([rel, from]) => importsOf(rel, readFileSync(path.join(REPO, from), 'utf8')))
        .filter((target) => classes.get(target) === 'seed'),
    );
    const isAppPart = (file: string) => APP_PARTS_THE_KIT_IMPORTS.includes(file);

    expect([...found].filter((file) => !isAppPart(file)).sort()).toEqual(APP_FILES_THE_KIT_IMPORTS);
    expect([...found].filter(isAppPart).sort()).toEqual([...APP_PARTS_THE_KIT_IMPORTS].sort());
  });
});

describe('the classes of the security suite', () => {
  test.each([
    ['test/security/app/oracle.ts', 'seed'],
    ['test/security/app/resources.ts', 'seed'],
    ['test/security/join.ts', 'kit'],
    ['test/security/app-parts.test.ts', 'kit'],
  ])('kit-app-parts/AC-78: %s is %s in the assembled starter', (rel, cls) => {
    if (!inTemplate(REPO)) return;

    expect(plan(REPO).classes.get(rel)).toBe(cls);
  });

  test('kit-app-parts/AC-78: the test of the template rows is not in the assembled starter', () => {
    if (!inTemplate(REPO)) return;

    expect(existsSync(path.join(REPO, 'test/security/app-parts-template.test.ts'))).toBe(true);
    expect(plan(REPO).classes.has('test/security/app-parts-template.test.ts')).toBe(false);
  });
});

describe('the web part (spec kit-and-app-parts, PR 4a)', () => {
  // AC-94 adds the error texts of the app to the second list, the spec screen-check its table of screens.
  test('kit-app-parts/AC-44 and kit-app-parts/AC-94: the first list without the app barrel, and the five app parts', () => {
    if (!inTemplate(REPO)) return;

    const second = [
      'e2e/screens.ts',
      'src/web/copy/errors.ts',
      'src/web/features/app-examples/examples.tsx',
      'test/security/app/oracle.ts',
      'test/security/app/resources.ts',
    ];
    const { copy, overlay, classes } = plan(REPO);
    const sources = new Map([
      ...copy.map((rel) => [rel, rel] as const),
      ...overlay.map(({ from, to }) => [to, from] as const),
    ]);
    const found = new Set(
      [...sources]
        .filter(([rel]) => classes.get(rel) === 'kit' && /\.(ts|tsx|mts|js|mjs|cjs)$/.test(rel))
        .flatMap(([rel, from]) => importsOf(rel, readFileSync(path.join(REPO, from), 'utf8')))
        .filter((target) => classes.get(target) === 'seed'),
    );

    expect([...found].filter((file) => !second.includes(file)).sort()).toEqual(
      APP_FILES_THE_KIT_IMPORTS.filter((file) => file !== 'src/web/ui/index.ts'),
    );
    expect([...found].filter((file) => second.includes(file)).sort()).toEqual([...second].sort());
  });

  test.each([
    ['src/web/ui/kit.ts', 'kit'],
    ['src/web/features/design-system/app-example.ts', 'kit'],
    ['src/web/features/design-system/app-examples.test.tsx', 'kit'],
    ['src/web/ui/index.ts', 'seed'],
    ['src/web/features/app-examples/examples.tsx', 'seed'],
  ])('kit-app-parts/AC-88: %s is %s in the assembled starter', (rel, cls) => {
    if (!inTemplate(REPO)) return;

    expect(plan(REPO).classes.get(rel)).toBe(cls);
  });
});

describe('the kit tests (spec kit-and-app-parts, PR 4b)', () => {
  test('kit-app-parts/AC-93: e2e/kit-shell.spec.ts is kit in the assembled starter', () => {
    if (!inTemplate(REPO)) return;

    expect(plan(REPO).classes.get('e2e/kit-shell.spec.ts')).toBe('kit');
  });

  test('kit-app-parts/AC-93: the spec of the template theme with its three fixtures and the role gate test are not in it', () => {
    if (!inTemplate(REPO)) return;
    const staying = [
      'e2e/app-theme-template.spec.ts',
      'e2e/bottom-menu-template.spec.ts',
      'e2e/fixtures/app-theme-baseline.json',
      'e2e/fixtures/app-theme/semantic.css',
      'e2e/fixtures/app-theme/button-radius.css',
      'test/setup/metrics-watch-template.test.ts',
    ];
    // They exist in the template, so their absence from the starter is not a file that is simply missing.
    expect(staying.filter((rel) => !existsSync(path.join(REPO, rel)))).toEqual([]);

    const { classes } = plan(REPO);

    expect(staying.filter((rel) => classes.has(rel))).toEqual([]);
  });
});
