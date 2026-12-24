import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { adrOverzicht, faseOverzicht, faseVan, specsOverzicht } from '../../scripts/kit/feiten-tekst.mjs';
import { herijkingMeldingen, openPerFase } from '../../scripts/kit/roadmap-herijking.mjs';
import { echteStap, trend } from '../../scripts/kit/meting-trend.mjs';

// Spec meting-stuurt (ADR 0070): the trend reports a real step (AC-2), the notices are on the PR (AC-3), feiten.mjs has
// ceilings (AC-5), and check:roadmap demands a recalibration when a phase closes (AC-7).
const root = process.cwd();
const lees = (pad: string) => readFileSync(path.join(root, pad), 'utf8');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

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

  const ROADMAP = [
    '## Nu',
    '',
    ...Array.from({ length: 3 }, (_x, i) => `- [ ] **Nu ${String(i)}** (fase 1).`),
    '',
    '## Volgende',
    '',
    ...Array.from({ length: 8 }, (_x, i) => `- [ ] **Later ${String(i)}** (fase 2).`),
    '',
    '## Geparkeerd',
  ].join('\n');

  test('meting-stuurt/AC-5 fase: everything under Nu, the first five under Volgende and a count line; --alle everything', () => {
    const kort = faseOverzicht({ roadmap: ROADMAP, dod: null, specs: [] });
    const open = 'open' in kort ? kort.open : [];
    expect(open.map((item) => item.split(' · ')[1])).toStrictEqual([
      'Nu 0',
      'Nu 1',
      'Nu 2',
      'Later 0',
      'Later 1',
      'Later 2',
      'Later 3',
      'Later 4',
    ]);
    expect(kort).toHaveProperty('overig', '3 more open under Volgende (feiten fase --alle)');
    const alles = faseOverzicht({ roadmap: ROADMAP, dod: null, specs: [], alle: true });
    expect('open' in alles ? alles.open : []).toHaveLength(11);
    expect(alles).not.toHaveProperty('overig');
  });

  test.each([
    ['(fase 1, stuk 6)', { nummer: 1, label: 'fase 1 (stuk 6)' }],
    ['(stuk 3e)', { nummer: 1, label: 'fase 1 (stuk 3e)' }],
    ['(fase 3, per app)', { nummer: 3, label: 'fase 3' }],
    ['in de Playwright-image (uit fase 2).', null],
    ['(fase 2; doorlopend, P5)', null],
    ['(uit fase 2, nu fase 3)', { nummer: 3, label: 'fase 3' }],
    ['(uit fase 2, stuk 3)', null],
    ['(ADR 0051)', null],
  ])('meting-stuurt/AC-7 faseVan(%s)', (tekst, verwacht) => {
    expect(faseVan(tekst)).toStrictEqual(verwacht);
  });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

