import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { applyIt, plan } from '../../scripts/kit/new-resource.mjs';

// pnpm new:resource and the existing tests that name the menu: the change it prints for the menu test and the tests it
// names to change by hand. Both tests are small fixtures here, because an app rewrites its own.

// The other files that the generator reads, taken from the repo.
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
  'docs/operations/privacyregister.md',
];
const SCRIPT = path.resolve('scripts/kit/new-resource.mjs');
const MENU_TEST = 'src/web/routes.test.tsx';
const START_SCREENS = 'e2e/start-screens.spec.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function put(root: string, filePath: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
  writeFileSync(path.join(root, filePath), content);
}

function copy(menuTest: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-menu-'));
  roots.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  put(
    root,
    'docs/specs/kit-probe-invoices.md',
    '---\nstatus: approved\nnamespace: kit-probe-invoices\n---\n\n# kit-probe-invoices\n',
  );
  put(root, MENU_TEST, menuTest);
  return root;
}

const menuTestOf = (role: string, list: string): string =>
  `show('/', ${role});\nexpect(menu()).toStrictEqual(${list});\n`;

const TEXTS =
  menuTestOf('user', '[copy.nav.home, copy.nav.files]') +
  menuTestOf('admin', '[copy.nav.home, copy.nav.dashboard, copy.nav.files]');
const LITERAL = menuTestOf('user', "['Home', 'Files']") + menuTestOf('admin', "['Home', 'Dashboard', 'Files']");

/** The menu test after the printed change. */
async function changed(root: string): Promise<string> {
  const p = await plan(root, 'kit-probe-invoices', { roles: ['user', 'admin'] });
  const change = p.gates.find(({ filePath }) => filePath === MENU_TEST);
  if (change === undefined) throw new Error('no change of the menu test');
  return applyIt(readFileSync(path.join(root, MENU_TEST), 'utf8'), change);
}

/** What the command prints, without writing. */
function printed(root: string): string {
  return execFileSync(process.execPath, [SCRIPT, 'kit-probe-invoices', '--rollen', 'user,admin', '--dry-run'], {
    cwd: root,
    encoding: 'utf8',
  });
}

/** The lines it prints about a change by hand in this file. */
function byHand(root: string, filePath: string): string[] {
  return printed(root)
    .split('\n')
    .filter((line) => line.startsWith(`${filePath}:`) && line.includes('by hand'));
}

describe('the menu change and the tests to change by hand', () => {
  test('the printed menu change names the new item by its text (kit-probe-invoices: `copy.kitProbeInvoices.title`) when the list reads `copy.nav`', async () => {
    expect(await changed(copy(TEXTS))).toBe(
      menuTestOf('user', '[copy.nav.home, copy.nav.files, copy.kitProbeInvoices.title]') +
        menuTestOf('admin', '[copy.nav.home, copy.nav.dashboard, copy.nav.files, copy.kitProbeInvoices.title]'),
    );
  });

  test('a menu list that writes its names literally gets the resource name, as today', async () => {
    expect(await changed(copy(LITERAL))).toBe(
      menuTestOf('user', "['Home', 'Files', 'kit-probe-invoices']") +
        menuTestOf('admin', "['Home', 'Dashboard', 'Files', 'kit-probe-invoices']"),
    );
  });

  test('for a menu list that writes its names literally, the output says that the new name has to follow the title by hand', () => {
    expect(byHand(copy(LITERAL), MENU_TEST)).toStrictEqual([
      expect.stringMatching(/'kit-probe-invoices'.*title.*copy\.kitProbeInvoices\.title.*by hand/),
    ]);
    expect(byHand(copy(TEXTS), MENU_TEST)).toStrictEqual([]);
  });

  test('a menu list over several lines with a trailing comma gets the new item as its last entry, without an empty place', async () => {
    // The comment behind the trailing comma must not swallow the new entry.
    const list = '[\n  copy.nav.home,\n  copy.nav.dashboard,\n  copy.nav.files, // the last one of the app\n]';
    const root = copy(menuTestOf('user', list));

    expect(await changed(root)).toBe(
      menuTestOf(
        'user',
        '[\n  copy.nav.home,\n  copy.nav.dashboard,\n  copy.nav.files, // the last one of the app\n  copy.kitProbeInvoices.title,\n]',
      ),
    );
  });

  test('the output names `e2e/start-screens.spec.ts` as a test to change by hand, with the text of the new item and the chosen roles, when that file is there', () => {
    const root = copy(TEXTS);
    put(root, START_SCREENS, '// the start screens of this app\n');

    expect(byHand(root, START_SCREENS)).toStrictEqual([
      expect.stringMatching(/copy\.kitProbeInvoices\.title.*user, admin/),
    ]);
  });

  test('the output does not name `e2e/start-screens.spec.ts` when that file is not there', () => {
    expect(printed(copy(TEXTS))).not.toContain(START_SCREENS);
  });

  test('the output names `src/web/routes.test.tsx` as a test to change by hand when it has no menu list the generator recognises for a chosen role', async () => {
    const userOnly = menuTestOf('user', '[copy.nav.home, copy.nav.files]');
    expect(byHand(copy(userOnly), MENU_TEST)).toStrictEqual([
      expect.stringMatching(/for admin.*copy\.kitProbeInvoices\.title/),
    ]);
    // A list that does not start with Home is not recognised: the file gets no change, only the line.
    const unknown = copy(menuTestOf('user', '[copy.nav.files]'));
    expect(byHand(unknown, MENU_TEST)).toStrictEqual([
      expect.stringMatching(/for user, admin.*copy\.kitProbeInvoices\.title/),
    ]);
    const { gates } = await plan(unknown, 'kit-probe-invoices', { roles: ['user', 'admin'] });
    expect(gates.map(({ filePath }) => filePath)).not.toContain(MENU_TEST);
  });
});
