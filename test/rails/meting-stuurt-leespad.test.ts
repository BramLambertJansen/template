import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { feitenAanroepen, feitenBytes, scenarioFeiten } from '../../scripts/kit/leespad-feiten.mjs';
import { eenheidMeldingen, PADREGELS, SCENARIOS } from '../../scripts/kit/leespad.mjs';
import { expectAbsent } from '../support/absence';
import { werkmap } from '../../scripts/kit/feiten-secties.mjs';

// Spec meting-stuurt (ADR 0070): the reading-path against the base (AC-1), in the summary of the CI job (AC-3), with
// the facts calls from the scenario files (AC-4) and a ceiling that does not grow with the repo (AC-6).
const root = process.cwd();
const KB = 1024;
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

function schrijf(dir: string, bestanden: Record<string, string>) {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

/** A repo with `basis` committed as origin/main and `nu` after that in the worktree (added, not committed). */
function repo(basis: Record<string, string>, nu: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-'));
  dirs.push(dir);
  git(dir, 'init', '-q');
  schrijf(dir, { 'package.json': '{}\n', ...basis });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  schrijf(dir, nu);
  git(dir, 'add', '-A');
  return dir;
}

// One run over the real repo takes 96 s where git runs through a wrapper (a cloud session), hence the limit.
function leespad(cwd: string, args: string[] = [], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/leespad.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 240_000,
    env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const x = (bytes: number) => `${'x'.repeat(bytes - 1)}\n`;
const regels = (n: number) => 'r\n'.repeat(n);
const SPEC = (bytes: number) => `---\nstatus: voorstel\n---\n${x(bytes)}`;
function veld(x: unknown, ...namen: string[]): unknown {
  for (const n of namen) x = typeof x === 'object' && x !== null ? new Map(Object.entries(x)).get(n) : undefined;
  return x;
}
const regel = (uit: string, naam: string) => uit.split('\n').find((l) => l.startsWith(`${naam}: `)) ?? '';

describe('meting-stuurt/AC-1: "let op" only against the base', { timeout: 60_000 }, () => {
  test('meting-stuurt/AC-1 scenario: 1023 bytes of growth no "let op", 1024 does; equal says "equal to the base"', () => {
    const basis = { 'docs/gouden-pad.md': x(2000) };
    const gelijk = leespad(repo(basis));
    expect(gelijk.status).toBe(0);
    expect(gelijk.stdout).toMatch(/^basis: [0-9a-f]{40}$/m);
    expect(regel(gelijk.stdout, 'nieuwe-feature')).toContain('equal to the base');
    const net = leespad(repo(basis, { 'docs/gouden-pad.md': x(2000 + 1023) }));
    expect(regel(net.stdout, 'nieuwe-feature')).toContain('was 2000');
    expect(regel(net.stdout, 'nieuwe-feature')).not.toContain('let op');
    const groei = leespad(repo(basis, { 'docs/gouden-pad.md': x(2000 + KB) }));
    expect(regel(groei.stdout, 'nieuwe-feature')).toContain('let op: 1024 bytes grown against the base (was 2000)');
    expect(regel(groei.stdout, 'review')).not.toContain('let op');
  });

  test('meting-stuurt/AC-1 above the threshold and equal: threshold added, without "let op"', () => {
    const r = leespad(repo({ 'docs/gouden-pad.md': x(89 * KB) }));
    expect(regel(r.stdout, 'nieuwe-feature')).toContain('threshold 88 KB');
    expect(regel(r.stdout, 'nieuwe-feature')).toContain('above the threshold, equal to the base');
    expect(r.stdout).not.toContain('let op');
  });

  test.each([
    {
      naam: 'a spec newly goes above the target value',
      voor: SPEC(9 * KB),
      na: SPEC(11 * KB),
      verwacht: /let op: specs: docs\/specs\/a\.md 11 KB, nieuw boven/,
    },
    {
      naam: 'a spec above it grows 1 KB',
      voor: SPEC(11 * KB),
      na: SPEC(12 * KB),
      verwacht: /let op: specs: docs\/specs\/a\.md 12 KB, boven de streefwaarde gegroeid \(was 11 KB\)/,
    },
    { naam: 'a spec above it grows less than 1 KB', voor: SPEC(11 * KB), na: SPEC(12 * KB - 1), verwacht: null },
    { naam: 'a spec above it stays equal', voor: SPEC(11 * KB), na: SPEC(11 * KB), verwacht: null },
  ])('meting-stuurt/AC-1 per unit: $naam', ({ voor, na, verwacht }) => {
    const r = leespad(repo({ 'docs/specs/a.md': voor }, { 'docs/specs/a.md': na }));
    expect(r.status).toBe(0);
    if (verwacht === null) {
      expectAbsent(r.stdout, /let op: specs/, {
        recognizes: ['let op: specs: docs/specs/a.md 12 KB, boven de streefwaarde gegroeid'],
        allows: ['let op: rules: .claude/rules/a.md 66 regels'],
      });
    } else expect(r.stdout).toMatch(verwacht);
  });

  test('meting-stuurt/AC-1 per unit in lines: 5 lines of growth above the target value', () => {
    const vier = leespad(repo({ '.claude/rules/a.md': regels(61) }, { '.claude/rules/a.md': regels(65) }));
    expectAbsent(vier.stdout, /let op: rules/, {
      recognizes: ['let op: rules: .claude/rules/a.md 66 regels, boven de streefwaarde gegroeid'],
      allows: ['let op: specs: docs/specs/a.md 12 KB'],
    });
    const vijf = leespad(repo({ '.claude/rules/a.md': regels(61) }, { '.claude/rules/a.md': regels(66) }));
    expect(vijf.stdout).toMatch(
      /let op: rules: \.claude\/rules\/a\.md 66 regels, boven de streefwaarde gegroeid \(was 61 regels\)/,
    );
  });

  test('meting-stuurt/AC-1 eenheidMeldingen compares by name; a new name above the target value is reported', () => {
    const nu = { specs: [{ naam: 'b.md', waarde: 11 * KB }], adrs: [{ naam: 'oud.md', waarde: 3 * KB }] };
    const basis = { specs: [{ naam: 'a.md', waarde: 11 * KB }], adrs: [{ naam: 'oud.md', waarde: 9 * KB }] };
    expect(eenheidMeldingen(nu, basis)).toStrictEqual(['let op: specs: b.md 11 KB, nieuw boven de streefwaarde 10 KB']);
  });

  test('meting-stuurt/AC-1 without origin/main: one line, no comparison, exit 0', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-'));
    dirs.push(dir);
    git(dir, 'init', '-q');
    schrijf(dir, { 'docs/gouden-pad.md': x(60 * KB) });
    git(dir, 'add', '-A');
    const r = leespad(dir);
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n')[0]).toBe(
      'base cannot be measured (no origin/main or merge-base); measurement without comparison',
    );
    expect(r.stdout).not.toContain('let op');
  });

  test('meting-stuurt/AC-1 --basis and --ref together; leespad writes nothing', () => {
    const dir = repo({ 'docs/gouden-pad.md': x(2000) });
    schrijf(dir, { 'docs/gouden-pad.md': x(4000) });
    git(dir, 'commit', '-qam', 'growth');
    const status = git(dir, 'status', '--porcelain');
    const r = leespad(dir, ['--ref', 'HEAD', '--basis', 'HEAD~1', '--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    expect(data).toMatchObject({ basis: { ref: 'HEAD~1', scenarios: { 'nieuwe-feature': { totaal: 2000 } } } });
    expect(data).toMatchObject({ scenarios: { 'nieuwe-feature': { totaal: 4000 } } });
    expect(git(dir, 'status', '--porcelain')).toBe(status);
  });

  test('meting-stuurt/AC-1 the base is the merge-base, not the head of origin/main', () => {
    const dir = repo({ 'docs/gouden-pad.md': x(2000) });
    const afsplitsing = git(dir, 'rev-parse', 'HEAD');
    // main moves on with a large growth that does not belong to this branch.
    git(dir, 'checkout', '-q', '-b', 'main-onward');
    schrijf(dir, { 'docs/gouden-pad.md': x(9000) });
    git(dir, 'commit', '-qam', 'main onward');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'checkout', '-q', afsplitsing);
    schrijf(dir, { 'docs/gouden-pad.md': x(2500) });
    git(dir, 'add', '-A');
    const r = leespad(dir, ['--json']);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({
      basis: { ref: afsplitsing, scenarios: { 'nieuwe-feature': { totaal: 2000 } } },
      scenarios: { 'nieuwe-feature': { totaal: 2500 } },
    });
  });

  test.each([['--basis', 'does-not-exist-xyz'], ['--basis', '-x'], ['--basis=--upload-pack=touch pwn']])(
    'meting-stuurt/AC-1 invalid base %s: exit 1',
    (...args) => {
      const r = leespad(repo({ 'docs/gouden-pad.md': x(10) }), args);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/leespad: (ongeldige|onbekende) ref/);
    },
  );
});