describe('meting-stuurt/AC-7: recalibrating when a phase closes', { timeout: 60_000 }, () => {
  const roadmap = (nu: string[], volgende: string[] = [], geparkeerd: string[] = []) =>
    [
      '# Roadmap',
      '',
      '## Nu',
      '',
      ...nu,
      '',
      '## Volgende',
      '',
      ...volgende,
      '',
      '## Geparkeerd',
      '',
      ...geparkeerd,
      '',
    ].join('\n');
  const ARCHIEF = '# Archief\n\n## Gebouwd\n\n### Fase 2 — Features\n\n- [x] iets (#1)\n\n### Fase 3 — Release\n';
  const HERIJKING = 'Herijking fase 2: 2026-11-03, leespad 74 KB (nieuwe-feature), trend zonder let op.';
  const met = (archief: string, regel: string) => archief.replace('- [x] iets (#1)\n', `- [x] iets (#1)\n${regel}\n`);
  const OPEN2 = '- [ ] **Klus** (fase 2).';
  const OPEN1 = '- [ ] **Ander** (fase 1).';

  const meld = (basisRoadmap: string, nu: string, archieven: { archief?: string; basisArchief?: string } = {}) =>
    herijkingMeldingen({
      basisRoadmap,
      roadmap: nu,
      basisArchief: archieven.basisArchief ?? ARCHIEF,
      archief: archieven.archief ?? ARCHIEF,
    }).map(({ key }) => key);

  test.each([
    ['ticking off', roadmap([OPEN2, OPEN1]), roadmap(['- [x] **Klus** (fase 2). #9', OPEN1])],
    ['parking', roadmap([OPEN1], [OPEN2]), roadmap([OPEN1], [], [OPEN2])],
    ['moving (gone from Nu and Volgende)', roadmap([OPEN2, OPEN1]), roadmap([OPEN1])],
  ])('meting-stuurt/AC-7 %s of the last open task of a phase asks for a recalibration line', (_naam, voor, na) => {
    expect(meld(voor, na)).toStrictEqual(['roadmap:herijking:2']);
    expect(meld(voor, na, { archief: met(ARCHIEF, HERIJKING) })).toStrictEqual([]);
  });

  test('meting-stuurt/AC-7 the notice names the phase and R-DOC-08', () => {
    const [melding] = herijkingMeldingen({
      basisRoadmap: roadmap([OPEN2]),
      roadmap: roadmap([]),
      basisArchief: ARCHIEF,
      archief: ARCHIEF,
    });
    expect(melding?.message).toMatch(/fase 2[^]*R-DOC-08/);
  });

  test.each([
    ['without a date', 'Herijking fase 2: leespad 74 KB, trend zonder let op.'],
    ['without leespad in KB', 'Herijking fase 2: 2026-11-03, leespad hoog, trend zonder let op.'],
    ['without trend', 'Herijking fase 2: 2026-11-03, leespad 74 KB.'],
    ['under another phase', null],
  ])('meting-stuurt/AC-7 a line %s does not count', (_naam, regel) => {
    const archief =
      regel === null
        ? ARCHIEF.replace('### Fase 3 — Release\n', `### Fase 3 — Release\n${HERIJKING}\n`)
        : met(ARCHIEF, regel);
    expect(meld(roadmap([OPEN2]), roadmap([]), { archief })).toStrictEqual(['roadmap:herijking:2']);
  });

  test('meting-stuurt/AC-7 a line that was already on the base does not count; the PR may add the heading', () => {
    const oud = met(ARCHIEF, HERIJKING);
    expect(meld(roadmap([OPEN2]), roadmap([]), { archief: oud, basisArchief: oud })).toStrictEqual([
      'roadmap:herijking:2',
    ]);
    const zonderKop = '# Archief\n\n## Gebouwd\n';
    expect(
      meld(roadmap([OPEN2]), roadmap([]), {
        archief: `${zonderKop}\n### Fase 2\n${HERIJKING}\n`,
        basisArchief: zonderKop,
      }),
    ).toStrictEqual([]);
    expect(
      meld(roadmap([OPEN2]), roadmap([]), {
        archief: `${zonderKop}\n### Fase 20 — x\n${HERIJKING}\n`,
        basisArchief: zonderKop,
      }),
    ).toStrictEqual(['roadmap:herijking:2']);
  });

  test('meting-stuurt/AC-7 two phases at once: one line per phase', () => {
    expect(meld(roadmap([OPEN2, OPEN1]), roadmap([]))).toStrictEqual(['roadmap:herijking:1', 'roadmap:herijking:2']);
  });

  test('meting-stuurt/AC-7 no trigger: phase stays open, items without a phase, "uit fase", doorlopend, reopened item', () => {
    expect(meld(roadmap([OPEN2, '- [ ] **Nog een** (fase 2).']), roadmap([OPEN2]))).toStrictEqual([]);
    expect(meld(roadmap(['- [ ] **Los** (ADR 0051).']), roadmap([]))).toStrictEqual([]);
    expect(meld(roadmap(['- [ ] **Beeld** (uit fase 2).']), roadmap([]))).toStrictEqual([]);
    expect(meld(roadmap(['- [ ] **Steeds** (fase 2; doorlopend).']), roadmap([]))).toStrictEqual([]);
    expect(meld(roadmap([]), roadmap([OPEN2]))).toStrictEqual([]);
    expect([...openPerFase(roadmap([OPEN2, OPEN1], [OPEN2]))]).toStrictEqual([
      [2, 2],
      [1, 1],
    ]);
  });

  test('meting-stuurt/AC-7 check:roadmap in a temporary repo: fails with the phase, passes with the line; without a base it fails', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-roadmap-'));
    dirs.push(dir);
    const schrijf = (pad: string, inhoud: string) => {
      mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
      writeFileSync(path.join(dir, pad), inhoud);
    };
    const check = () =>
      spawnSync(process.execPath, [path.join(root, 'scripts/kit/check-roadmap.mjs')], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: '' },
      });
    git(dir, 'init', '-q');
    schrijf('package.json', '{}\n');
    schrijf('docs/roadmap-archief.md', ARCHIEF);
    schrijf('docs/roadmap.md', roadmap([OPEN2], [], []).replace('## Geparkeerd\n', '## Geparkeerd\n\n## Besluiten\n'));
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
    expect(check().status).toBe(1); // without origin/main: an unreadable base fails as now
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    schrijf(
      'docs/roadmap.md',
      roadmap([], [], [OPEN2.replace('.', '. Terug als: later.')]).replace(
        '## Geparkeerd\n',
        '## Geparkeerd\n\n## Besluiten\n',
      ),
    );
    const rood = check();
    expect(rood.status).toBe(1);
    expect(rood.stderr).toMatch(/closes phase 2[^\n]*R-DOC-08/);
    schrijf('docs/roadmap-archief.md', met(ARCHIEF, HERIJKING));
    const groen = check();
    expect(groen.stderr).toBe('');
    expect(groen.status).toBe(0);
  });
});
