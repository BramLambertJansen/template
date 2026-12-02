import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { NewResourceError, plan } from '../../scripts/kit/new-resource.mjs';

// Acceptatietests resource-generator/AC-2 t/m AC-4 (docs/template/specs/resource-generator.md): het anker voor het
// menu-item en het tekstblok is de lijst `navItems` en het object `copy`, niet de laatste lijst of het laatste object van
// het bestand. De fixtures komen uit de echte bestanden, aangevuld met tekst, zodat de rest geldig blijft; een app mag de
// voorbeeldinhoud vervangen, dus de tests toetsen alleen de structuur (.claude/rules/web.md).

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
const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: notities\n---\n\n# notities\n';
const tijdelijk: string[] = [];

afterAll(() => {
  for (const map of tijdelijk) rmSync(map, { recursive: true, force: true });
});

const echtNav = readFileSync(NAV, 'utf8');
const echtUi = readFileSync(UI, 'utf8');

const portalBlok = [
  'export const portalItems: readonly NavItem<Permission>[] = [',
  "  { label: copy.nav.home, href: '/portaal', permission: 'app.use', icon: Home },",
  '];',
].join('\n');
const anderObject = ['export const overig = {', "  kop: 'Overig',", "  sub: { tekst: 'Tekst' },", '} as const;'].join(
  '\n',
);

function werkmap(nav: string, ui: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-anker-'));
  tijdelijk.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/notities.md'), goedgekeurd);
  writeFileSync(path.join(root, NAV), nav);
  writeFileSync(path.join(root, UI), ui);
  return root;
}

function opties() {
  return { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') };
}

async function uitvoer(root: string, pad: string): Promise<string> {
  const p = await plan(root, 'notities', opties());
  return p.bestanden.find((b) => b.pad === pad)?.inhoud ?? '';
}

// Alle bestanden onder de map met inhoud, om te bewijzen dat plan niets schrijft.
function momentopname(map: string): Record<string, string> {
  const resultaat: Record<string, string> = {};
  for (const naam of readdirSync(map, { recursive: true, encoding: 'utf8' })) {
    try {
      resultaat[naam] = readFileSync(path.join(map, naam), 'utf8');
    } catch {
      resultaat[naam] = '<map>';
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

describe('menu-anker (resource-generator/AC-2)', () => {
  test('resource-generator/AC-2: het menu-item staat in navItems en portalItems blijft letterlijk gelijk', async () => {
    const root = werkmap(`${echtNav}\n${portalBlok}\n`, echtUi);
    const nav = await uitvoer(root, NAV);

    const navItems = blok(nav, 'export const navItems', '\n];');
    expect(navItems).toContain("href: '/notities'");
    expect(nav).toContain(portalBlok);
    expect(blok(nav, 'export const portalItems', '\n];')).not.toContain('/notities');
    expect(nav.split("href: '/notities'")).toHaveLength(2);
  });
});

describe('tekstanker (resource-generator/AC-3)', () => {
  test('resource-generator/AC-3: het tekstblok staat in copy en het andere object blijft letterlijk gelijk', async () => {
    const root = werkmap(echtNav, `${echtUi}\n${anderObject}\n`);
    const ui = await uitvoer(root, UI);

    const copyBlok = blok(ui, 'export const copy = {', '\n} as const;');
    expect(copyBlok).toContain('notities: {');
    expect(ui).toContain(anderObject);
    expect(blok(ui, 'export const overig = {', '\n} as const;')).not.toContain('notities');
    expect(ui.split('notities: {')).toHaveLength(2);
  });
});

describe('ontbrekend anker (resource-generator/AC-4)', () => {
  test('resource-generator/AC-4: zonder export const navItems gooit plan NewResourceError met pad en declaratie', async () => {
    const root = werkmap(echtNav.replace('export const navItems', 'export const menu'), echtUi);
    const voor = momentopname(root);

    const fout: unknown = await plan(root, 'notities', opties()).catch((e: unknown) => e);

    expect(fout).toBeInstanceOf(NewResourceError);
    const melding = fout instanceof Error ? fout.message : '';
    expect(melding).toContain('src/web/lib/nav.ts');
    expect(melding).toContain('export const navItems');
    expect(momentopname(root)).toStrictEqual(voor);
  });

  test('resource-generator/AC-4: zonder export const copy = { gooit plan NewResourceError met pad en declaratie', async () => {
    const root = werkmap(echtNav, echtUi.replace('export const copy = {', 'export const teksten = {'));
    const voor = momentopname(root);

    const fout: unknown = await plan(root, 'notities', opties()).catch((e: unknown) => e);

    expect(fout).toBeInstanceOf(NewResourceError);
    const melding = fout instanceof Error ? fout.message : '';
    expect(melding).toContain('src/web/copy/ui.ts');
    expect(melding).toContain('export const copy');
    expect(momentopname(root)).toStrictEqual(voor);
  });
});
