import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { adrOverview, specsOverview } from '../../scripts/kit/facts-text.mjs';
import { realStep, trend } from '../../scripts/kit/metrics-trend.mjs';

// Spec meting-stuurt (ADR 0070): the trend reports a real step (AC-2), the notices are on the PR (AC-3) and facts.mjs has
// ceilings (AC-5).
const root = process.cwd();
const read = (filePath: string) => readFileSync(path.join(root, filePath), 'utf8');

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
  ])('meting-stuurt/AC-2 previous %d → last %d: %s', (previous, last, expected) => {
    expect(realStep(last, previous)).toBe(expected);
  });

  test('meting-stuurt/AC-2 trend(): one more finding over ten PRs (0,1) gives no notice', () => {
    const prs = Array.from({ length: 20 }, (_x, i) => ({
      number: 100 - i,
      // CHANGED (agent-samenvoegen/AC-11, R-TEST-02): the metrics no longer count findings of an external review
      // service; the case now runs on CI red.
      ciRed: i === 0 ? 1 : 0,
      reviewRounds: 1,
    }));
    expect(trend(prs).messages).toStrictEqual([]);
    expect(trend(prs).sizes).toMatchObject({ ciRed: { last: 0.1, previous: 0, rose: false } });
  });
});

describe('meting-stuurt/AC-3: workflow, skill and role gate', () => {
  test('meting-stuurt/AC-3 gate:fast runs pnpm reading-path in its own step with if: always(), without extra permissions', () => {
    const ci = read('.github/workflows/ci.yml');
    // CHANGED (ADR 0076): the step is in the part `checks` of the matrix job `gate-fast-part`, still with always().
    const job = ci.slice(ci.indexOf('  gate-fast-part:'), ci.indexOf('\n  gate-fast:'));
    expect(job).toMatch(/- if: always\(\) && matrix\.deel == 'checks'\n\s+run: pnpm reading-path\n/);
    expect(job).not.toContain('permissions:');
    expect(ci).toMatch(/^permissions: read-all$/m);
  });

  test('meting-stuurt/AC-3 deliver puts the "let op" lines of pnpm reading-path in the PR description', () => {
    const skill = read('.claude/skills/deliver/pull-request.md');
    // GEWIJZIGD (english-conversion-rulebook/AC-18): the skill headings and step 8 are English; was '## CI-lus tot groen',
    // '## Mergen', /`pnpm metrics --trend` en `pnpm reading-path`/ and /"let op"-regel[^]*PR-beschrijving/.
    // CHANGED (meting-stuurt/AC-3 as changed by deliver/AC-9, R-TEST-02): the step "The description" of pull-request.md; the skill
    // has no `allowed-tools`, so that assertion is gone. The commands run in "Together in one response".
    const loop = skill.slice(skill.indexOf('4. **The description.**'), skill.indexOf('5. **Open it.**'));
    expect(skill.slice(0, skill.indexOf('## CI loop until green'))).toMatch(
      /`pnpm metrics --trend` and `pnpm reading-path`/,
    );
    expect(loop).toMatch(/^ {3}- Every "let op" line of `pnpm metrics --trend` and `pnpm reading-path`/m);
  });

  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config: loadConfig(read('.claude/gates.json')),
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  };
  const refuses = (command: string) =>
    decide({ tool_name: 'Bash', tool_input: { command }, agent_type: 'reviewer' }, ctx).deny.length > 0;

  // The same value check as --ref: the role gate also refuses an attached value (`--ref=…`) (rolhek-lezen/AC-3).
  test.each([
    ['pnpm reading-path --basis origin/main', false],
    ['pnpm reading-path --basis 39fd473b428b9b4081d454ae5ca904035ba07a1c', false],
    ['pnpm reading-path --json --ref HEAD --basis origin/main', false],
    ['pnpm reading-path --basis=39fd473b428b9b4081d454ae5ca904035ba07a1c', true],
    ["pnpm reading-path --basis '$(touch x)'", true],
    ["pnpm reading-path --basis 'a;touch x'", true],
    ["pnpm reading-path --basis 'a b'", true],
  ])('meting-stuurt/AC-3 reviewer: %s → refused %s', (command, expected) => {
    expect(refuses(command)).toBe(expected);
  });
});

describe('meting-stuurt/AC-5: ceilings in facts.mjs', () => {
  const specs = [
    { spec: 'a.md', status: 'gebouwd' },
    { spec: 'b.md', status: 'goedgekeurd' },
    { spec: 'c.md', status: 'vervallen' },
    { spec: 'd.md', status: 'voorstel' },
    { spec: 'e.md', status: 'gebouwd' },
  ];

  test('meting-stuurt/AC-5 specs: only voorstel and goedgekeurd, a count line per other status; --alle everything', () => {
    expect(specsOverview(specs, false)).toStrictEqual({
      list: [specs[1], specs[3]],
      rest: '2 gebouwd, 1 vervallen (feiten specs --alle or docs/specs/)',
    });
    expect(specsOverview(specs, true)).toStrictEqual(specs);
  });

  test('meting-stuurt/AC-5 adr: voorgesteld and the ten geaccepteerd with the highest number, plus a count line', () => {
    const list = [
      ...Array.from({ length: 14 }, (_x, i) => ({
        number: String(i + 1).padStart(4, '0'),
        title: `A${String(i + 1)}`,
        status: 'geaccepteerd',
      })),
      { number: '0015', title: 'Open', status: 'voorgesteld' },
      { number: '0016', title: 'Gone', status: 'vervallen' },
    ];
    const overview = adrOverview(list, false);
    expect(overview.list.map((adr) => adr.title)).toStrictEqual([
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
    expect(overview).toHaveProperty(
      'rest',
      expect.stringMatching(/^4 older geaccepteerd, 1 superseded\/withdrawn \(feiten adr --alle/),
    );
    expect(adrOverview(list, true).list).toHaveLength(16);
  });

  // REMOVED (roadmap-removed, ADR 0134): the ceiling on the list of `fase` is gone with the list (the new output is
  // fixed by roadmap-removed/AC-1 in test/scripts/facts.test.ts), and the AC-7 cases (recalibration when a phase closes,
  // and `faseVan`) are gone with the roadmap and its gate.
});
