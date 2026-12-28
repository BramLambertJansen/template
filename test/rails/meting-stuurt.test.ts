import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { adrOverzicht, specsOverzicht } from '../../scripts/kit/feiten-tekst.mjs';
import { echteStap, trend } from '../../scripts/kit/meting-trend.mjs';

// Spec meting-stuurt (ADR 0070): the trend reports a real step (AC-2), the notices are on the PR (AC-3) and feiten.mjs has
// ceilings (AC-5).
const root = process.cwd();
const lees = (pad: string) => readFileSync(path.join(root, pad), 'utf8');

describe('meting-stuurt/AC-2: the trend reports only a real step', () => {
  test.each([
    [1.0, 1.2, false],
    [0.0, 0.1, false],
    [1.0, 1.5, true],
    [0.0, 0.5, true],
    [0.7, 1.2, true],
    [2.0, 2.49, false],
    [2.0, 2.5, true],
    [4.0, 4.9, false],
    [1.0, 1.0, false],
    [1.5, 1.0, false],
  ])('meting-stuurt/AC-2 previous %d → last %d: %s', (vorige, laatste, verwacht) => {
    expect(echteStap(laatste, vorige)).toBe(verwacht);
  });

  test('meting-stuurt/AC-2 trend(): one more finding over ten PRs (0,1) gives no notice', () => {
    const prs = Array.from({ length: 20 }, (_x, i) => ({
      nummer: 100 - i,
      // CHANGED (agent-samenvoegen/AC-11, R-TEST-02): the metrics no longer count findings of an external review
      // service; the case now runs on CI red.
      ciRood: i === 0 ? 1 : 0,
      reviewrondes: 1,
    }));
    expect(trend(prs).meldingen).toStrictEqual([]);
    expect(trend(prs).maten).toMatchObject({ ciRood: { laatste: 0.1, vorige: 0, steeg: false } });
  });
});

describe('meting-stuurt/AC-3: workflow, skill and role gate', () => {
  test('meting-stuurt/AC-3 gate:fast runs pnpm leespad in its own step with if: always(), without extra permissions', () => {
    const ci = lees('.github/workflows/ci.yml');
    // CHANGED (ADR 0076): the step is in the part `checks` of the matrix job `gate-fast-part`, still with always().
    const job = ci.slice(ci.indexOf('  gate-fast-part:'), ci.indexOf('\n  gate-fast:'));
    expect(job).toMatch(/- if: always\(\) && matrix\.deel == 'checks'\n\s+run: pnpm leespad\n/);
    expect(job).not.toContain('permissions:');
    expect(ci).toMatch(/^permissions: read-all$/m);
  });

  test('meting-stuurt/AC-3 deliver puts the "let op" lines of pnpm leespad in the PR description', () => {
    const skill = lees('.claude/skills/deliver/pull-request.md');
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the skill headings and step 8 are English; was '## CI-lus tot groen',
    // '## Mergen', /`pnpm meting --trend` en `pnpm leespad`/ and /"let op"-regel[^]*PR-beschrijving/.
    // CHANGED (meting-stuurt/AC-3 as changed by deliver/AC-9, R-TEST-02): the step "The description" of pull-request.md; the skill
    // has no `allowed-tools`, so that assertion is gone. The commands run in "Together in one response".
    const lus = skill.slice(skill.indexOf('4. **The description.**'), skill.indexOf('5. **Open it.**'));
    expect(skill.slice(0, skill.indexOf('## CI loop until green'))).toMatch(/`pnpm meting --trend` and `pnpm leespad`/);
    expect(lus).toMatch(/^ {3}- Every "let op" line of `pnpm meting --trend` and `pnpm leespad`/m);
  });

  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config: loadConfig(lees('.claude/gates.json')),
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  };
  const weigert = (command: string) =>
    decide({ tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' }, ctx).deny.length > 0;

  // The same value check as --ref: the role gate also refuses an attached value (`--ref=…`) (rolhek-lezen/AC-3).
  test.each([
    ['pnpm leespad --basis origin/main', false],
    ['pnpm leespad --basis 39fd473b428b9b4081d454ae5ca904035ba07a1c', false],
    ['pnpm leespad --json --ref HEAD --basis origin/main', false],
    ['pnpm leespad --basis=39fd473b428b9b4081d454ae5ca904035ba07a1c', true],
    ["pnpm leespad --basis '$(touch x)'", true],
    ["pnpm leespad --basis 'a;touch x'", true],
    ["pnpm leespad --basis 'a b'", true],
  ])('meting-stuurt/AC-3 reviewer: %s → refused %s', (command, verwacht) => {
    expect(weigert(command)).toBe(verwacht);
  });
});

describe('meting-stuurt/AC-5: ceilings in feiten.mjs', () => {
  const specs = [
    { spec: 'a.md', status: 'gebouwd' },
    { spec: 'b.md', status: 'goedgekeurd' },
    { spec: 'c.md', status: 'vervallen' },
    { spec: 'd.md', status: 'voorstel' },
    { spec: 'e.md', status: 'gebouwd' },
  ];

  test('meting-stuurt/AC-5 specs: only voorstel and goedgekeurd, a count line per other status; --alle everything', () => {
    expect(specsOverzicht(specs, false)).toStrictEqual({
      lijst: [specs[1], specs[3]],
      overig: '2 gebouwd, 1 vervallen (feiten specs --alle or docs/specs/)',
    });
    expect(specsOverzicht(specs, true)).toStrictEqual(specs);
  });

  test('meting-stuurt/AC-5 adr: voorgesteld and the ten geaccepteerd with the highest number, plus a count line', () => {
    const lijst = [
      ...Array.from({ length: 14 }, (_x, i) => ({
        nummer: String(i + 1).padStart(4, '0'),
        titel: `A${String(i + 1)}`,
        status: 'geaccepteerd',
      })),
      { nummer: '0015', titel: 'Open', status: 'voorgesteld' },
      { nummer: '0016', titel: 'Gone', status: 'vervallen' },
    ];
    const overzicht = adrOverzicht(lijst, false);
    expect(overzicht.lijst.map((adr) => adr.titel)).toStrictEqual([
      'A5',
      'A6',
      'A7',
      'A8',
      'A9',
      'A10',
      'A11',
      'A12',
      'A13',
      'A14',
      'Open',
    ]);
    expect(overzicht).toHaveProperty(
      'overig',
      expect.stringMatching(/^4 older geaccepteerd, 1 superseded\/withdrawn \(feiten adr --alle/),
    );
    expect(adrOverzicht(lijst, true).lijst).toHaveLength(16);
  });

  // REMOVED (roadmap-removed, ADR 0134): the ceiling on the list of `fase` is gone with the list (the new output is
  // fixed by roadmap-removed/AC-1 in test/scripts/feiten.test.ts), and the AC-7 cases (recalibration when a phase closes,
  // and `faseVan`) are gone with the roadmap and its gate.
});
