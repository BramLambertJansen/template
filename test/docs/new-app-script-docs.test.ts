import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ROOT, loadModule } from '../scripts/new-app-kit.ts';

// Docs tests of spec nieuwe-app-script (AC-15 and AC-16, build step 1), written before the build: playbook, docs/app-naslag.md,
// .env.example and dev.mjs. No size limit: the size of the playbook is a measurement in `pnpm leespad` (ADR 0065 point 2,
// test/rails/reading-budget-playbook.test.ts). "Een template-update binnenhalen" stays unchanged in build step 1 (How it works, item 10).
const mod = await loadModule();

function read(filePath: string): string {
  const file = path.join(ROOT, filePath);
  expect(existsSync(file), `${filePath} exists`).toBe(true);
  return readFileSync(file, 'utf8');
}

/** The section from the heading up to the next heading of the same or a higher level; empty if the heading is missing. */
function section(text: string, heading: string): string {
  const level = /^#+/.exec(heading)?.[0].length ?? 1;
  const begin = text.split('\n').findIndex((line) => line === heading || line.startsWith(`${heading} `));
  if (begin < 0) return '';
  const lines = text.split('\n').slice(begin + 1);
  const end = lines.findIndex((line) => new RegExp(`^#{1,${String(level)}} `).test(line));
  return [heading, ...(end < 0 ? lines : lines.slice(0, end))].join('\n');
}

const playbook = read('docs/nieuwe-app.md');
const reference = (): string => read('docs/app-naslag.md');

