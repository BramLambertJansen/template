import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { NewResourceError, plan } from '../../scripts/kit/new-resource.mjs';

// Acceptance tests resource-generator/AC-2 to AC-4 (docs/template/specs/resource-generator.md): the anchor for the
// menu item and the text block is the list `navItems` and the object `copy`, not the last list or the last object of
// the file. The fixtures come from the real files, extended with text, so that the rest stays valid; an app may replace
// the sample content, so the tests check only the structure (.claude/rules/web.md).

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

const NAV = 'src/web/lib/nav.ts';
const UI = 'src/web/copy/ui.ts';
const approved = '---\nstatus: goedgekeurd\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';
const temporary: string[] = [];

afterAll(() => {
  for (const map of temporary) rmSync(map, { recursive: true, force: true });
});

const realNav = readFileSync(NAV, 'utf8');
const realUi = readFileSync(UI, 'utf8');

const portalBlock = [
  'export const portalItems: readonly NavItem<Permission>[] = [',
  "  { label: copy.nav.home, href: '/portal', permission: 'app.use', icon: Home },",
  '];',
].join('\n');
const otherObject = ['export const other = {', "  heading: 'Other',", "  sub: { text: 'Text' },", '} as const;'].join(
  '\n',
);

function worktree(nav: string, ui: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-anker-'));
  temporary.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), approved);
  writeFileSync(path.join(root, NAV), nav);
  writeFileSync(path.join(root, UI), ui);
  return root;
}

function options() {
  return { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') };
}

async function output(root: string, filePath: string): Promise<string> {
  const p = await plan(root, 'kit-probe-notities', options());
  return p.files.find((b) => b.filePath === filePath)?.content ?? '';
}

// All files under the directory with content, to prove that plan writes nothing.
function snapshot(map: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of readdirSync(map, { recursive: true, encoding: 'utf8' })) {
    try {
      result[name] = readFileSync(path.join(map, name), 'utf8');
    } catch {
      result[name] = '<dir>';
    }
  }
  return result;
}

function block(text: string, begin: string, end: string): string {
  const from = text.indexOf(begin);
  if (from < 0) return '';
  const until = text.indexOf(end, from);
  return until < 0 ? '' : text.slice(from, until + end.length);
}

describe('menu anchor (resource-generator/AC-2)', () => {
  test('resource-generator/AC-2: the menu item is in navItems and portalItems stays literally the same', async () => {
    const root = worktree(`${realNav}\n${portalBlock}\n`, realUi);
    const nav = await output(root, NAV);

    const navItems = block(nav, 'export const navItems', '\n];');
    expect(navItems).toContain("href: '/kit-probe-notities'");
    expect(nav).toContain(portalBlock);
    expect(block(nav, 'export const portalItems', '\n];')).not.toContain('/kit-probe-notities');
    expect(nav.split("href: '/kit-probe-notities'")).toHaveLength(2);
  });
});

describe('text anchor (resource-generator/AC-3)', () => {
  test('resource-generator/AC-3: the text block is in copy and the other object stays literally the same', async () => {
    const root = worktree(realNav, `${realUi}\n${otherObject}\n`);
    const ui = await output(root, UI);

    const copyBlock = block(ui, 'export const copy = {', '\n} as const;');
    expect(copyBlock).toContain('kitProbeNotities: {');
    expect(ui).toContain(otherObject);
    expect(block(ui, 'export const other = {', '\n} as const;')).not.toContain('kitProbeNotities');
    expect(block(ui, 'export const other = {', '\n} as const;')).not.toContain('kit-probe-notities');
    expect(ui.split('kitProbeNotities: {')).toHaveLength(2);
  });
});

describe('missing anchor (resource-generator/AC-4)', () => {
  test('resource-generator/AC-4: without export const navItems plan throws NewResourceError with path and declaration', async () => {
    const root = worktree(realNav.replace('export const navItems', 'export const menu'), realUi);
    const before = snapshot(root);

    const error: unknown = await plan(root, 'kit-probe-notities', options()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NewResourceError);
    const message = error instanceof Error ? error.message : '';
    expect(message).toContain('src/web/lib/nav.ts');
    expect(message).toContain('export const navItems');
    expect(snapshot(root)).toStrictEqual(before);
  });

  test('resource-generator/AC-4: without export const copy = { plan throws NewResourceError with path and declaration', async () => {
    const root = worktree(realNav, realUi.replace('export const copy = {', 'export const texts = {'));
    const before = snapshot(root);

    const error: unknown = await plan(root, 'kit-probe-notities', options()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NewResourceError);
    const message = error instanceof Error ? error.message : '';
    expect(message).toContain('src/web/copy/ui.ts');
    expect(message).toContain('export const copy');
    expect(snapshot(root)).toStrictEqual(before);
  });
});
