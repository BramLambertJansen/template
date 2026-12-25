import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { NewResourceError, plan } from '../../scripts/kit/new-resource.mjs';

// Acceptance tests resource-generator/AC-2 to AC-4 (docs/template/specs/resource-generator.md): the anchor for the
// menu item and the text block is the list `navItems` and the object `copy`, not the last list or the last object of
// the file. The fixtures come from the real files, extended with text, so that the rest stays valid; an app may replace
// the sample content, so the tests check only the structure (.claude/rules/web.md).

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

const NAV = 'src/web/lib/nav.ts';
const UI = 'src/web/copy/ui.ts';
const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';
const tijdelijk: string[] = [];

afterAll(() => {
  for (const map of tijdelijk) rmSync(map, { recursive: true, force: true });
});

const echtNav = readFileSync(NAV, 'utf8');
const echtUi = readFileSync(UI, 'utf8');

const portalBlok = [
  'export const portalItems: readonly NavItem<Permission>[] = [',
  "  { label: copy.nav.home, href: '/portal', permission: 'app.use', icon: Home },",
  '];',
].join('\n');
const anderObject = ['export const other = {', "  heading: 'Other',", "  sub: { text: 'Text' },", '} as const;'].join(
  '\n',
);

function werkmap(nav: string, ui: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-anker-'));
  tijdelijk.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), goedgekeurd);
  writeFileSync(path.join(root, NAV), nav);
  writeFileSync(path.join(root, UI), ui);
  return root;
}

function opties() {
  return { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') };
}

async function uitvoer(root: string, pad: string): Promise<string> {
  const p = await plan(root, 'kit-probe-notities', opties());
  return p.bestanden.find((b) => b.pad === pad)?.inhoud ?? '';
}

// All files under the directory with content, to prove that plan writes nothing.
function momentopname(map: string): Record<string, string> {
  const resultaat: Record<string, string> = {};
  for (const naam of readdirSync(map, { recursive: true, encoding: 'utf8' })) {
    try {
      resultaat[naam] = readFileSync(path.join(map, naam), 'utf8');
    } catch {
      resultaat[naam] = '<dir>';
    }
  }
  return resultaat;
}

function blok(tekst: string, begin: string, eind: string): string {
  const van = tekst.indexOf(begin);
  if (van < 0) return '';
  const tot = tekst.indexOf(eind, van);
  return tot < 0 ? '' : tekst.slice(van, tot + eind.length);
}

describe('menu anchor (resource-generator/AC-2)', () => {
  test('resource-generator/AC-2: the menu item is in navItems and portalItems stays literally the same', async () => {
    const root = werkmap(`${echtNav}\n${portalBlok}\n`, echtUi);
    const nav = await uitvoer(root, NAV);

    const navItems = blok(nav, 'export const navItems', '\n];');
    expect(navItems).toContain("href: '/kit-probe-notities'");
    expect(nav).toContain(portalBlok);
    expect(blok(nav, 'export const portalItems', '\n];')).not.toContain('/kit-probe-notities');
    expect(nav.split("href: '/kit-probe-notities'")).toHaveLength(2);
  });
});

describe('text anchor (resource-generator/AC-3)', () => {
  test('resource-generator/AC-3: the text block is in copy and the other object stays literally the same', async () => {
    const root = werkmap(echtNav, `${echtUi}\n${anderObject}\n`);
    const ui = await uitvoer(root, UI);

    const copyBlok = blok(ui, 'export const copy = {', '\n} as const;');
    expect(copyBlok).toContain('kitProbeNotities: {');
    expect(ui).toContain(anderObject);
    expect(blok(ui, 'export const other = {', '\n} as const;')).not.toContain('kitProbeNotities');
    expect(blok(ui, 'export const other = {', '\n} as const;')).not.toContain('kit-probe-notities');
    expect(ui.split('kitProbeNotities: {')).toHaveLength(2);
  });
});

describe('missing anchor (resource-generator/AC-4)', () => {
  test('resource-generator/AC-4: without export const navItems plan throws NewResourceError with path and declaration', async () => {
    const root = werkmap(echtNav.replace('export const navItems', 'export const menu'), echtUi);
    const voor = momentopname(root);

    const fout: unknown = await plan(root, 'kit-probe-notities', opties()).catch((e: unknown) => e);

    expect(fout).toBeInstanceOf(NewResourceError);
    const melding = fout instanceof Error ? fout.message : '';
    expect(melding).toContain('src/web/lib/nav.ts');
    expect(melding).toContain('export const navItems');
    expect(momentopname(root)).toStrictEqual(voor);
  });

  test('resource-generator/AC-4: without export const copy = { plan throws NewResourceError with path and declaration', async () => {
    const root = werkmap(echtNav, echtUi.replace('export const copy = {', 'export const texts = {'));
    const voor = momentopname(root);

    const fout: unknown = await plan(root, 'kit-probe-notities', opties()).catch((e: unknown) => e);

    expect(fout).toBeInstanceOf(NewResourceError);
    const melding = fout instanceof Error ? fout.message : '';
    expect(melding).toContain('src/web/copy/ui.ts');
    expect(melding).toContain('export const copy');
    expect(momentopname(root)).toStrictEqual(voor);
  });
});