// CHANGED (old-app-route-removed, ADR 0133): the cases on 5.1 and 6.2 of docs/operations/template-app.md left with
// koppel, repo-instellingen and that page.
describe('nieuwe-app-script/AC-15: the playbook names the subcommands instead of the command blocks', () => {
  test('nieuwe-app-script/AC-15 7.1 names poorten (--env) and the result file, no longer cp or ss', () => {
    // CHANGED (english-conversion-docs/AC-24): was '### 7.1 Poorten en `.env.local`'
    const text = section(playbook, '### 7.1 Ports and `.env.local`');
    expect(text, '7.1 exists').not.toBe('');
    expect(text).toContain('nieuwe-app.mjs poorten');
    expect(text).toContain('--env');
    expect(text).toContain('.template/nieuwe-app-poorten.json');
    expect(text).not.toContain('cp -n .env.example');
    expect(text).not.toContain('ss -ltnH');
  });

  test('nieuwe-app-script/AC-15 phase 8 names db-bewijs and the result file, no longer the psql table', () => {
    const text = section(playbook, '## Fase 8 — Migraties en databasebewijs');
    expect(text, 'phase 8 exists').not.toBe('');
    expect(text).toContain('nieuwe-app.mjs db-bewijs');
    expect(text).toContain('.template/nieuwe-app-db-bewijs.json');
    expect(text).not.toContain('psql "$M"');
  });

  test('nieuwe-app-script/AC-15 the freshness rule is in the playbook: head equal to git rev-parse HEAD and time after the handover', () => {
    const begin = playbook.search(/^- \*\*Freshness\.\*\*/m); // CHANGED (english-conversion-docs/AC-24): was /versheid/i
    expect(begin, 'the playbook names the freshness rule').toBeGreaterThanOrEqual(0);
    const window = playbook.slice(begin, begin + 1200);
    for (const word of ['`head`', 'git rev-parse HEAD', '`tijd`', 'SETUP-PROGRESS.md'])
      expect(window, `the freshness rule names ${word}`).toContain(word);
  });

  test('nieuwe-app-script/AC-15 the Node rule is in the playbook, also in the exception of "You install no toolchain"', () => {
    expect(playbook).toContain('mise exec node@');
    expect(playbook).toContain('mise.toml');
    // CHANGED (english-conversion-docs/AC-24): was /^- \*\*Jij installeert geen toolchain…/m
    const line = /^- \*\*You install no toolchain[\s\S]*?(?=^- \*\*)/m.exec(playbook)?.[0] ?? '';
    expect(line, 'the hard rule exists').not.toBe('');
    // CHANGED (plan §9 candidate 14): the playbook follows the starter; the app does not hold the scripts.
    expect(line).toContain('~/setup/nieuwe-app.mjs');
    expect(line).not.toContain('app-init.mjs');
  });

  test('nieuwe-app-script/AC-15 the Windows call via wsl.exe -d <distro> -- bash -lc "cd ~/… && …nieuwe-app.mjs…" is in it', () => {
    expect(playbook).toMatch(/wsl\.exe -d <distro> -- bash -lc "cd ~\/[^"\n]*nieuwe-app\.mjs[^"\n]*"/);
  });

  test('nieuwe-app-script/AC-15 the hard rule about .env.local names poorten --env and no longer cp or "does not name them"', () => {
    const line = /^- \*\*`\.env\.local`[\s\S]*?(?=^- \*\*)/m.exec(playbook)?.[0] ?? '';
    expect(line, 'the hard rule about .env.local exists').not.toBe('');
    expect(line).toContain('node ~/setup/nieuwe-app.mjs poorten --env'); // CHANGED (plan §9 candidate 14): the app does not hold the script
    expect(line).not.toContain('`cp`');
    expect(playbook).not.toContain('noemt ze niet');
    expect(playbook).not.toContain('does not name them'); // CHANGED (english-conversion-docs/AC-24): English equivalent
  });

  test('nieuwe-app-script/AC-15 guidance, handovers, progress file, error table and the template update stay', () => {
    for (const heading of [
      // CHANGED (english-conversion-docs/AC-24): the first two were '## Begeleiding: ook voor wie niet technisch is' and
      // '## Voortgangsbestand — lees dit eerst, elke keer'; the other three stay Dutch (fenced template and D14).
      '## Guidance: also for non-technical users',
      '## Progress file — read this first, every time',
      '## Notities voor de overdracht',
      '## Een template-update binnenhalen',
      '## Fout → oorzaak',
    ])
      expect(playbook, heading).toContain(`\n${heading}\n`);
  });

  // CHANGED (old-app-route-removed, ADR 0133): the page of the old route that pointed here is gone.
  test('nieuwe-app-script/AC-15 the reference headings are in docs/app-naslag.md and no longer in the playbook', () => {
    const target = reference();
    // CHANGED (english-conversion-docs/AC-22): docs/app-naslag.md carries the English headings; AC text holds.
    // CHANGED (english-conversion-docs/AC-24): the playbook's pointer heading is the same English heading; the Dutch
    // fallback is gone and the Dutch heading may not come back in either file; AC text holds.
    const paren: [string, string][] = [
      ['## Reference: daily work', '## Naslag: dagelijks werken'],
      ['## A protected path of your own', '## Een eigen beschermd pad'],
    ];
    // CHANGED (old-app-route-removed, ADR 0133): this section described what `app:init` wrote; it may not come back.
    for (const gone of ["## The app's own agent instructions", '## Eigen agentinstructies van de app'])
      for (const text of [target, playbook]) expect(section(text, gone), `${gone} is gone`).toBe('');
    // CHANGED (plan §9 candidate 14): the playbook follows the starter and has no pointer headings left.
    for (const [heading, nlHeading] of paren) {
      expect(section(target, heading).length, `${heading} is in docs/app-naslag.md with content`).toBeGreaterThan(300); // CHANGED (english-conversion-docs/AC-22, AC text holds): AC-tekst klopt
      expect(section(target, nlHeading), `${nlHeading} is no longer a heading in docs/app-naslag.md`).toBe(''); // CHANGED (english-conversion-docs/AC-22, AC text holds)
      expect(section(playbook, heading), `${heading} is no longer a heading in the playbook`).toBe('');
      expect(section(playbook, nlHeading), `${nlHeading} is no longer a heading in the playbook`).toBe('');
    }
  });

  // CHANGED (old-app-route-removed, ADR 0133): the check is `ruleset-controle.mjs`, documented in docs/app-naslag.md;
  // was `repo-instellingen --controleer` in 6.2 of the removed page.
  test('nieuwe-app-script/AC-15 the reference names ruleset-controle.mjs as the check of ruleset and settings', () => {
    const text = section(reference(), '## Ruleset and repo settings');
    expect(text).toContain('node scripts/kit/ruleset-controle.mjs');
    expect(text).toContain('scripts/github-ruleset.sh');
  });

  test('nieuwe-app-script/AC-15 the sentence that nothing checks whether the ruleset stays is gone', () => {
    expect(playbook).not.toContain('Of de ruleset blijft staan, controleert niets');
    expect(playbook).not.toContain('Nothing checks whether the ruleset stays'); // CHANGED (english-conversion-docs/AC-24): English equivalent
  });
});

