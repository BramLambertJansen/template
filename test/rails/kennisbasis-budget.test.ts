import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { metingen } from '../../scripts/kit/leespad.mjs';

// compacte-kennisbasis-rails/AC-9 (ADR 0063 point 3): budget as a ratchet in `check-docs`, in bytes (1 KB = 1024):
// AGENTS.md <= 100 lines and 9 KB. Framework.md 40 KB, a spec 10 KB and an ADR 6 KB are target values since ADR 0065
// (metrics in `pnpm leespad`), no budget. Existing
// overruns are in a baseline that may only go down: growth, shrinkage (the baseline stays too loose) and a baseline
// value made too loose by hand are red. Two kinds of tests: `docsViolations` on a fixture (what is added) and the real
// `scripts/kit/ratchet.mjs` on a fixture with its own baseline (so the baseline format is not pinned).
// ADR 0065 (spec leesbudget): only AGENTS.md and CLAUDE.md keep a hard limit. The cases for framework, spec and ADR
// have become report cases: no violation and no baseline entry, but a measurement in `pnpm leespad` (`metingen`).
// The strictness of the ratchet in two directions still applies to AGENTS.md.
const RATCHET = path.resolve('scripts/kit/ratchet.mjs');
const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'kennisbasis-budget-'));
  directories.push(root);
  const all = {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  // CHANGED (compacte-kennisbasis-rails/AC-9): without origin/main the ratchet is now red (spec gate-basis). The base
  // is an empty commit, so everything in the fixture is new, as before without a base. AC text holds.
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'leeg'], { cwd: root });
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** A text of exactly `bytes` bytes (ASCII) in `regels` lines, each ended by a line break. */
function tekst(bytes: number, regels = 1): string {
  const per = Math.floor(bytes / regels);
  const rest = bytes - per * regels;
  return Array.from({ length: regels }, (_r, index) => `${'x'.repeat(per - 1 + (index === 0 ? rest : 0))}\n`).join('');
}

/** The findings that `files` adds to an empty repo, for the file `file`. */
async function budgetMeldingen(file: string, inhoud: string): Promise<{ key: string; message: string }[]> {
  const meldingen = await docsViolations(repo({ [file]: inhoud }));
  return meldingen.filter(({ key, message }) => key.includes(file) || message.includes(file));
}

const KB = 1024;

/** The largest unit of a kind in the reading-path metrics, for one file. */
function gemeten(file: string, inhoud: string, soort: 'regelboek' | 'specs' | 'adrs'): unknown {
  const uit: Record<string, { grootste: { waarde: number }[] }> = metingen([file], (p: string) =>
    p === file ? inhoud : null,
  );
  return uit[soort]?.grootste[0]?.waarde;
}

const SPEC_KOP = (naam: string): string => `---\nstatus: voorstel\nnamespace: ${naam}\n---\n\n`;
const adrKop = (nr: string): string => `# ${nr} — Demo\n\nStatus: voorgesteld\n\n`;

