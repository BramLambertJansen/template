import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { adrOverzicht, componentenTekst, faseOverzicht, toText } from '../../scripts/kit/feiten-tekst.mjs';
import { describe, expect, test } from 'vitest';

// scripts/kit/feiten.mjs and feiten-tekst.mjs: readable components, ADR filter with --alle, next number and the fase
// section.
const REPO = path.join(import.meta.dirname, '../..');

function feiten(...args: string[]) {
  return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

const ADRS = [
  { nummer: '0001', titel: 'Old', status: 'vervangen door 0039' },
  { nummer: '0039', titel: 'Stack', status: 'geaccepteerd' },
  { nummer: '0039', titel: 'Lintcache', status: 'vervallen' },
  { nummer: '0040', titel: 'Parked', status: 'voorgesteld' },
  { nummer: '0041', titel: 'Broken', status: 'onbekend' },
];

describe('componenten', () => {
  test('variants as prop=a|b, publiek/intern as label, import name only when it differs', () => {
    expect(
      componentenTekst([
        {
          naam: 'Button',
          bron: 'src/core/web/ui/button.tsx',
          publiek: true,
          varianten: { variant: ['ghost', 'primary'], size: ['icon', 'md'] },
          importnamen: ['Button'],
        },
        { naam: 'Item', bron: 'src/core/web/ui/item.tsx', publiek: false, varianten: {}, importnamen: [] },
        { naam: 'Tab', bron: 'src/core/web/ui/tabs.tsx', publiek: true, varianten: {}, importnamen: ['Tabs', 'Tab'] },
      ]),
    ).toStrictEqual([
      'Button · publiek · src/core/web/ui/button.tsx · variant=ghost|primary · size=icon|md',
      'Item · intern · src/core/web/ui/item.tsx',
      'Tab · publiek · src/core/web/ui/tabs.tsx · import Tabs, Tab',
    ]);
  });

  test('in the real repo: no [object Object], no bare true/false, the catalog once in the section heading', () => {
    const r = feiten('componenten');
    const regels = r.stdout.trim().split('\n');

    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('[object Object]');
    expect(regels[0]).toMatch(/^## componenten \(catalogus \/design-system; /);
    expect(regels.slice(1).every((regel) => regel.startsWith('- ') && !regel.includes('/design-system'))).toBe(true);
    expect(regels.slice(1).some((regel) => / · (true|false)( · |$)/.test(regel))).toBe(false);
    expect(r.stdout).toMatch(/^- Button · publiek · \S+ · variant=[a-z|]+/m);
    // This test and the next read the whole repo: 4 to 5 s alone; the next one went above the default 15 s in a full
    // gate:fast run on a slow machine.
  }, 60_000);

  test('all sections together: no [object Object] anywhere', () => {
    const r = feiten();

    expect([r.status, r.stdout.includes('[object Object]')]).toStrictEqual([0, false]);
  }, 60_000);
});

describe('adr', () => {
  test('by default only geaccepteerd, voorgesteld (and onbekend) plus one count line', () => {
    const overzicht = adrOverzicht(ADRS, false);

    expect(overzicht.lijst.map((adr) => adr.titel)).toStrictEqual(['Stack', 'Parked', 'Broken']);
    // CHANGED (meting-stuurt/AC-5): the count line also counts the older accepted ADRs outside the ten newest.
    expect(overzicht).toHaveProperty(
      'overig',
      '0 older geaccepteerd, 2 superseded/withdrawn (feiten adr --alle, also for a valid ADR outside the ten)',
    );
  });

  test('--alle: the full list, without a count line', () => {
    const overzicht = adrOverzicht(ADRS, true);

    expect(overzicht.lijst).toStrictEqual(ADRS);
    expect(overzicht).not.toHaveProperty('overig');
  });

  // CHANGED (templateregime AC-11, ADR 0089 point 6): the two tests on the next number (series 0099/0100) and on
  // `--alle` in the real repo are in the new form in test/scripts/feiten-per-map.test.ts.
});

const DOD = '# Definition of Done\n\n## Always\n\n- [ ] x\n\n## Phase 0 — Evidence\n\n## Phase 3 — Release\n';
const REGEL =
  'choose the phase from the work itself; several phases: go through them all; doubt: the owner (docs/dod.md:3)';
const ONBEKEND = 'unknown → read docs/dod.md';

// CHANGED (roadmap-removed, ADR 0134): the section `fase` no longer lists open roadmap items; `faseOverzicht` takes only
// the text of the DoD. Was: the items under Nu and Volgende, and "unknown → read docs/roadmap.md" without a roadmap.
describe('fase', () => {
  test('roadmap-removed/AC-1 exactly the rule line and the headings of the DoD', () => {
    expect(faseOverzicht(DOD)).toStrictEqual({ regel: REGEL, dod: 'Always · Phase 0 — Evidence · Phase 3 — Release' });
  });

  test.each([
    { naam: 'no DoD', dod: null },
    { naam: 'a DoD without a "## " heading', dod: '# Definition of Done\n\n### Deeper\n\n- [ ] x\n' },
  ])('roadmap-removed/AC-2 $naam: dod is "unknown → read docs/dod.md"', ({ dod }) => {
    expect(faseOverzicht(dod)).toStrictEqual({ regel: REGEL, dod: ONBEKEND });
  });

  test('roadmap-removed/AC-5 in the real repo: exit 0 and exactly the two lines, with the headings of docs/dod.md', () => {
    const koppen = readFileSync(path.join(REPO, 'docs/dod.md'), 'utf8')
      .split('\n')
      .filter((regel) => regel.startsWith('## '))
      .map((regel) => regel.slice(3));
    const r = feiten('fase');

    expect(r.status).toBe(0);
    expect(koppen.length).toBeGreaterThan(0);
    expect(r.stdout.trimEnd().split('\n')).toStrictEqual(['## fase', `regel: ${REGEL}`, `dod: ${koppen.join(' · ')}`]);
  });
});

describe('invocation', () => {
  test('several sections: only those sections, in the requested order', () => {
    const r = feiten('specs', 'fase');

    expect(r.stdout.split('\n').filter((regel) => regel.startsWith('## '))).toStrictEqual(['## specs', '## fase']);
  });

  test('unknown section: status 2 and the choice list with fase', () => {
    const r = feiten('roadmap');

    expect([r.status, r.stderr.includes('Unknown section: roadmap'), r.stderr.includes('fase')]).toStrictEqual([
      2,
      true,
      true,
    ]);
  });
});

describe('text rendering', () => {
  test('an empty list stays visible as (none), so a permission without roles does not vanish as roleless', () => {
    const tekst = toText([{ naam: 'permissies', inhoud: [{ permissie: 'x:read', rollen: [] }] }]);

    expect(tekst).toBe('## permissies\n- x:read · (none)');
  });
});
