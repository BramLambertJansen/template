import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ROOT, laadModule } from '../scripts/nieuwe-app-kit.ts';

// Docs tests of spec nieuwe-app-script (AC-15 and AC-16, build step 1), written before the build: playbook, docs/app-naslag.md,
// .env.example and dev.mjs. No size limit: the size of the playbook is a measurement in `pnpm leespad` (ADR 0065 point 2,
// test/rails/leesbudget-playbook.test.ts). "Een template-update binnenhalen" stays unchanged in build step 1 (How it works, item 10).
const mod = await laadModule();

function lees(pad: string): string {
  const bestand = path.join(ROOT, pad);
  expect(existsSync(bestand), `${pad} exists`).toBe(true);
  return readFileSync(bestand, 'utf8');
}

/** The section from the heading up to the next heading of the same or a higher level; empty if the heading is missing. */
function sectie(tekst: string, kop: string): string {
  const niveau = /^#+/.exec(kop)?.[0].length ?? 1;
  const begin = tekst.split('\n').findIndex((regel) => regel === kop || regel.startsWith(`${kop} `));
  if (begin < 0) return '';
  const regels = tekst.split('\n').slice(begin + 1);
  const eind = regels.findIndex((regel) => new RegExp(`^#{1,${String(niveau)}} `).test(regel));
  return [kop, ...(eind < 0 ? regels : regels.slice(0, eind))].join('\n');
}

const playbook = lees('docs/nieuwe-app.md');
// CHANGED (plan §9 candidate 14): the playbook follows the starter; the steps for an app made from the template itself are on this page.
const oudeRoute = lees('docs/operations/template-app.md');
const naslag = (): string => lees('docs/app-naslag.md');

