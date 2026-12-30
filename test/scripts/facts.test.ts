import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { adrOverview, componentsText, phaseOverview, toText } from '../../scripts/kit/facts-text.mjs';
import { describe, expect, test } from 'vitest';

// scripts/kit/facts.mjs and facts-text.mjs: readable components, ADR filter with --all, next number and the phase
// section.
const REPO = path.join(import.meta.dirname, '../..');

function facts(...args: string[]) {
  return spawnSync('node', ['scripts/kit/facts.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
}

const ADRS = [
  { number: '0001', title: 'Old', status: 'superseded by 0039' },
  { number: '0039', title: 'Stack', status: 'accepted' },
  { number: '0039', title: 'Lintcache', status: 'withdrawn' },
  { number: '0040', title: 'Parked', status: 'proposed' },
  { number: '0041', title: 'Broken', status: 'unknown' },
];

describe('components', () => {
  test('variants as prop=a|b, public/internal as label, import name only when it differs', () => {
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
      'Button · public · src/core/web/ui/button.tsx · variant=ghost|primary · size=icon|md',
      'Item · internal · src/core/web/ui/item.tsx',
      'Tab · public · src/core/web/ui/tabs.tsx · import Tabs, Tab',
    ]);
  });

  test('in the real repo: no [object Object], no bare true/false, the catalog once in the section heading', () => {
    const r = facts('components');
    const lines = r.stdout.trim().split('\n');

    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('[object Object]');
    expect(lines[0]).toMatch(/^## components \(catalog \/design-system; /);
    expect(lines.slice(1).every((line) => line.startsWith('- ') && !line.includes('/design-system'))).toBe(true);
    expect(lines.slice(1).some((line) => / · (true|false)( · |$)/.test(line))).toBe(false);
    expect(r.stdout).toMatch(/^- Button · public · \S+ · variant=[a-z|]+/m);
    // This test and the next read the whole repo: 4 to 5 s alone; the next one went above the default 15 s in a full
    // gate:fast run on a slow machine.
  }, 60_000);

  test('all sections together: no [object Object] anywhere', () => {
    const r = facts();

    expect([r.status, r.stdout.includes('[object Object]')]).toStrictEqual([0, false]);
  }, 60_000);
});

describe('adr', () => {
  test('by default only geaccepteerd, voorgesteld (and unknown) plus one count line', () => {
    const overview = adrOverview(ADRS, false);

    expect(overview.list.map((adr) => adr.title)).toStrictEqual(['Stack', 'Parked', 'Broken']);
    // CHANGED (meting-stuurt/AC-5): the count line also counts the older accepted ADRs outside the ten newest.
    expect(overview).toHaveProperty(
      'rest',
      '0 older accepted, 2 superseded/withdrawn (facts adr --all, also for a valid ADR outside the ten)',
    );
  });

  test('--all: the full list, without a count line', () => {
    const overview = adrOverview(ADRS, true);

    expect(overview.list).toStrictEqual(ADRS);
    expect(overview).not.toHaveProperty('rest');
  });

  // CHANGED (templateregime AC-11, ADR 0089 point 6): the two tests on the next number (series 0099/0100) and on
  // `--all` in the real repo are in the new form in test/scripts/facts-per-folder.test.ts.
});

const DOD = '# Definition of Done\n\n## Always\n\n- [ ] x\n\n## Phase 0 — Evidence\n\n## Phase 3 — Release\n';
const LINE =
  'choose the phase from the work itself; several phases: go through them all; doubt: the owner (docs/dod.md:3)';
const UNKNOWN = 'unknown → read docs/dod.md';

// CHANGED (roadmap-removed, ADR 0134): the section `phase` no longer lists open roadmap items; `phaseOverview` takes only
// the text of the DoD. Was: the items under Nu and Volgende, and "unknown → read docs/roadmap.md" without a roadmap.
describe('phase', () => {
  test('roadmap-removed/AC-1 exactly the rule line and the headings of the DoD', () => {
    expect(phaseOverview(DOD)).toStrictEqual({ line: LINE, dod: 'Always · Phase 0 — Evidence · Phase 3 — Release' });
  });

  test.each([
    { name: 'no DoD', dod: null },
    { name: 'a DoD without a "## " heading', dod: '# Definition of Done\n\n### Deeper\n\n- [ ] x\n' },
  ])('roadmap-removed/AC-2 $name: dod is "unknown → read docs/dod.md"', ({ dod }) => {
    expect(phaseOverview(dod)).toStrictEqual({ line: LINE, dod: UNKNOWN });
  });

  test('roadmap-removed/AC-5 in the real repo: exit 0 and exactly the two lines, with the headings of docs/dod.md', () => {
    const headings = readFileSync(path.join(REPO, 'docs/dod.md'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('## '))
      .map((line) => line.slice(3));
    const r = facts('phase');

    expect(r.status).toBe(0);
    expect(headings.length).toBeGreaterThan(0);
    expect(r.stdout.trimEnd().split('\n')).toStrictEqual(['## phase', `line: ${LINE}`, `dod: ${headings.join(' · ')}`]);
  });
});

describe('invocation', () => {
  test('several sections: only those sections, in the requested order', () => {
    const r = facts('specs', 'phase');

    expect(r.stdout.split('\n').filter((line) => line.startsWith('## '))).toStrictEqual(['## specs', '## phase']);
  });

  test('unknown section: status 2 and the choice list with phase', () => {
    const r = facts('roadmap');

    expect([r.status, r.stderr.includes('unknown subcommand roadmap'), r.stderr.includes('phase')]).toStrictEqual([
      2,
      true,
      true,
    ]);
  });
});

describe('text rendering', () => {
  test('an empty list stays visible as (none), so a permission without roles does not vanish as roleless', () => {
    const text = toText([{ name: 'permissions', content: [{ permission: 'x:read', roles: [] }] }]);

    expect(text).toBe('## permissions\n- x:read · (none)');
  });
});
