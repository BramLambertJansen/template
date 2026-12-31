import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { routeTree } from '../../scripts/kit/new-resource.mjs';
import { screenTableErrors } from '../../scripts/kit/screen-table.mjs';

// Spec screen-check: the table of screens in e2e/screens.ts against the addresses of the app (check:catalog). The route
// trees are made by the real generator of the router, from route files written here. Factory only.
const REPO = path.join(import.meta.dirname, '../..');
const TREE = 'src/web/routeTree.gen.ts';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

interface App {
  readonly root: string;
  readonly tree: string;
  readonly routeFile: (file: string) => string | null;
}

/** However the route file is asked for: from the root, as the route tree imports it, with or without extension. */
function routeFileOf(root: string): App['routeFile'] {
  return (asked) => {
    const id = asked
      .replaceAll('\\', '/')
      .replace(/^.*\broutes\//, '')
      .replace(/\.[jt]sx?$/, '');
    const found = ['tsx', 'ts']
      .map((ext) => path.join(root, 'src/web/routes', `${id}.${ext}`))
      .find((file) => existsSync(file));
    return found === undefined ? null : readFileSync(found, 'utf8');
  };
}

/** An app with these route files (name without extension → text), and the route tree the router makes of them. */
async function appOf(routes: Readonly<Record<string, string>>): Promise<App> {
  const root = mkdtempSync(path.join(tmpdir(), 'screen-table-'));
  dirs.push(root);
  const all = {
    __root: "import { createRootRoute } from '@tanstack/react-router';\nexport const Route = createRootRoute();\n",
    ...routes,
  };
  for (const [id, text] of Object.entries(all)) write(root, `src/web/routes/${id}.tsx`, text);
  await routeTree(root);
  return { root, tree: readFileSync(path.join(root, TREE), 'utf8'), routeFile: routeFileOf(root) };
}

/** A route file of `address` (as the generator names it) with these options. */
const route = (address: string, options: string, after = ''): string =>
  [
    "import { createFileRoute, redirect } from '@tanstack/react-router';",
    '',
    'function Page() {',
    '  return null;',
    '}',
    '',
    `export const Route = createFileRoute('${address}')(${options});`,
    after,
    'export { Page as unused, redirect };',
    '',
  ].join('\n');

const screen = (address: string) => route(address, '{ component: Page }');

const IMPORT = "import type { Screens } from './support/open-screen.ts';";
const OPEN = 'async ({ page }) => page.getByRole("heading")';

/** e2e/screens.ts with these keys; the first one stands on line 4. */
const tableOf = (keys: readonly string[], before: readonly string[] = []): string =>
  [
    IMPORT,
    ...before,
    '',
    'export const screens = {',
    ...keys.map((key) => `  '${key}': ${OPEN},`),
    '} satisfies Screens;',
    '',
  ].join('\n');

const errorsOf = (app: App, table: string | null, runner = true): string[] =>
  screenTableErrors({ routeTree: app.tree, routeFile: app.routeFile, table, runner });

const noEntry = (address: string): string =>
  `${address}: no entry in e2e/screens.ts; add one that opens this screen with data in it`;
const noAddress = (line: number, key: string): string =>
  `e2e/screens.ts:${String(line)}: ${key} is no address of this app; remove the entry, or use the address of the route`;
const writtenOut = (line: number): string =>
  `e2e/screens.ts:${String(line)}: write each address out as a key; no spread and no computed key`;
const onlyTypes = (line: number): string =>
  `e2e/screens.ts:${String(line)}: import only types from @playwright/test here; an entry cannot skip or expect a failure`;
const NO_TABLE = 'e2e/screens.ts needs one "export const screens = { … }" with an entry per screen';
const NO_RUNNER = "e2e/screens.spec.ts is missing; it is the kit's and runs the table";
const NO_ADDRESSES = 'src/web/routeTree.gen.ts: the addresses in FileRouteTypes cannot be read';

const KEYS = ['/', '/things', '/things/$id'];
let small: App;
beforeAll(async () => {
  small = await appOf({
    index: screen('/'),
    'things.index': screen('/things/'),
    'things.$id': screen('/things/$id'),
  });
});

describe('an address and its entry', () => {
  test('screen-check/AC-25: a table with every address gives no message', () => {
    expect(errorsOf(small, tableOf(KEYS))).toStrictEqual([]);
  });

  test('screen-check/AC-25: an address without an entry is named', () => {
    expect(errorsOf(small, tableOf(['/', '/things']))).toStrictEqual([noEntry('/things/$id')]);
  });

  test('screen-check/AC-25: an entry for no address is named with its key and line', () => {
    expect(errorsOf(small, tableOf([...KEYS, '/nope']))).toStrictEqual([noAddress(7, '/nope')]);
    expect(errorsOf(small, tableOf(['/things/7', ...KEYS]))).toStrictEqual([noAddress(4, '/things/7')]);
  });
});

describe('what counts as an entry', () => {
  const two = ['/', '/things'];
  const missing = noEntry('/things/$id');
  const elsewhere: Readonly<Record<string, string>> = {
    'a comment': `${tableOf(two)}// '/things/$id': open\n`,
    'a string': `${tableOf(two)}export const note = "'/things/$id': open";\n`,
    'another object': `${tableOf(two)}export const others = { '/things/$id': ${OPEN} };\n`,
    'an object inside an entry': tableOf(two).replace(
      `'/': ${OPEN},`,
      `'/': async ({ page }) => ({ '/things/$id': page }) && page.getByRole("heading"),`,
    ),
  };

  test.each(Object.entries(elsewhere))('screen-check/AC-26: an address only in %s counts as missing', (_, table) => {
    expect(table).toContain('/things/$id');
    expect(errorsOf(small, table)).toStrictEqual([missing]);
  });

  test('screen-check/AC-26: a spread gets its own message', () => {
    const table = tableOf(KEYS, ['const more = {};']).replace('} satisfies', '  ...more,\n} satisfies');

    expect(errorsOf(small, table)).toStrictEqual([writtenOut(8)]);
  });

  test('screen-check/AC-26: a computed key gets its own message', () => {
    const table = tableOf(KEYS, ["const key = '/more';"]).replace('} satisfies', `  [key]: ${OPEN},\n} satisfies`);

    expect(errorsOf(small, table)).toStrictEqual([writtenOut(8)]);
  });

  test.each([
    "import { test } from '@playwright/test';",
    "import { test as base } from '@playwright/test';",
    "import * as playwright from '@playwright/test';",
    "import playwright from '@playwright/test';",
    "import '@playwright/test';",
    "import { type Page, expect } from '@playwright/test';",
    "const { test } = await import('@playwright/test');",
    'const later = () => import("@playwright/test");',
    "const { test } = require('@playwright/test');",
    "import playwright = require('@playwright/test');",
    "export { test } from '@playwright/test';",
    "export * from '@playwright/test';",
  ])('screen-check/AC-26: %s gets its own message', (line) => {
    expect(errorsOf(small, tableOf(KEYS, [line]))).toStrictEqual([onlyTypes(2)]);
  });

  test.each([
    "import type { Page } from '@playwright/test';",
    "import { type Locator, type Page } from '@playwright/test';",
    "import type * as playwright from '@playwright/test';",
    "export type Opened = import('@playwright/test').Page;",
    "import { signInAs } from './support/own-account.ts';",
  ])('screen-check/AC-26: %s is fine', (line) => {
    expect(errorsOf(small, tableOf(KEYS, [line]))).toStrictEqual([]);
  });
});

describe('screen-check/AC-27: when nothing can be judged, only that is said', () => {
  // One address too few and one too many: neither may show.
  const wrong = () => tableOf(['/', '/nope']);

  test('screen-check/AC-27: no table', () => {
    expect(errorsOf(small, null)).toStrictEqual([NO_TABLE]);
  });

  test.each([
    ['not exported', (table: string) => table.replace('export const screens', 'const screens')],
    ['another name', (table: string) => table.replace('export const screens', 'export const others')],
  ])('screen-check/AC-27: screens %s', (_, change) => {
    expect(errorsOf(small, change(wrong()))).toStrictEqual([NO_TABLE]);
  });

  test('screen-check/AC-27: no e2e/screens.spec.ts', () => {
    expect(errorsOf(small, wrong(), false)).toStrictEqual([NO_RUNNER]);
  });

  test('screen-check/AC-27: a route tree without readable addresses', () => {
    expect(small.tree).toContain('FileRoutesByTo');
    const tree = small.tree.replaceAll('FileRoutesByTo', 'SomethingElse');

    expect(errorsOf({ ...small, tree }, wrong())).toStrictEqual([NO_ADDRESSES]);
  });

  test('screen-check/AC-27: one address that cannot be read is named, not left out', () => {
    const tree = small.tree.replace(/(interface FileRoutesByTo \{[^}]*'\/things': )typeof \w+/, '$1SomethingElse');
    expect(tree).not.toBe(small.tree);

    expect(errorsOf({ ...small, tree }, wrong())).toStrictEqual([
      "src/web/routeTree.gen.ts: the address '/things' in FileRoutesByTo cannot be read",
    ]);
  });
});

test('screen-check/AC-28: a layout without an address and without an index needs no entry at /', async () => {
  const app = await appOf({ _shell: screen('/_shell'), '_shell.inside': screen('/_shell/inside') });
  expect(app.tree, 'the router gives / to the layout').toMatch(/interface FileRoutesByTo \{[^}]*'\/':/);

  expect(errorsOf(app, tableOf([]))).toStrictEqual([noEntry('/inside')]);
});

describe('screen-check/AC-28: which addresses need an entry', () => {
  let app: App;
  // No component of its own: it redirects or groups.
  const NOTHING = ['/', '/redirect', '/empty', '/customers', '/group'];
  const NEEDED = [
    '/chained',
    '/computed',
    '/group/$id',
    '/guarded',
    '/inside',
    '/later',
    '/orders',
    '/orders/$id',
    '/shorthand',
    '/spread',
    '/updated',
    '/used',
    '/variable',
    '/with',
  ];
  const toElsewhere = "{ beforeLoad: () => { throw redirect({ to: '/with' }); } }";

  beforeAll(async () => {
    app = await appOf({
      with: screen('/with'),
      redirect: route('/redirect', toElsewhere),
      empty: route('/empty', '{}'),
      guarded: route('/guarded', `{ component: Page, beforeLoad: () => { throw redirect({ to: '/with' }); } }`),
      shorthand: route('/shorthand', '{ component() { return null; } }'),
      spread: route('/spread', '{ ...{}, beforeLoad: () => {} }'),
      computed: route('/computed', "{ ['comp' + 'onent']: Page }"),
      variable: route('/variable', 'options', 'var options = {};'),
      chained: route('/chained', '{}).update({ component: Page }'),
      updated: route('/updated', '{}', 'Route.update({ component: Page });'),
      used: route('/used', '{}', 'export const again = Route;'),
      later: route('/later', '{}'),
      'later.lazy': [
        "import { createLazyFileRoute } from '@tanstack/react-router';",
        "export const Route = createLazyFileRoute('/later')({ component: () => null });",
        '',
      ].join('\n'),
      // A layout with a screen whose index shows nothing: the router gives the address to the index.
      customers: screen('/customers'),
      'customers.index': route('/customers/', toElsewhere),
      // A layout with an address and no index.
      orders: screen('/orders'),
      'orders.$id': screen('/orders/$id'),
      group: route('/group', '{}'),
      'group.$id': screen('/group/$id'),
      // A layout without an address.
      _shell: screen('/_shell'),
      '_shell.inside': screen('/_shell/inside'),
      '_shell.index': route('/_shell/', toElsewhere),
    });
  });

  test('screen-check/AC-28: the route tree of this case holds every address and the lazy route', () => {
    const block = /export interface FileRoutesByTo \{([^}]*)\}/.exec(app.tree)?.[1] ?? '';
    const addresses = [...block.matchAll(/'([^']+)':/g)].map((match) => match[1] ?? '');

    expect(addresses.sort()).toStrictEqual([...NOTHING, ...NEEDED].sort());
    expect(app.tree).toContain('.lazy(');
  });

  test('screen-check/AC-28: only an address whose route file sets no component needs no entry', () => {
    expect(errorsOf(app, tableOf([])).sort()).toStrictEqual(NEEDED.map(noEntry).sort());
  });

  test('screen-check/AC-28: an address that needs no entry may still have one', () => {
    expect(errorsOf(app, tableOf([...NEEDED, ...NOTHING]))).toStrictEqual([]);
  });
});