describe('nieuwe-app-script/AC-15: the playbook names the subcommands instead of the command blocks', () => {
  test('nieuwe-app-script/AC-15 5.1 names koppel and the result file, no longer the merge commands', () => {
    const tekst = sectie(oudeRoute, '### 5.1 Connecting'); // CHANGED (english-conversion-docs/AC-24): was '### 5.1 Koppelen'
    expect(tekst, '5.1 exists').not.toBe('');
    expect(tekst).toContain('nieuwe-app.mjs koppel');
    expect(tekst).toContain('.template/nieuwe-app-koppel.json');
    expect(tekst).not.toContain('git merge --allow-unrelated-histories');
    expect(tekst).not.toContain('git remote add template');
  });

  test('nieuwe-app-script/AC-15 7.1 names poorten (--env) and the result file, no longer cp or ss', () => {
    // CHANGED (english-conversion-docs/AC-24): was '### 7.1 Poorten en `.env.local`'
    const tekst = sectie(playbook, '### 7.1 Ports and `.env.local`');
    expect(tekst, '7.1 exists').not.toBe('');
    expect(tekst).toContain('nieuwe-app.mjs poorten');
    expect(tekst).toContain('--env');
    expect(tekst).toContain('.template/nieuwe-app-poorten.json');
    expect(tekst).not.toContain('cp -n .env.example');
    expect(tekst).not.toContain('ss -ltnH');
  });

  test('nieuwe-app-script/AC-15 phase 8 names db-bewijs and the result file, no longer the psql table', () => {
    const tekst = sectie(playbook, '## Fase 8 — Migraties en databasebewijs');
    expect(tekst, 'phase 8 exists').not.toBe('');
    expect(tekst).toContain('nieuwe-app.mjs db-bewijs');
    expect(tekst).toContain('.template/nieuwe-app-db-bewijs.json');
    expect(tekst).not.toContain('psql "$M"');
  });

  test('nieuwe-app-script/AC-15 the freshness rule is in the playbook: head equal to git rev-parse HEAD and time after the handover', () => {
    const begin = playbook.search(/^- \*\*Freshness\.\*\*/m); // CHANGED (english-conversion-docs/AC-24): was /versheid/i
    expect(begin, 'the playbook names the freshness rule').toBeGreaterThanOrEqual(0);
    const venster = playbook.slice(begin, begin + 1200);
    for (const woord of ['`head`', 'git rev-parse HEAD', '`tijd`', 'SETUP-PROGRESS.md'])
      expect(venster, `the freshness rule names ${woord}`).toContain(woord);
  });

  test('nieuwe-app-script/AC-15 the Node rule is in the playbook, also in the exception of "You install no toolchain"', () => {
    expect(playbook).toContain('mise exec node@');
    expect(playbook).toContain('mise.toml');
    // CHANGED (english-conversion-docs/AC-24): was /^- \*\*Jij installeert geen toolchain…/m
    const regel = /^- \*\*You install no toolchain[\s\S]*?(?=^- \*\*)/m.exec(playbook)?.[0] ?? '';
    expect(regel, 'the hard rule exists').not.toBe('');
    // CHANGED (plan §9 candidate 14): the playbook follows the starter; the app does not hold the scripts.
    expect(regel).toContain('~/setup/nieuwe-app.mjs');
    expect(regel).not.toContain('app-init.mjs');
  });

  test('nieuwe-app-script/AC-15 the Windows call via wsl.exe -d <distro> -- bash -lc "cd ~/… && …nieuwe-app.mjs…" is in it', () => {
    expect(playbook).toMatch(/wsl\.exe -d <distro> -- bash -lc "cd ~\/[^"\n]*nieuwe-app\.mjs[^"\n]*"/);
  });

  test('nieuwe-app-script/AC-15 the hard rule about .env.local names poorten --env and no longer cp or "does not name them"', () => {
    const regel = /^- \*\*`\.env\.local`[\s\S]*?(?=^- \*\*)/m.exec(playbook)?.[0] ?? '';
    expect(regel, 'the hard rule about .env.local exists').not.toBe('');
    expect(regel).toContain('node ~/setup/nieuwe-app.mjs poorten --env'); // CHANGED (plan §9 candidate 14): the app does not hold the script
    expect(regel).not.toContain('`cp`');
    expect(playbook).not.toContain('noemt ze niet');
    expect(playbook).not.toContain('does not name them'); // CHANGED (english-conversion-docs/AC-24): English equivalent
  });

  test('nieuwe-app-script/AC-15 guidance, handovers, progress file, error table and the template update stay', () => {
    for (const kop of [
      // CHANGED (english-conversion-docs/AC-24): the first two were '## Begeleiding: ook voor wie niet technisch is' and
      // '## Voortgangsbestand — lees dit eerst, elke keer'; the other three stay Dutch (fenced template and D14).
      '## Guidance: also for non-technical users',
      '## Progress file — read this first, every time',
      '## Notities voor de overdracht',
      '## Een template-update binnenhalen',
      '## Fout → oorzaak',
    ])
      expect(playbook, kop).toContain(`\n${kop}\n`);
    expect(sectie(oudeRoute, '## Een template-update binnenhalen').length, 'the section has not been emptied').toBeGreaterThan(2000);
  });

  test('nieuwe-app-script/AC-15 the reference headings are in docs/app-naslag.md and the page of the old route points there', () => {
    const doel = naslag();
    // CHANGED (english-conversion-docs/AC-22): docs/app-naslag.md carries the English headings; AC text holds.
    // CHANGED (english-conversion-docs/AC-24): the playbook's pointer heading is the same English heading; the Dutch
    // fallback is gone and the Dutch heading may not come back in either file; AC text holds.
    const paren: [string, string][] = [
      ['## Reference: daily work', '## Naslag: dagelijks werken'],
      ["## The app's own agent instructions", '## Eigen agentinstructies van de app'],
      ['## A protected path of your own', '## Een eigen beschermd pad'],
    ];
    // CHANGED (plan §9 candidate 14): the playbook follows the starter; docs/app-naslag.md serves the old route, so its page points there, in its
    // opening, and the playbook has no pointer headings left.
    const opening = oudeRoute.slice(0, oudeRoute.indexOf('\n## '));
    expect(opening, 'the page of the old route points to the reference').toContain('](../app-naslag.md)');
    for (const [kop, nlKop] of paren) {
      expect(sectie(doel, kop).length, `${kop} is in docs/app-naslag.md with content`).toBeGreaterThan(300); // CHANGED (english-conversion-docs/AC-22): AC-tekst klopt
      expect(sectie(doel, nlKop), `${nlKop} is no longer a heading in docs/app-naslag.md`).toBe(''); // CHANGED (english-conversion-docs/AC-22)
      expect(sectie(playbook, kop), `${kop} is no longer a heading in the playbook`).toBe('');
      expect(sectie(playbook, nlKop), `${nlKop} is no longer a heading in the playbook`).toBe('');
    }
  });

  // Build step 2 (repo-instellingen, the 6.2 sentence of AC-15 and How it works, item 10).
  test('nieuwe-app-script/AC-15 6.2 names repo-instellingen, --controleer and the result file, no longer the command blocks', () => {
    const tekst = sectie(oudeRoute, '### 6.2 Repo settings'); // CHANGED (english-conversion-docs/AC-24): was '### 6.2 Repo-instellingen'
    expect(tekst, '6.2 exists').not.toBe('');
    expect(tekst).toContain('nieuwe-app.mjs repo-instellingen');
    expect(tekst).toContain('--controleer');
    expect(tekst).toContain('.template/nieuwe-app-repo-instellingen.json');
    expect(tekst).not.toContain('gh repo edit "$R" --enable-merge-commit');
    expect(tekst).not.toContain('gh api -X PUT "repos/$R/actions/permissions');
  });

  test('nieuwe-app-script/AC-15 6.2 names --controleer as the check of ruleset and settings', () => {
    const tekst = sectie(oudeRoute, '### 6.2 Repo settings'); // CHANGED (english-conversion-docs/AC-24): was '### 6.2 Repo-instellingen'
    expect(tekst).toMatch(/repo-instellingen --repo \S+[^\n]*--controleer/);
    const i = tekst.indexOf('--controleer');
    expect(tekst.slice(Math.max(0, i - 400), i + 400), 'the check names the ruleset').toContain('ruleset');
    expect(tekst).toContain('scripts/github-ruleset.sh');
  });

  test('nieuwe-app-script/AC-15 the sentence that nothing checks whether the ruleset stays is gone', () => {
    expect(playbook).not.toContain('Of de ruleset blijft staan, controleert niets');
    expect(playbook).not.toContain('Nothing checks whether the ruleset stays'); // CHANGED (english-conversion-docs/AC-24): English equivalent
  });
});