describe('meting-stuurt/AC-3: notices in the summary of the CI job', { timeout: 60_000 }, () => {
  function samenvatting() {
    const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-sum-'));
    dirs.push(dir);
    const bestand = path.join(dir, 'summary.md');
    writeFileSync(bestand, '');
    return bestand;
  }

  test('meting-stuurt/AC-3 leespad writes its output against the base to $GITHUB_STEP_SUMMARY', () => {
    const bestand = samenvatting();
    const r = leespad(repo({ 'docs/gouden-pad.md': x(2000) }, { 'docs/gouden-pad.md': x(4000) }), [], {
      GITHUB_STEP_SUMMARY: bestand,
    });
    expect(r.status).toBe(0);
    const tekst = readFileSync(bestand, 'utf8');
    expect(tekst).toContain('### pnpm leespad (against the base)');
    expect(tekst).toMatch(/nieuwe-feature: .*let op: 2000 bytes grown/);
  });

  test('meting-stuurt/AC-3 ratchet writes its notices to $GITHUB_STEP_SUMMARY, also when it is red', () => {
    const dir = repo({ '.kit/baseline.json': '{}\n', 'src/leeg.ts': 'export {};\n' });
    // AGENTS.md at 90 % of the limit (notice) and CLAUDE.md above the limit (a new violation: red).
    schrijf(dir, { 'AGENTS.md': `${'x'.repeat(829)}\n`.repeat(10), 'CLAUDE.md': 'r\n'.repeat(60) });
    git(dir, 'add', '-A');
    const bestand = samenvatting();
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: bestand },
    });
    expect(r.status).toBe(1);
    const tekst = readFileSync(bestand, 'utf8');
    expect(tekst).toContain('### ratchet: notices');
    expect(tekst).toMatch(/check-docs: let op: .*AGENTS\.md/);
  });

  test('meting-stuurt/AC-3 without $GITHUB_STEP_SUMMARY leespad writes no summary', () => {
    const dir = repo({ 'docs/gouden-pad.md': x(10) });
    const r = leespad(dir, [], { GITHUB_STEP_SUMMARY: '' });
    expect(r.status).toBe(0);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });
});

