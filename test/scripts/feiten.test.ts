import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { adrOverview, componentsText, phaseOverview, toText } from '../../scripts/kit/feiten-tekst.mjs';
import { describe, expect, test } from 'vitest';

// scripts/kit/feiten.mjs and feiten-tekst.mjs: readable components, ADR filter with --alle, next number and the fase
// section.
const REPO = path.join(import.meta.dirname, '../..');

function facts(...args: string[]) {
  return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

const ADRS = [
  { number: '0001', title: 'Old', status: 'vervangen door 0039' },
  { number: '0039', title: 'Stack', status: 'geaccepteerd' },
  { number: '0039', title: 'Lintcache', status: 'vervallen' },
  { number: '0040', title: 'Parked', status: 'voorgesteld' },
  { number: '0041', title: 'Broken', status: 'onbekend' },
];

describe('componenten', () => {
  test('variants as prop=a|b, publiek/intern as label, import name only when it differs', () => {
    expect(
      componentsText([
        {
          name: 'Button',
          source: 'src/core/web/ui/button.tsx',
          isPublic: true,
          variants: { variant: ['ghost', 'primary'], size: ['icon', 'md'] },
          importNames: ['Button'],
        },
        { name: 'Item', source: 'src/core/web/ui/item.tsx', isPublic: false, variants: {}, importNames: [] },
        { name: 'Tab', source: 'src/core/web/ui/tabs.tsx', isPublic: true, variants: {}, importNames: ['Tabs', 'Tab'] },
      ]),
    ).toStrictEqual([
      'Button · publiek · src/core/web/ui/button.tsx · variant=ghost|primary · size=icon|md',
      'Item · intern · src/core/web/ui/item.tsx',
      'Tab · publiek · src/core/web/ui/tabs.tsx · import Tabs, Tab',
    ]);
  });

  test('in the real repo: no [object Object], no bare true/false, the catalog once in the section heading', () => {
    const r = facts('componenten');
    const lines = r.stdout.trim().split('\n');

    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('[object Object]');
    expect(lines[0]).toMatch(/^## componenten \(catalogus \/design-system; /);
    expect(lines.slice(1).every((line) => line.startsWith('- ') && !line.includes('/design-system'))).toBe(true);
    expect(lines.slice(1).some((line) => / · (true|false)( · |$)/.test(line))).toBe(false);
    expect(r.stdout).toMatch(/^- Button · publiek · \S+ · variant=[a-z|]+/m);
    // This test and the next read the whole repo: 4 to 5 s alone; the next one went above the default 15 s in a full
    // gate:fast run on a slow machine.
  }, 60_000);

  test('all sections together: no [object Object] anywhere', () => {
    const r = facts();

    expect([r.status, r.stdout.includes('[object Object]')]).toStrictEqual([0, false]);
  }, 60_000);
});

describe('adr', () => {
  test('by default only geaccepteerd, voorgesteld (and onbekend) plus one count line', () => {
    const overview = adrOverview(ADRS, false);

    expect(overview.list.map((adr) => adr.title)).toStrictEqual(['Stack', 'Parked', 'Broken']);
    // CHANGED (meting-stuurt/AC-5): the count line also counts the older accepted ADRs outside the ten newest.
    expect(overview).toHaveProperty(
      'overig',
      '0 older geaccepteerd, 2 superseded/withdrawn (feiten adr --alle, also for a valid ADR outside the ten)',
    );
  });

  test('--alle: the full list, without a count line', () => {
    const overview = adrOverview(ADRS, true);

    expect(overview.list).toStrictEqual(ADRS);
    expect(overview).not.toHaveProperty('overig');
  });

  // CHANGED (templateregime AC-11, ADR 0089 point 6): the two tests on the next number (series 0099/0100) and on
  // `--alle` in the real repo are in the new form in test/scripts/feiten-per-map.test.ts.
});

const DOD = '# Definition of Done\n\n## Always\n\n- [ ] x\n\n## Phase 0 — Evidence\n\n## Phase 3 — Release\n';
const LINE =
  'choose the phase from the work itself; several phases: go through them all; doubt: the owner (docs/dod.md:3)';
const UNKNOWN = 'unknown → read docs/dod.md';

// CHANGED (roadmap-removed, ADR 0134): the section `fase` no longer lists open roadmap items; `faseOverzicht` takes only
// the text of the DoD. Was: the items under Nu and Volgende, and "unknown → read docs/roadmap.md" without a roadmap.
describe('fase', () => {
  test('roadmap-removed/AC-1 exactly the rule line and the headings of the DoD', () => {
    expect(phaseOverview(DOD)).toStrictEqual({ line: LINE, dod: 'Always · Phase 0 — Evidence · Phase 3 — Release' });
  });

  test.each([
    { name: 'no DoD', dod: null },
    { name: 'a DoD without a "## " heading', dod: '# Definition of Done\n\n### Deeper\n\n- [ ] x\n' },
  ])('roadmap-removed/AC-2 $naam: dod is "unknown → read docs/dod.md"', ({ dod }) => {
    expect(phaseOverview(dod)).toStrictEqual({ line: LINE, dod: UNKNOWN });
  });

  test('roadmap-removed/AC-5 in the real repo: exit 0 and exactly the two lines, with the headings of docs/dod.md', () => {
    const headings = readFileSync(path.join(REPO, 'docs/dod.md'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('## '))
      .map((line) => line.slice(3));
    const r = facts('fase');

    expect(r.status).toBe(0);
    expect(headings.length).toBeGreaterThan(0);
    expect(r.stdout.trimEnd().split('\n')).toStrictEqual(['## fase', `regel: ${LINE}`, `dod: ${headings.join(' · ')}`]);
  });
});

describe('invocation', () => {
  test('several sections: only those sections, in the requested order', () => {
    const r = facts('specs', 'fase');

    expect(r.stdout.split('\n').filter((line) => line.startsWith('## '))).toStrictEqual(['## specs', '## fase']);
  });

  test('unknown section: status 2 and the choice list with fase', () => {
    const r = facts('roadmap');

    expect([r.status, r.stderr.includes('Unknown section: roadmap'), r.stderr.includes('fase')]).toStrictEqual([
      2,
      true,
      true,
    ]);
  });
});

describe('text rendering', () => {
  test('an empty list stays visible as (none), so a permission without roles does not vanish as roleless', () => {
    const text = toText([{ name: 'permissies', content: [{ permission: 'x:read', roles: [] }] }]);

    expect(text).toBe('## permissies\n- x:read · (none)');
  });
});