describe('nieuwe-app-script/AC-16: .env.example and the ports of the script', () => {
  const voorbeeld = lees('.env.example');
  const waarde = (sleutel: string): string | undefined => new RegExp(`^${sleutel}=(.*)$`, 'm').exec(voorbeeld)?.[1];

  test('nieuwe-app-script/AC-16 .env.example has API_PORT=8787 and WEB_PORT=5173', () => {
    expect(waarde('API_PORT')).toBe('8787');
    expect(waarde('WEB_PORT')).toBe('5173');
  });

  test('nieuwe-app-script/AC-16 the header line names poorten --env as the source of .env.local and no longer that pnpm dev writes .env.local', () => {
    const kop = voorbeeld
      .split('\n')
      .slice(0, 6)
      .filter((regel) => regel.startsWith('#'))
      .join('\n');
    expect(kop).toContain('node scripts/kit/nieuwe-app.mjs poorten --env');
    expect(kop).not.toContain('pnpm dev schrijft');
  });

  test('nieuwe-app-script/AC-16 the header line and scripts/dev.mjs are consistent: pnpm dev is in the header line exactly when dev.mjs still copies .env.local', () => {
    const kop = voorbeeld
      .split('\n')
      .filter((regel) => regel.startsWith('#'))
      .slice(0, 3)
      .join('\n');
    const dev = readFileSync(path.join(ROOT, 'scripts/dev.mjs'), 'utf8');
    const kopieertNog = dev.includes('copyFileSync');
    expect(kop.includes('pnpm dev'), 'the header line names pnpm dev when dev.mjs still copies, otherwise not').toBe(kopieertNog);
  });

  test('nieuwe-app-script/AC-16 the five default ports and the keys of How it works item 6 in the script equal .env.example', () => {
    expect(mod.bestaat, 'scripts/kit/nieuwe-app.mjs exists').toBe(true);
    const p = mod.STANDAARD_POORTEN;
    expect([p.pg, p.mailUi, p.smtp, p.api, p.web]).toStrictEqual([54322, 54324, 54325, 8787, 5173]);
    expect([waarde('PG_PORT'), waarde('MAIL_UI_PORT'), waarde('SMTP_PORT'), waarde('API_PORT'), waarde('WEB_PORT')]).toStrictEqual(
      [p.pg, p.mailUi, p.smtp, p.api, p.web].map(String),
    );
    for (const sleutel of mod.ENV_SLEUTELS) expect(waarde(sleutel), `${sleutel} is in .env.example`).toBeDefined();
    expect(mod.ENV_SLEUTELS).toStrictEqual([
      'PG_PORT',
      'MAIL_UI_PORT',
      'SMTP_PORT',
      'API_PORT',
      'WEB_PORT',
      'DATABASE_URL',
      'AUTH_DATABASE_URL',
      'JOBS_DATABASE_URL',
      'MIGRATOR_DATABASE_URL',
      'SMTP_URL',
      'APP_ORIGIN',
      'AUTH_BASE_URL',
    ]);
    for (const sleutel of ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL'])
      expect(waarde(sleutel), sleutel).toContain(`:${String(p.pg)}/`);
    expect(waarde('SMTP_URL')).toContain(`:${String(p.smtp)}`);
    expect(waarde('APP_ORIGIN')).toBe(`http://localhost:${String(p.web)}`);
    expect(waarde('AUTH_BASE_URL')).toBe(`http://localhost:${String(p.web)}`);
  });
});