describe('meting-stuurt/AC-4: facts calls from the scenario files', { timeout: 60_000 }, () => {
  const lees = (pad: string) => werkmap.lees(pad);

  test.each([
    ['nieuwe-feature', ['gates', 'specs', 'fase', 'adr', 'routes', 'permissies', 'foutcodes']],
    ['lichte-fix', ['gates', 'specs', 'fase', 'routes', 'permissies', 'foutcodes']],
    ['review', ['gates', 'specs', 'fase']],
  ])('meting-stuurt/AC-4 %s: the sections from its files, every call line recognized', (naam, secties) => {
    const paden = new Map(Object.entries(SCENARIOS)).get(naam) ?? [];
    const uit = scenarioFeiten(paden, lees);
    expect(uit).toStrictEqual({ secties, alle: false, zonder: [] });
  });

  test('meting-stuurt/AC-4 nieuwe-feature counts the path rules of an app feature', () => {
    expect(PADREGELS).toStrictEqual({
      'nieuwe-feature': ['.claude/rules/api.md', '.claude/rules/web.md', '.claude/rules/database.md'],
    });
  });

  test('meting-stuurt/AC-4 injection, "Begin met" lines, hoofdstuk, bare call and --alle', () => {
    const tekst = [
      '!`node scripts/kit/feiten.mjs specs routes`',
      '1. Begin met de feiten: `node scripts/kit/feiten.mjs adr --alle`, daarna `node scripts/kit/feiten.mjs tokens`.',
      '- Begin met taakrelevante feiten (`node scripts/kit/feiten.mjs gates`); regelboek: `feiten.mjs hoofdstuk 8`.',
      'Elsewhere: `node scripts/kit/feiten.mjs componenten` does not count.',
      '!`node scripts/kit/feiten.mjs hoofdstuk 8`',
    ].join('\n');
    expect(feitenAanroepen(tekst)).toStrictEqual({
      aanroepen: [
        { secties: ['specs', 'routes'], alle: false },
        { secties: ['adr'], alle: true },
        { secties: ['gates'], alle: false },
      ],
      zonder: [],
    });
  });

  test('meting-stuurt/AC-4 fixture: a call outside backticks fails (line without a recognized call)', () => {
    const uit = feitenAanroepen('# Agent\n\n1. Begin met de feiten: node scripts/kit/feiten.mjs gates specs.\n');
    expect(uit).toStrictEqual({ aanroepen: [], zonder: [3] });
  });

  test('shared-agents/AC-12: a facts step without a call counts the line "- Facts:" of the last section', () => {
    const step = '1. Start with the facts for this task: what exists.';
    const script = 'scripts/kit/feiten.mjs';
    const call = `node ${script} adr specs`;
    const facts = `- Facts: \`${call}\`, with \`routes\` for API work.`;

    expect(feitenAanroepen(`${step}\n\n## In this repository\n\n${facts}\n`)).toStrictEqual({
      aanroepen: [{ secties: ['adr', 'specs'], alle: false }],
      zonder: [],
    });
    expect(feitenAanroepen(`${step}\n\n- Facts: ${call}.\n`)).toStrictEqual({
      aanroepen: [],
      zonder: [1],
    });
    expect(feitenAanroepen(`${facts}\n`)).toStrictEqual({ aanroepen: [], zonder: [] });
  });

  test('meting-stuurt/AC-4 if feiten fails, that part is "onbekend" with a reason, never 0 bytes', async () => {
    const code = {
      sectie: () => Promise.reject(new Error('routes cannot be loaded')),
      volgende: () => Promise.resolve('0071'),
    };
    const uit = await feitenBytes({ secties: ['gates'], alle: false }, werkmap, code);
    expect(uit).toStrictEqual({ bytes: null, reden: 'routes cannot be loaded' });
  });

  test('meting-stuurt/AC-4 CLI in the real repo: files, facts and path rules per scenario', () => {
    const r = leespad(root, ['--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    expect(data).toMatchObject({
      scenarios: {
        'nieuwe-feature': { padregels: { ontbreekt: [] } },
        review: { feiten: { secties: ['gates', 'specs', 'fase'] }, padregels: { bytes: 0 } },
      },
    });
    const secties = veld(data, 'scenarios', 'nieuwe-feature', 'feiten', 'secties');
    expect(Array.isArray(secties) ? secties : []).toEqual(expect.arrayContaining(['adr', 'routes']));
    expect(r.stdout).not.toContain('"bytes": null');
    const tekst = leespad(root);
    expect(regel(tekst.stdout, 'nieuwe-feature')).toMatch(/\(files \d+, facts \d+, path rules \d+;/);
    // Two full runs over the repo: 20 s alone, above the 60 s of this block in a full gate:fast run on a slow machine.
  }, 500_000);

  test('meting-stuurt/AC-4 feitenBytes equals the output of feiten.mjs', async () => {
    const { werkmapCode } = await import('../../scripts/kit/leespad-feiten.mjs');
    const secties = ['gates', 'specs', 'fase', 'adr', 'routes', 'permissies', 'foutcodes'];
    const uit = await feitenBytes({ secties, alle: false }, werkmap, werkmapCode());
    const cli = spawnSync(process.execPath, ['scripts/kit/feiten.mjs', ...secties], { cwd: root, encoding: 'utf8' });
    expect(cli.status).toBe(0);
    expect(uit).toStrictEqual({ bytes: Buffer.byteLength(cli.stdout) });
  });
});

describe('meting-stuurt/AC-6: the reading path does not grow with the repo', { timeout: 60_000 }, () => {
  const EXTRA_SPECS = Array.from({ length: 200 }, (_x, i) => `extra-${String(i).padStart(3, '0')}.md`);
  const EXTRA_ADRS = Array.from({ length: 50 }, (_x, i) => `${String(200 + i).padStart(4, '0')}-extra-besluit.md`);
  const VOLGENDE = Array.from(
    { length: 50 },
    (_x, i) => `- [ ] **Extra roadmap item ${String(i)}** (fase 2). Aanleiding: #1.`,
  ).join('\n');

  // ADR 0104: built follows from the AC coverage, so the reader has a tree with a test file that names the AC of every
  // built extra spec (a reader without a tree gives every spec an empty `gebouwd`, and then the list shows them as
  // approved).
  const EXTRA_TEST = 'test/extra.test.ts';
  const extraTest = EXTRA_SPECS.slice(0, 100)
    .map((naam) => `test('${naam.slice(0, -3)}/AC-1: something', () => {});\n`)
    .join('');
  const boom = () => {
    const echt = werkmap.boom?.() ?? { bestanden: [], lees: () => null };
    return {
      bestanden: [...echt.bestanden, EXTRA_TEST],
      lees: (pad: string) => (pad === EXTRA_TEST ? extraTest : echt.lees(pad)),
    };
  };

  /** The worktree plus 200 specs (100 built by coverage, 100 withdrawn), 50 accepted ADRs and 50 items under Next. */
  const gegroeid = {
    boom,
    lees: (pad: string) => {
      const spec = /^docs\/specs\/(extra-(\d+))\.md$/.exec(pad);
      if (spec !== null)
        return Number(spec[2]) < 100
          ? `---\nstatus: goedgekeurd\n---\n\n- **${spec[1] ?? ''}/AC-1** — Given something, then this.\n`
          : '---\nstatus: vervallen\n---\n';
      const adr = /^docs\/adr\/(\d{4})-extra-besluit\.md$/.exec(pad);
      if (adr !== null) return `# ${adr[1] ?? ''} — Extra decision\n\nStatus: geaccepteerd\n`;
      const tekst = werkmap.lees(pad);
      // CHANGED (english-conversion-docs/AC-19): the roadmap heading is English since deel R; the "growth is real" test
      // below fails when this replace finds no heading.
      return pad === 'docs/roadmap.md' && tekst !== null
        ? tekst.replace('## Next\n', `## Next\n\n${VOLGENDE}\n`)
        : tekst;
    },
    lijst: (map: string) => [
      ...werkmap.lijst(map),
      ...(map === 'docs/specs' ? EXTRA_SPECS : map === 'docs/adr' ? EXTRA_ADRS : []),
    ],
  };
  const code = {
    sectie: () => Promise.resolve({ inhoud: 'equal on both sides' }),
    volgende: () => Promise.resolve('0250 (template, up to 0099) · 0100 (app, from 0100)'),
  };

  test.each(Object.entries(SCENARIOS))('meting-stuurt/AC-6 %s: at most 1 KB of growth', async (_naam, paden) => {
    const { zonder, ...aanroep } = scenarioFeiten(paden, (pad: string) => werkmap.lees(pad));
    expect(zonder).toStrictEqual([]);
    const nu = await feitenBytes(aanroep, werkmap, code);
    const later = await feitenBytes(aanroep, gegroeid, code);
    expect(nu.bytes).not.toBeNull();
    expect(later.bytes).not.toBeNull();
    expect(Math.abs((later.bytes ?? 0) - (nu.bytes ?? 0))).toBeLessThanOrEqual(KB);
  });

  test('meting-stuurt/AC-6 the growth is real: with --alle the same output does grow', async () => {
    const aanroep = { secties: ['specs', 'adr', 'fase'], alle: true };
    const nu = await feitenBytes(aanroep, werkmap, code);
    const later = await feitenBytes(aanroep, gegroeid, code);
    expect((later.bytes ?? 0) - (nu.bytes ?? 0)).toBeGreaterThan(10 * KB);
  });
});
