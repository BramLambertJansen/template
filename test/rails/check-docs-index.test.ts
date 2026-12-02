import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsKrimp, docsMeldingen, docsViolations } from '../../scripts/kit/check-docs.mjs';
import { maakRepo, RATCHET, ruimOp } from './schaduw-kit.ts';

// Spec gate-basis (docs/template/specs/gate-basis.md), AC-8 en AC-9: check-docs leest de getrackte bestanden met
// `git ls-files -z` en geeft bij een ongestagede delete een leesbare uitslag in plaats van een stacktrace. Tijdelijke
// git-repo's, geen mocks.
const dirs: string[] = [];
afterEach(() => {
  ruimOp();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}

function schrijf(dir: string, bestanden: Record<string, string>): void {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

/** Een repo met `bestanden` getrackt; de standaard `core.quotePath` staat expliciet aan. */
function repo(bestanden: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-docs-index-'));
  dirs.push(dir);
  schrijf(dir, { 'package.json': JSON.stringify({ scripts: {} }), ...bestanden });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'core.quotePath', 'true');
  git(dir, 'add', '-A');
  return dir;
}

const sleutels = (lijst: readonly { key: string }[]) => lijst.map(({ key }) => key);

describe('gate-basis/AC-8: een niet-ASCII-pad in de index', { timeout: 60_000 }, () => {
  const CAFE = 'docs/café.md';
  const bestanden = {
    [CAFE]: '# Café\n\nTekst.\n',
    'docs/a.md': '# A\n\nZie [het café](café.md).\n',
    'README.md': '# Readme\n\nZie [café](docs/café.md).\n',
    // Een pad in backticks in een agentinstructie telt als verwijzing: het moet in de lijst getrackte bestanden staan.
    'AGENTS.md': '# Agents\n\nZie `docs/café.md`.\n',
  };

  test('gate-basis/AC-8: een getrackt docs/café.md waarnaar een getrackt document linkt geeft geen dode link en geen ontbrekend pad', async () => {
    const dir = repo(bestanden);
    expect(git(dir, 'ls-files')).toContain('"docs/caf\\303\\251.md"');
    const violations = sleutels(await docsViolations(dir));
    expect(violations.filter((key) => key.includes(':link:') || key.includes(':pad:'))).toStrictEqual([]);
    expect(violations.filter((key) => key.includes('index-zonder-bestand'))).toStrictEqual([]);
    expect(violations.filter((key) => key.includes('café') || key.includes('\\303'))).toStrictEqual([]);
  });

  test('gate-basis/AC-8: docsMeldingen werkt met hetzelfde pad zonder fout', async () => {
    const dir = repo(bestanden);
    await expect(docsMeldingen(dir)).resolves.toBeInstanceOf(Array);
  });

  // Zonder `-z` citeert git `docs/café.md` als "docs/caf\\303\\251.md": het pad valt dan buiten alle regels, ook die van het
  // bestand zelf. Een dode link in het bestand moet dus gemeld worden (bewijs dat het gelezen wordt).
  test('gate-basis/AC-8: een dode link in docs/café.md zelf wordt gemeld (het bestand telt mee voor alle regels)', async () => {
    const dir = repo({ ...bestanden, [CAFE]: '# Café\n\nZie [weg](bestaat-niet.md).\n' });
    expect(sleutels(await docsViolations(dir))).toContain(`docs:${CAFE}:link:bestaat-niet.md`);
  });

  test('gate-basis/AC-8: een link naar een pad dat echt ontbreekt blijft een dode link (controle op het rode geval)', async () => {
    const dir = repo({ ...bestanden, 'docs/b.md': '# B\n\nZie [weg](bestaat-niet.md).\n' });
    const violations = sleutels(await docsViolations(dir));
    expect(violations).toContain('docs:docs/b.md:link:bestaat-niet.md');
    expect(violations.filter((key) => key.includes('café'))).toStrictEqual([]);
  });
});

describe('gate-basis/AC-9: een getrackt .md-bestand dat met rm is verwijderd', { timeout: 120_000 }, () => {
  const WEG = 'docs/notities.md';
  const PAD = `docs:index-zonder-bestand:${WEG}`;
  const TEKST = `${WEG} staat in de index maar niet op schijf; git rm ${WEG} (verwijderen) of git restore ${WEG} (terugzetten)`;

  /** Een template-repo met origin/main en `docs/notities.md` getrackt en gecommit, daarna met `rm` verwijderd. */
  function metVerwijderdeNotities(): string {
    const dir = maakRepo({ register: [], extraBestanden: { [WEG]: '# Notities\n\nTekst.\n' } });
    expect(git(dir, 'ls-files', WEG)).toBe(WEG);
    rmSync(path.join(dir, WEG));
    expect(git(dir, 'status', '--porcelain')).toBe(`D ${WEG}`);
    return dir;
  }

  test('gate-basis/AC-9: docsKrimp geeft precies één overtreding met de sleutel docs:index-zonder-bestand:<pad> en de strikte tekst', async () => {
    const dir = metVerwijderdeNotities();
    const krimp = await docsKrimp(dir);
    expect(krimp).toStrictEqual([{ key: PAD, message: TEKST }]);
  });

  test('gate-basis/AC-9: docsViolations en docsMeldingen slaan het pad over zonder fout', async () => {
    const dir = metVerwijderdeNotities();
    const violations = await docsViolations(dir);
    expect(sleutels(violations).filter((key) => key.includes(WEG))).toStrictEqual([]);
    const meldingen = await docsMeldingen(dir);
    expect(meldingen.filter((regel) => regel.includes(WEG))).toStrictEqual([]);
  });

  test('gate-basis/AC-9: pnpm ratchet eindigt niet in een exceptie en noemt het pad strikt, ook lokaal zonder GITHUB_ACTIONS', () => {
    const dir = metVerwijderdeNotities();
    const r = spawnSync(process.execPath, [RATCHET], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 100_000,
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });
    expect(r.stderr).toContain(`✗ check-docs (krimp): ${PAD}\n  ${TEKST}`);
    expect(r.stderr).not.toContain('ENOENT');
    expect(r.stderr).not.toContain('    at ');
    expect(r.status).toBe(1);
  });

  test('gate-basis/AC-9: na git rm (de index volgt de schijf) is er geen overtreding (controle op het rode geval)', async () => {
    const dir = metVerwijderdeNotities();
    git(dir, 'rm', '-q', '--cached', WEG);
    expect(sleutels(await docsKrimp(dir)).filter((key) => key.includes('index-zonder-bestand'))).toStrictEqual([]);
  });
});