describe('nieuwe-app-script/AC-16: .env.example and the ports of the script', () => {
  const example = read('.env.example');
  const value = (key: string): string | undefined => new RegExp(`^${key}=(.*)$`, 'm').exec(example)?.[1];

  test('nieuwe-app-script/AC-16 .env.example has API_PORT=8787 and WEB_PORT=5173', () => {
    expect(value('API_PORT')).toBe('8787');
    expect(value('WEB_PORT')).toBe('5173');
  });

  test('nieuwe-app-script/AC-16 the header line names poorten --env as the source of .env.local and no longer that pnpm dev writes .env.local', () => {
    const heading = example
      .split('\n')
      .slice(0, 6)
      .filter((line) => line.startsWith('#'))
      .join('\n');
    expect(heading).toContain('node scripts/kit/nieuwe-app.mjs poorten --env');
    expect(heading).not.toContain('pnpm dev schrijft');
  });

  test('nieuwe-app-script/AC-16 the header line and scripts/dev.mjs are consistent: pnpm dev is in the header line exactly when dev.mjs still copies .env.local', () => {
    const heading = example
      .split('\n')
      .filter((line) => line.startsWith('#'))
      .slice(0, 3)
      .join('\n');
    const dev = readFileSync(path.join(ROOT, 'scripts/dev.mjs'), 'utf8');
    const stillCopies = dev.includes('copyFileSync');
    expect(heading.includes('pnpm dev'), 'the header line names pnpm dev when dev.mjs still copies, otherwise not').toBe(stillCopies);
  });

  test('nieuwe-app-script/AC-16 the five default ports and the keys of How it works item 6 in the script equal .env.example', () => {
    expect(mod.exists, 'scripts/kit/nieuwe-app.mjs exists').toBe(true);
    const p = mod.DEFAULT_PORTS;
    expect([p.pg, p.mailUi, p.smtp, p.api, p.web]).toStrictEqual([54322, 54324, 54325, 8787, 5173]);
    expect([value('PG_PORT'), value('MAIL_UI_PORT'), value('SMTP_PORT'), value('API_PORT'), value('WEB_PORT')]).toStrictEqual(
      [p.pg, p.mailUi, p.smtp, p.api, p.web].map(String),
    );
    for (const key of mod.ENV_KEYS) expect(value(key), `${key} is in .env.example`).toBeDefined();
    expect(mod.ENV_KEYS).toStrictEqual([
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
    for (const key of ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL'])
      expect(value(key), key).toContain(`:${String(p.pg)}/`);
    expect(value('SMTP_URL')).toContain(`:${String(p.smtp)}`);
    expect(value('APP_ORIGIN')).toBe(`http://localhost:${String(p.web)}`);
    expect(value('AUTH_BASE_URL')).toBe(`http://localhost:${String(p.web)}`);
  });
});
