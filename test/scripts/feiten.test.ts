import { spawnSync } from 'node:child_process';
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

const ROADMAP = [
  '# Roadmap',
  '',
  '## Nu',
  '',
  '- [ ] **ST-09 (P1) — trial-app** (fase 1, stuk 6). Goal: prove.',
  '  **Work:** a follow-up line that names fase 2.',
  '- [x] **Done item** (fase 1). Built in #1.',
  '',
  '## Volgende',
  '',
  '- [ ] **ST-04 (P0) — audit: follow-up** (ADR 0051, spec audit-log). Open: `/admin/audit`.',
  '- [ ] **Version and build-SHA** (stuk 3f) in `GET /api/health`; see `docs/specs/accountbeheer.md`.',
  '- [ ] **ST-10 (P1) — staging** (fase 3, per app).',
  '',
  '## Geparkeerd',
  '',
  '- [ ] **Parked item** (fase 2).',
].join('\n');
const DOD = '# Definition of Done\n\n## Always\n\n- [ ] x\n\n## Phase 0 — Evidence\n\n## Phase 3 — Release\n';
const SPECS = [
  { spec: 'audit-log.md', status: 'goedgekeurd' },
  { spec: 'accountbeheer.md', status: 'gebouwd' },
  { spec: 'audit.md', status: 'voorstel' },
];

describe('fase', () => {
  test('open items under Nu and Volgende with phase, specs and line number; not the ticked ones and not Geparkeerd', () => {
    const overzicht = faseOverzicht({ roadmap: ROADMAP, dod: DOD, specs: SPECS });

    expect(overzicht).toHaveProperty('open', [
      'Nu · ST-09 (P1) — trial-app · fase 1 (stuk 6) · docs/roadmap.md:5',
      'Volgende · ST-04 (P0) — audit: follow-up · phase unknown → read docs/roadmap.md:11 · spec audit-log (goedgekeurd)',
      'Volgende · Version and build-SHA · fase 1 (stuk 3f) · spec accountbeheer (gebouwd) · docs/roadmap.md:12',
      'Volgende · ST-10 (P1) — staging · fase 3 · docs/roadmap.md:13',
    ]);
    expect(overzicht).toHaveProperty('dod', 'Always · Phase 0 — Evidence · Phase 3 — Release');
    expect(overzicht).toHaveProperty('regel', expect.stringContaining('docs/dod.md:3'));
    expect(overzicht).toHaveProperty('anders', expect.stringContaining('read docs/roadmap.md'));
  });

  test.each([
    { naam: 'no roadmap', roadmap: null },
    { naam: 'roadmap without ## Nu and ## Volgende', roadmap: '# Roadmap\n\n## Built\n\n- [x] a\n' },
  ])('$naam: fallback "unknown → read docs/roadmap.md"', ({ roadmap }) => {
    expect(faseOverzicht({ roadmap, dod: DOD, specs: SPECS })).toStrictEqual({
      fase: 'unknown → read docs/roadmap.md',
    });
  });

  test('in the real repo: compact, with the phase line from the DoD and the open items under Nu', () => {
    const r = feiten('fase');

    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^## fase\nregel: .*docs\/dod\.md:3/);
    expect(r.stdout).toMatch(/^- Nu · .+ · docs\/roadmap\.md:\d+/m);
    expect(Buffer.byteLength(r.stdout)).toBeLessThan(8_000);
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