describe('compacte-kennisbasis-rails/AC-9: budgetten in bytes (1 KB = 1024)', () => {
  test('compacte-kennisbasis-rails/AC-9 AGENTS.md op precies 9 KB (9216 bytes) en 100 regels: groen', async () => {
    expect(await budgetMeldingen('AGENTS.md', tekst(9 * KB, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md van 9 KB + 1 byte: rood en het bestand wordt genoemd', async () => {
    const meldingen = await budgetMeldingen('AGENTS.md', tekst(9 * KB + 1, 100));
    expect(meldingen).toHaveLength(1);
    expect(meldingen[0]?.message).toContain('AGENTS.md');
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md met 101 regels (onder 9 KB): rood', async () => {
    expect(await budgetMeldingen('AGENTS.md', tekst(2000, 101))).toHaveLength(1);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md met 100 regels onder 9 KB: groen', async () => {
    expect(await budgetMeldingen('AGENTS.md', tekst(2000, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md van 9100 bytes: groen (het budget is 9216, geen 9000)', async () => {
    expect(await budgetMeldingen('AGENTS.md', tekst(9100, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 docs/framework.md op precies 40 KB (40960 bytes): groen', async () => {
    expect(await budgetMeldingen('docs/framework.md', tekst(40 * KB))).toStrictEqual([]);
  });

  // Owner decision: the keys fit `compare()` and carry the value. Since ADR 0065 no key for the rulebook.
  test('compacte-kennisbasis-rails/AC-9 sleutelvorm: docs:AGENTS.md:budget:<bytes> en docs:AGENTS.md:regels:<n>; geen voor het regelboek', async () => {
    const groot = await docsViolations(
      repo({ 'docs/framework.md': tekst(40 * KB + 7), 'AGENTS.md': tekst(9 * KB + 7) }),
    );
    expect(groot.map(({ key }) => key)).toContain(`docs:AGENTS.md:budget:${String(9 * KB + 7)}`);
    expect(groot.map(({ key }) => key).filter((key) => key.includes('framework.md:budget'))).toStrictEqual([]);
    const regels = await docsViolations(repo({ 'AGENTS.md': tekst(2000, 101) }));
    expect(regels.map(({ key }) => key)).toContain('docs:AGENTS.md:regels:101');
  });

  test('compacte-kennisbasis-rails/AC-9 docs/framework.md van 40 KB + 1 byte: geen overtreding, wel gemeten (ADR 0065)', async () => {
    expect(await budgetMeldingen('docs/framework.md', tekst(40 * KB + 1))).toStrictEqual([]);
    expect(gemeten('docs/framework.md', tekst(40 * KB + 1), 'regelboek')).toBe(40 * KB + 1);
  });

  test('compacte-kennisbasis-rails/AC-9 een spec op precies 10 KB (10240 bytes): groen', async () => {
    const kop = SPEC_KOP('groot');
    expect(await budgetMeldingen('docs/specs/groot.md', kop + tekst(10 * KB - Buffer.byteLength(kop)))).toStrictEqual(
      [],
    );
  });

  test('compacte-kennisbasis-rails/AC-9 een spec van 10 KB + 1 byte: geen overtreding, wel gemeten (ADR 0065)', async () => {
    const kop = SPEC_KOP('groot');
    const inhoud = kop + tekst(10 * KB + 1 - Buffer.byteLength(kop));
    expect(await budgetMeldingen('docs/specs/groot.md', inhoud)).toStrictEqual([]);
    expect(gemeten('docs/specs/groot.md', inhoud, 'specs')).toBe(10 * KB + 1);
  });

  test('compacte-kennisbasis-rails/AC-9 een ADR op precies 6 KB (6144 bytes): groen', async () => {
    const kop = adrKop('0070');
    expect(await budgetMeldingen('docs/adr/0070-groot.md', kop + tekst(6 * KB - Buffer.byteLength(kop)))).toStrictEqual(
      [],
    );
  });

  test('compacte-kennisbasis-rails/AC-9 een ADR van 6 KB + 1 byte: geen overtreding, wel gemeten (ADR 0065)', async () => {
    const kop = adrKop('0070');
    const inhoud = kop + tekst(6 * KB + 1 - Buffer.byteLength(kop));
    expect(await budgetMeldingen('docs/adr/0070-groot.md', inhoud)).toStrictEqual([]);
    expect(gemeten('docs/adr/0070-groot.md', inhoud, 'adrs')).toBe(6 * KB + 1);
  });
});

describe('compacte-kennisbasis-rails/AC-9: de ratchet is strikt in twee richtingen', { timeout: 60_000 }, () => {
  function ratchet(root: string, ...args: string[]): { status: number | null; stderr: string; stdout: string } {
    // A temporary repo without origin/main is local: in CI the shrink check would be red there (krimp-op-normen/AC-5).
    const { status, stderr, stdout } = spawnSync(process.execPath, [RATCHET, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });
    return { status, stderr, stdout };
  }

  const BASELINE = '.kit/baseline.json';
  const OVER = tekst(40 * KB + 500);
  const AGENTS_OVER = tekst(9 * KB + 500, 50);

  /** A repo with `file` at `inhoud`, and a baseline that knows exactly what is then violated. */
  function metBaseline(file = 'docs/framework.md', inhoud = OVER): string {
    const root = repo({ [file]: inhoud });
    const update = ratchet(root, '--update');
    expect(update.status, update.stderr).toBe(0);
    return root;
  }

  /** Green and quiet: no violation, no resolved baseline entry. */
  function groen(root: string) {
    const uitslag = ratchet(root);
    expect(uitslag.stderr).toBe('');
    expect(uitslag.status).toBe(0);
  }

  test('compacte-kennisbasis-rails/AC-9 een bestaande overschrijding in de baseline, ongewijzigd: groen', () => {
    const root = metBaseline('AGENTS.md', tekst(9 * KB + 1, 50));
    const uitslag = ratchet(root);
    expect(uitslag.stderr).toBe('');
    expect(uitslag.status).toBe(0);
  });

  test('compacte-kennisbasis-rails/AC-9 een regelboek boven 40 KB zonder baseline-ingang: groen (meting, ADR 0065)', () => {
    const root = repo({ 'docs/framework.md': tekst(1000) });
    expect(ratchet(root, '--update').status).toBe(0);
    writeFileSync(path.join(root, 'docs/framework.md'), OVER);
    groen(root);
  });

  test('compacte-kennisbasis-rails/AC-9 groei van een regelboek boven 40 KB met 1 byte: groen (meting, ADR 0065)', () => {
    const root = metBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), tekst(40 * KB + 501));
    groen(root);
  });

  test('compacte-kennisbasis-rails/AC-9 krimp van een regelboek boven 40 KB met 1 byte: groen zonder baseline-update (ADR 0065)', () => {
    const root = metBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), tekst(40 * KB + 499));
    groen(root);
  });

  test('compacte-kennisbasis-rails/AC-9 krimp van een regelboek tot onder 40 KB: groen zonder baseline-update (ADR 0065)', () => {
    const root = metBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), tekst(1000));
    groen(root);
  });

  test('compacte-kennisbasis-rails/AC-9 krimp van een bestaande overschrijding van AGENTS.md zonder baseline-update: rood', () => {
    const root = metBaseline('AGENTS.md', AGENTS_OVER);
    writeFileSync(path.join(root, 'AGENTS.md'), tekst(9 * KB + 499, 50));
    expect(ratchet(root).status).toBe(1);
  });

  test('compacte-kennisbasis-rails/AC-9 een te ruime waarde in de baseline (de grootte van AGENTS.md opgehoogd): rood', () => {
    const root = metBaseline('AGENTS.md', AGENTS_OVER);
    const bestand = path.join(root, BASELINE);
    const ruim = readFileSync(bestand, 'utf8').replaceAll(String(9 * KB + 500), String(9 * KB + 5000));
    expect(ruim).not.toBe(readFileSync(bestand, 'utf8'));
    writeFileSync(bestand, ruim);
    expect(ratchet(root).status).toBe(1);
  });

  // Since ADR 0065 an ADR has no budget entry: a move to the archive leaves the baseline alone.
  test('compacte-kennisbasis-rails/AC-9 een ADR boven 6 KB verhuist byte-gelijk naar archief/: groen, geen baseline-ingang', () => {
    const groot = adrKop('0050') + tekst(7 * KB);
    const root = repo({ 'docs/adr/0050-groot.md': groot });
    expect(ratchet(root, '--update').status).toBe(0);
    const baseline = readFileSync(path.join(root, BASELINE), 'utf8');
    expect(baseline).not.toContain('docs:adr:0050:budget');
    mkdirSync(path.join(root, 'docs/adr/archief'), { recursive: true });
    execFileSync('git', ['mv', 'docs/adr/0050-groot.md', 'docs/adr/archief/0050-groot.md'], { cwd: root });
    const uitslag = ratchet(root);
    expect(uitslag.stderr).toBe('');
    expect(uitslag.status).toBe(0);
    expect(readFileSync(path.join(root, BASELINE), 'utf8')).toBe(baseline);
  });

  test('compacte-kennisbasis-rails/AC-9 een ADR boven 6 KB alleen in archief/, niet in de baseline: groen (ADR 0065)', () => {
    const root = repo({ 'docs/adr/0040-klein.md': `${adrKop('0040')}Kort.\n` });
    expect(ratchet(root, '--update').status).toBe(0);
    mkdirSync(path.join(root, 'docs/adr/archief'), { recursive: true });
    writeFileSync(path.join(root, 'docs/adr/archief/0050-groot.md'), adrKop('0050') + tekst(7 * KB));
    execFileSync('git', ['add', '-A'], { cwd: root });
    groen(root);
  });

  test('compacte-kennisbasis-rails/AC-9 binnen alle budgetten en een lege baseline: groen', () => {
    const root = repo({ 'docs/framework.md': tekst(1000), 'AGENTS.md': tekst(1000, 50) });
    expect(ratchet(root, '--update').status).toBe(0);
    const uitslag = ratchet(root);
    expect(uitslag.stderr).toBe('');
    expect(uitslag.status).toBe(0);
  });
});