// The route files of this repo and the address of each; the root and the layout `_app` have none of their own.
const SCREENS_OF_REPO: Readonly<Record<string, string | null>> = {
  '__root.tsx': null,
  '_app.tsx': null,
  '_app/account.tsx': '/account',
  '_app/admin/accounts.tsx': '/admin/accounts',
  '_app/admin/index.tsx': '/admin',
  '_app/bestanden.tsx': '/bestanden',
  '_app/design-system.tsx': '/design-system',
  '_app/design-system_.example.tsx': '/design-system/example',
  '_app/email-bevestigen.tsx': '/email-bevestigen',
  '_app/index.tsx': '/',
  'login.tsx': '/login',
  'uitnodiging.tsx': '/uitnodiging',
};

test('screen-check/AC-30: in this repository exactly ten addresses need an entry', () => {
  const routes = path.join(REPO, 'src/web/routes');
  const files = readdirSync(routes, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'));
  expect(files.sort()).toStrictEqual(Object.keys(SCREENS_OF_REPO).sort());
  const addresses = Object.values(SCREENS_OF_REPO).filter((address) => address !== null);
  expect(addresses).toHaveLength(10);
  const app: App = { root: REPO, tree: readFileSync(path.join(REPO, TREE), 'utf8'), routeFile: routeFileOf(REPO) };

  expect(errorsOf(app, tableOf([])).sort()).toStrictEqual(addresses.map(noEntry).sort());
});

describe('screen-check/AC-31: check:catalog on a small app', () => {
  /** A small app without components of its own, with one screen at `/` and an address that only redirects. */
  async function smallApp(keys: readonly string[]): Promise<App> {
    const redirects = "{ beforeLoad: () => { throw redirect({ to: '/' }); } }";
    const app = await appOf({ index: screen('/'), old: route('/old', redirects) });
    write(app.root, 'src/web/ui/index.ts', 'export {};\n');
    write(
      app.root,
      'src/web/features/design-system/design-system-page.tsx',
      'export function DesignSystemPage() { return <div />; }\n',
    );
    write(app.root, 'e2e/screens.ts', tableOf(keys));
    write(app.root, 'e2e/screens.spec.ts', "import { screens } from './screens.ts';\nexport { screens };\n");
    return app;
  }

  const check = (app: App) => {
    const run = spawnSync(process.execPath, [path.join(REPO, 'scripts/kit/catalog.mjs')], {
      cwd: app.root,
      encoding: 'utf8',
    });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  };

  test('screen-check/AC-31: a screen without an entry ends with exit 1 and the message', async () => {
    const run = check(await smallApp([]));

    expect(run.output).toBe(`✗ check:catalog\n  - ${noEntry('/')}\n`);
    expect(run.status).toBe(1);
  }, 60_000);

  test('screen-check/AC-31: with the entry it ends with exit 0', async () => {
    const run = check(await smallApp(['/']));

    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('✓ check:catalog');
  }, 60_000);

  test('screen-check/AC-31: without a route tree the table gives no message', async () => {
    const app = await smallApp([]);
    rmSync(path.join(app.root, TREE));

    const run = check(app);

    expect(run.status, run.output).toBe(0);
  }, 60_000);
});
