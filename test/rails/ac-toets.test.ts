import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { acItems, acToetsUitGit, geldigeToets } from '../../scripts/kit/ac-toets.mjs';

// Spec ac-toets (docs/template/specs/ac-toets.md), tests before the build. Expected exports of
// scripts/kit/ac-toets.mjs:
// - acItems(tekst, eigen): { id, regel, tekst }[] — the AC items of the own namespace, text normalized.
// - geldigeToets(tekst): boolean — at least one `Toets:` with a test path in backticks.
// - acToetsUitGit(root): Violation[] — strict channel; key `docs:ac-toets:<bestand>:<regel>:<AC-n>`.
// CHANGED (gate-basis/AC-5): `inCi` and `acToetsMeldingen` are withdrawn; without a base the result is always red
// (locally and in CI); the WP13 calls `acToetsUitGit(dir, false)` are `acToetsUitGit(dir)`, the AC-7 expectations (with
// a base) are unchanged.
const root = path.resolve(import.meta.dirname, '../..');
const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function schrijf(dir: string, bestanden: Record<string, string>) {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

const SPEC = 'docs/template/specs/x.md';
const ADR = 'docs/template/adr/0100-proces.md';

function spec(acs: string, status = 'voorstel'): string {
  return `---\nstatus: ${status}\nnamespace: x\n---\n\n# X\n\n## Acceptatiecriteria\n\n${acs}\n\n## Testplan\n`;
}

/** A repo with `basis` committed as origin/main and then `head` in the worktree (tracked, not committed). */
function repo(basis: Record<string, string>, head: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-toets-'));
  dirs.push(dir);
  schrijf(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    [ADR]: '# 0100 — Proces\n\nStatus: geaccepteerd\n',
    ...basis,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  schrijf(dir, head);
  git(dir, 'add', '-A');
  return dir;
}

function sleutels(dir: string): string[] {
  return acToetsUitGit(dir).map((violation) => violation.key);
}

const GELDIG = 'Toets: `test/rails/x.test.ts`';

describe('ac-toets: the pure parts', () => {
  test('ac-toets/AC-1: geldigeToets recognizes a test path and refuses a placeholder, command, directory and non-test path', () => {
    const goed = [
      GELDIG,
      'Toets: `test/rails/x.test.ts` (nieuw)',
      'text. Toets: `src/x.test.tsx`',
      'Toets: `e2e/accounts.spec.ts`',
      'Toets: `db/tests/rls.sql`',
      'first Toets: `<testbestand>` and then Toets: `test/x.test.ts`',
      'without a valid `Toets:` it is red. Toets: `test/rails/x.test.ts`',
    ];
    const fout = [
      'no field',
      'Toets: test/x.test.ts',
      'Toets: ``',
      'Toets: `<testbestand>`',
      'Toets: `test/<pad>.test.ts`',
      'Toets: `pnpm test:unit`',
      'Toets: `test/`',
      'Toets: `e2e/`',
      'Toets: `src/x.ts`',
      'names `Toets:` as code',
    ];
    expect(goed.filter((tekst) => !geldigeToets(tekst))).toEqual([]);
    expect(fout.filter((tekst) => geldigeToets(tekst))).toEqual([]);
  });

  test('ac-toets/AC-2: acItems reads the whole item with continuation lines and normalizes whitespace and markers', () => {
    const tekst = [
      '- **x/AC-1** — First line',
      '  second line with `src/a.ts` (vervallen).',
      '- **x/AC-2** — Loose.',
      '',
      '- **andere/AC-3** — Cross-reference.',
      '  - **x/AC-4** — indented does not count as an item',
    ].join('\n');
    const items = acItems(tekst, new Set(['x']));
    expect(items.map((item) => item.id)).toEqual(['AC-1', 'AC-2']);
    expect(items[0]?.regel).toBe(1);
    expect(items[0]?.tekst).toBe('- **x/AC-1** — First line second line with `src/a.ts`.');
    expect(acItems('- **x/AC-1** — First\r\n  line  `a` (nieuw)', new Set(['x']))[0]?.tekst).toBe(
      '- **x/AC-1** — First line `a`',
    );
  });
});

describe('ac-toets: against the merge-base', { timeout: 60_000 }, () => {
  test('ac-toets/AC-1: a new AC without a valid Toets is red, with a valid one it is not', () => {
    const basis = { [SPEC]: spec('- **x/AC-1** — Old.') };
    const zonder = repo(basis, { [SPEC]: spec('- **x/AC-1** — Old.\n- **x/AC-2** — New, Toets: `pnpm test:unit`.') });
    expect(sleutels(zonder)).toEqual([`docs:ac-toets:${SPEC}:11:AC-2`]);
    expect(acToetsUitGit(zonder)[0]?.message).toContain(`${SPEC}:11: AC-2`);
    expect(acToetsUitGit(zonder)[0]?.message).toContain('Test:');
    const met = repo(basis, { [SPEC]: spec(`- **x/AC-1** — Old.\n- **x/AC-2** — New. ${GELDIG} (nieuw)`) });
    expect(sleutels(met)).toEqual([]);
  });

  test('ac-toets/AC-2: an unchanged AC without Toets is green, also with other whitespace or a marker', () => {
    const oud = '- **x/AC-1** — Reads `src/a.ts` and writes.';
    const herschikt = '- **x/AC-1** — Reads `src/a.ts`\n  (vervallen) and   writes.';
    const voorbeeld = '- **x/AC-1** — Reads `src/a.ts` (voorbeeld) and writes.';
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(voorbeeld) }))).toEqual([]);
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(herschikt) }))).toEqual([]);
    const anders = '- **x/AC-1** — Reads `src/a.ts` and deletes.';
    expect(sleutels(repo({ [SPEC]: spec(oud) }, { [SPEC]: spec(anders) }))).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-3: a new spec counts every AC as new; a renamed spec compares with the old file', () => {
    const nieuw = repo({}, { [SPEC]: spec('- **x/AC-1** — One.\n- **x/AC-2** — Two.') });
    expect(sleutels(nieuw)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`, `docs:ac-toets:${SPEC}:11:AC-2`]);
    const inhoud = spec('- **x/AC-1** — One with enough text to count as a rename.\n- **x/AC-2** — Two.');
    const dir = repo({ 'docs/template/specs/oud.md': inhoud });
    git(dir, 'mv', 'docs/template/specs/oud.md', SPEC);
    expect(sleutels(dir)).toEqual([]);
  });

  test('ac-toets/AC-4: a withdrawn AC, a withdrawn spec and templates do not count; an unknown ADR does', () => {
    const vervallen = '- **x/AC-1** — Vervallen door ADR 0100 (process). Was: something.';
    expect(sleutels(repo({}, { [SPEC]: spec(vervallen) }))).toEqual([]);
    expect(sleutels(repo({}, { [SPEC]: spec('- **x/AC-1** — New.', 'vervallen') }))).toEqual([]);
    const sjablonen = {
      'docs/specs/_template.md': spec('- **x/AC-1** — New.'),
      'docs/template/specs/archief/x.md': spec('- **x/AC-1** — New.'),
      'docs/notities.md': spec('- **x/AC-1** — New.'),
    };
    expect(sleutels(repo({}, sjablonen))).toEqual([]);
    const onbekend = '- **x/AC-1** — Vervallen door ADR 9999 (process). Was: something.';
    expect(sleutels(repo({}, { [SPEC]: spec(onbekend) }))).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-1: an untracked spec counts only after git add', () => {
    const dir = repo({});
    schrijf(dir, { [SPEC]: spec('- **x/AC-1** — New.') });
    expect(sleutels(dir)).toEqual([]);
    git(dir, 'add', SPEC);
    expect(sleutels(dir)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  // CHANGED (gate-basis/AC-5): without a base ac-toets is red, locally and in CI, with the key docs:ac-toets:geen-basis
  // and the text from gate-basis (Reuse and UX) after `ac-toets: `; there is no "let op" message and no inCi argument
  // any more.
  test('ac-toets/AC-5: without a base ac-toets is red, locally and in CI, and with a readable base it is not', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ac-toets-'));
    dirs.push(dir);
    schrijf(dir, { [SPEC]: spec('- **x/AC-1** — New.') });
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'without origin');
    for (const ci of ['', 'true']) {
      vi.stubEnv('GITHUB_ACTIONS', ci);
      expect(sleutels(dir)).toEqual(['docs:ac-toets:geen-basis']);
      expect(acToetsUitGit(dir)[0]?.message).toMatch(
        /^ac-toets: no base: origin\/main is missing or has no merge-base with HEAD; fetch it with git fetch origin main \(in CI: fetch-depth: 0\)/,
      );
    }
    vi.unstubAllEnvs();
    expect(sleutels(repo({}))).toEqual([]);
  });
});

function ratchet(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}

describe('ac-toets: in the ratchet', { timeout: 60_000 }, () => {
  test('ac-toets/AC-6: strictly red, also after ratchet --update, and the baseline does not get the key', () => {
    const dir = repo({}, { [SPEC]: spec('- **x/AC-1** — New without a field.') });
    expect(ratchet(dir, '--update').status).toBe(0);
    const r = ratchet(dir);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`docs:ac-toets:${SPEC}:10:AC-1`);
    expect(r.stderr).toContain('Never goes into');
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).not.toContain('docs:ac-toets:');
  });

  test('ac-toets/AC-6: run on its own the module gives no silent green', () => {
    const r = spawnSync(process.execPath, ['scripts/kit/ac-toets.mjs'], { cwd: root, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('pnpm ratchet');
  });
});

// AC-7 and AC-8: the `Toets:` paths of a built AC (a test file names `x/AC-n`) that is new, changed or just built.
// Keys: `docs:ac-toets:<bestand>:<AC-n>:nieuw|bestaat-niet|noemt-niet:<pad>`.
const T_X = 'test/rails/x.test.ts';
const T_Y = 'test/rails/y.test.ts';
const T_WEG = 'test/rails/weg.test.ts';
const noemt = (...ids: string[]) => ids.map((id) => `test('${id}: does something', () => {});`).join('\n') + '\n';
const item = (ac: string, toets: string) => `- **x/AC-${ac}** — Does something. ${toets}`;
const ACTOETS = /:(?:nieuw|bestaat-niet|noemt-niet):/;

/** The AC-1 keys: everything except the test-path keys of AC-7. */
function zonderPaden(dir: string): string[] {
  return sleutels(dir).filter((key) => !ACTOETS.test(key));
}

function paden(dir: string): string[] {
  return acToetsUitGit(dir)
    .map((violation) => violation.key)
    .filter((key) => ACTOETS.test(key));
}

describe('ac-toets: the test paths of a built AC', { timeout: 60_000 }, () => {
  /** A new item `AC-1` with `toets` in a repo where `testbestanden` are in the worktree and x/AC-1 is built. */
  function gebouwd(toets: string, testbestanden: Record<string, string> = {}, status = 'voorstel'): string {
    return repo({}, { [SPEC]: spec(item('1', toets), status), [T_X]: noemt('x/AC-1'), ...testbestanden });
  }

  test('ac-toets/AC-7: (nieuw) after the path of a built AC is red with key :nieuw:<pad>, with file, AC and path in the message', () => {
    const dir = gebouwd(`Toets: \`${T_X}\` (nieuw)`);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
    const melding = acToetsUitGit(dir).find((violation) => ACTOETS.test(violation.key))?.message ?? '';
    for (const woord of [SPEC, 'AC-1', T_X]) expect(melding).toContain(woord);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test.each([
    ['nieuw', `Toets: \`${T_X}\` (nieuw)`, T_X],
    ['bestaat-niet', `Toets: \`${T_WEG}\``, T_WEG],
    ['noemt-niet', `Toets: \`${T_Y}\``, T_Y],
  ])('ac-toets/AC-7: the message of :%s: says that a test names the AC, not that it is built', (fout, toets, pad) => {
    const dir = gebouwd(toets, { [T_Y]: noemt('x/AC-2') });
    const sleutel = `docs:ac-toets:${SPEC}:AC-1:${fout}:${pad}`;
    const melding = acToetsUitGit(dir).find((violation) => violation.key === sleutel)?.message ?? '';
    const begin = `${SPEC}: AC-1 is named by a test, but the Test: path \`${pad}\` `;
    expect(melding.slice(0, begin.length)).toBe(begin);
  });

  test('ac-toets/AC-7: a marker on a new line (at most one line break) also counts as (nieuw)', () => {
    expect(paden(gebouwd(`Toets: \`${T_X}\`\n  (nieuw)`))).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });

  test('ac-toets/AC-7: a path that does not exist is red with key :bestaat-niet:<pad>, also without (nieuw)', () => {
    const dir = gebouwd(`Toets: \`${T_WEG}\``);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
    const melding = acToetsUitGit(dir).find((violation) => ACTOETS.test(violation.key))?.message ?? '';
    for (const woord of [SPEC, 'AC-1', T_WEG]) expect(melding).toContain(woord);
  });

  test('ac-toets/AC-7: an untracked file counts as not existing', () => {
    const dir = gebouwd(`Toets: \`${T_Y}\``);
    schrijf(dir, { [T_Y]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: an existing path that does not name the id while another test file does is red with :noemt-niet:<pad>', () => {
    const dir = gebouwd(`Toets: \`${T_Y}\``, { [T_Y]: noemt('x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: the id counts as a whole word, so x/AC-10 or another prefix is no x/AC-1', () => {
    for (const inhoud of [noemt('x/AC-10'), noemt('mijn/x/AC-1'), noemt('y/AC-1')]) {
      expect(paden(gebouwd(`Toets: \`${T_Y}\``, { [T_Y]: inhoud }))).toEqual([
        `docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`,
      ]);
    }
  });

  test('ac-toets/AC-7: a path that names the id as <namespace>/AC-n or <bestandsnaam>/AC-n is green', () => {
    const inhoud = `docs/template/specs/naam.md\n${noemt('xn/AC-1')}`;
    const basis = (ac: string) =>
      `---\nstatus: voorstel\nnamespace: xn\n---\n\n# X\n\n## Acceptatiecriteria\n\n${ac}\n`;
    const nieuw = 'docs/template/specs/naam.md';
    const dir = repo({}, { [nieuw]: basis(`- **xn/AC-1** — Does something. Toets: \`${T_Y}\``), [T_Y]: inhoud });
    expect(paden(dir)).toEqual([]);
    const viaNaam = repo(
      {},
      { [nieuw]: basis(`- **naam/AC-1** — Does something. Toets: \`${T_Y}\``), [T_Y]: noemt('naam/AC-1') },
    );
    expect(paden(viaNaam)).toEqual([]);
    const fout = repo(
      {},
      {
        [nieuw]: basis(`- **xn/AC-1** — Does something. Toets: \`${T_Y}\``),
        [T_Y]: noemt('naam/AC-2'),
        [T_X]: noemt('xn/AC-1'),
      },
    );
    expect(paden(fout)).toEqual([`docs:ac-toets:${nieuw}:AC-1:noemt-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: a good path with the id, without (nieuw), is green', () => {
    expect(paden(gebouwd(`Toets: \`${T_X}\``))).toEqual([]);
  });

  test('ac-toets/AC-7: a path directly followed by (vervallen) or (voorbeeld) is skipped, also across a line break', () => {
    const toets = [
      `Toets: \`${T_X}\``,
      `Toets: \`${T_WEG}\` (vervallen)`,
      `Toets: \`${T_WEG}\`\n  (voorbeeld)`,
      `Toets: \`${T_Y}\` (vervallen)`,
    ].join(' and ');
    expect(paden(gebouwd(toets, { [T_Y]: noemt('x/AC-2') }))).toEqual([]);
    // Without a marker the same path stays red.
    expect(paden(gebouwd(`Toets: \`${T_X}\` en Toets: \`${T_WEG}\``))).toEqual([
      `docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`,
    ]);
  });

  test('ac-toets/AC-7: with two paths of which one is wrong only the wrong path is red', () => {
    const dir = gebouwd(`Toets: \`${T_X}\` en Toets: \`${T_WEG}\``);
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
    const omgekeerd = gebouwd(`Toets: \`${T_Y}\` en Toets: \`${T_X}\``, { [T_Y]: noemt('x/AC-2') });
    expect(paden(omgekeerd)).toEqual([`docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`]);
  });

  test('ac-toets/AC-7: placeholders, commands and bare directories are no test path for AC-7', () => {
    const toets = `Toets: \`<testbestand>\` en Toets: \`pnpm test:unit\` en Toets: \`test/\` en Toets: \`${T_X}\``;
    expect(paden(gebouwd(toets))).toEqual([]);
  });

  test('ac-toets/AC-7: a changed item of an already built AC is checked, an unchanged item is not', () => {
    const basis = { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\``)), [T_X]: noemt('x/AC-1') };
    const gewijzigd = repo(basis, { [SPEC]: spec(`${item('1', `Toets: \`${T_WEG}\``)} Now different.`) });
    expect(paden(gewijzigd)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
  });

  test('ac-toets/AC-7: an AC that was not yet built on the base and now is, is checked even when the spec itself does not change', () => {
    const tekst = spec(item('1', `Toets: \`${T_X}\` (nieuw)`));
    const dir = repo({ [SPEC]: tekst }, { [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
    const metWijziging = repo({ [SPEC]: tekst }, { [T_X]: noemt('x/AC-1'), [SPEC]: `${tekst}\nExtra sentence.\n` });
    expect(paden(metWijziging)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });

  // On the base another file already named the id, so `genoemd` does not change; the AC comes newly into `gebouwd`.
  test.each([
    ['a new test file', {}],
    ['an existing test file', { [T_Y]: noemt('x/AC-2') }],
  ])(
    'ac-toets/AC-7: an AC that another file named on the base and that its own Test: file (%s) now builds is red on (nieuw)',
    (_naam, eerder) => {
      const basis = { [SPEC]: spec(item('1', `Toets: \`${T_Y}\` (nieuw)`)), [T_X]: noemt('x/AC-1'), ...eerder };
      expect(paden(repo(basis, { [T_Y]: noemt('x/AC-1', 'x/AC-2') }))).toEqual([
        `docs:ac-toets:${SPEC}:AC-1:nieuw:${T_Y}`,
      ]);
      // Without the marker the same build is green.
      const zonder = { [SPEC]: spec(item('1', `Toets: \`${T_Y}\``)), [T_Y]: noemt('x/AC-1', 'x/AC-2') };
      expect(paden(repo(basis, zonder))).toEqual([]);
    },
  );

  test('ac-toets/AC-7: status proposed or approved with a built AC is checked', () => {
    for (const status of ['voorstel', 'goedgekeurd']) {
      expect(paden(gebouwd(`Toets: \`${T_X}\` (nieuw)`, {}, status)), status).toEqual([
        `docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`,
      ]);
    }
  });

  test('ac-toets/AC-7: every AC item separately: AC-1 good and AC-2 wrong gives only AC-2 red', () => {
    const acs = `${item('1', `Toets: \`${T_X}\``)}\n${item('2', `Toets: \`${T_WEG}\``)}`;
    const dir = repo({}, { [SPEC]: spec(acs), [T_X]: noemt('x/AC-1', 'x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-2:bestaat-niet:${T_WEG}`]);
  });
});

describe('ac-toets: AC-8 when AC-7 stays silent', { timeout: 60_000 }, () => {
  test('ac-toets/AC-8: an AC that is not built may keep (nieuw) and a non-existing path', () => {
    const dir = repo({}, { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`)) });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: an AC that was already built on the base and is equal when normalized gives no message', () => {
    const basis = { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\``)), [T_X]: noemt('x/AC-1') };
    const metMerkteken = spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`));
    expect(paden(repo(basis, { [SPEC]: metMerkteken }))).toEqual([]);
    const andereRegel = `${spec(item('1', `Toets: \`${T_WEG}\``))}\nExtra sentence.\n`;
    expect(paden(repo(basis, { [SPEC]: andereRegel }))).toEqual([]);
    // Another AC in the same spec that is new and built is tested; AC-1 stays silent.
    const tweede = spec(`${item('1', `Toets: \`${T_WEG}\``)}\n${item('2', `Toets: \`${T_WEG}\``)}`);
    const dir = repo(basis, { [SPEC]: tweede, [T_Y]: noemt('x/AC-2') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-2:bestaat-niet:${T_WEG}`]);
  });

  // The base set is `genoemd` too: the AC is not built (gebouwd-zonder-nummer/AC-31), but a test file already named it.
  test('ac-toets/AC-8: an unchanged AC that a file outside its Test: path already named on the base gives no message', () => {
    const tekst = spec(item('1', `Toets: \`${T_Y}\``));
    const basis = { [SPEC]: tekst, [T_X]: noemt('x/AC-1'), [T_Y]: noemt('x/AC-2') };
    expect(paden(repo(basis, { [T_X]: noemt('x/AC-1', 'x/AC-3') }))).toEqual([]);
    // Control: without the name on the base the same worktree is red.
    expect(paden(repo({ ...basis, [T_X]: noemt('x/AC-3') }, { [T_X]: noemt('x/AC-1') }))).toEqual([
      `docs:ac-toets:${SPEC}:AC-1:noemt-niet:${T_Y}`,
    ]);
  });

  test('ac-toets/AC-8: an unchanged AC with (nieuw) that this PR does not newly build gives no message', () => {
    const tekst = spec(item('1', `Toets: \`${T_Y}\` (nieuw)`));
    // Named on the base by another file only, and still not built.
    expect(paden(repo({ [SPEC]: tekst, [T_X]: noemt('x/AC-1') }, { [T_Y]: noemt('x/AC-2') }))).toEqual([]);
    // Already built on the base by its own file.
    expect(paden(repo({ [SPEC]: tekst, [T_Y]: noemt('x/AC-1') }, { [T_X]: noemt('x/AC-1') }))).toEqual([]);
  });

  test('ac-toets/AC-8: an AC that was not built on the base and now is (same text) is checked', () => {
    const tekst = spec(item('1', `Toets: \`${T_WEG}\``));
    const dir = repo({ [SPEC]: tekst, [T_X]: noemt('x/AC-2') }, { [T_Y]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:bestaat-niet:${T_WEG}`]);
  });

  test('ac-toets/AC-8: a withdrawn AC (ADR) gives no AC-7 message', () => {
    const vervallen = `- **x/AC-1** — Vervallen door ADR 0100 (process). Was: something. Toets: \`${T_WEG}\` (nieuw)`;
    const dir = repo({}, { [SPEC]: spec(vervallen), [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: a spec with status withdrawn gives no AC-7 message', () => {
    const dir = repo(
      {},
      { [SPEC]: spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`), 'vervallen'), [T_X]: noemt('x/AC-1') },
    );
    expect(paden(dir)).toEqual([]);
  });

  test('ac-toets/AC-8: an item without Toets falls under AC-1 and not under AC-7', () => {
    const dir = repo({}, { [SPEC]: spec('- **x/AC-1** — Does something without a field.'), [T_X]: noemt('x/AC-1') });
    expect(paden(dir)).toEqual([]);
    expect(zonderPaden(dir)).toEqual([`docs:ac-toets:${SPEC}:10:AC-1`]);
  });

  test('ac-toets/AC-8: files outside SPEC_BESTAND are not checked by AC-7', () => {
    const buiten = {
      'docs/template/specs/archief/x.md': spec(item('1', `Toets: \`${T_WEG}\` (nieuw)`)),
      [T_X]: noemt('x/AC-1'),
    };
    expect(paden(repo({}, buiten))).toEqual([]);
  });
});

describe('ac-toets: AC-7 for a renamed spec', { timeout: 60_000 }, () => {
  const OUD = 'docs/template/specs/oud.md';
  const vulling = Array.from(
    { length: 8 },
    (_, i) => `- **x/AC-${String(i + 2)}** — Line ${String(i)} with enough text.`,
  );
  const inhoud = (eerste: string) => spec([eerste, ...vulling].join('\n'));

  test('ac-toets/AC-7: a renamed spec with an AC that was already built on the base and is unchanged gives no message', () => {
    const dir = repo({ [OUD]: inhoud(item('1', `Toets: \`${T_X}\``)), [T_X]: noemt('x/AC-1') });
    git(dir, 'mv', OUD, SPEC);
    expect(paden(dir)).toEqual([]);
    // With a marker added as well (normalized equal) it stays silent.
    schrijf(dir, { [SPEC]: inhoud(item('1', `Toets: \`${T_X}\` (nieuw)`)) });
    git(dir, 'add', '-A');
    expect(paden(dir)).toEqual([]);
  });

  test('ac-toets/AC-7: a renamed spec whose AC is only built now and has (nieuw) after the path is red :nieuw:', () => {
    const dir = repo({ [OUD]: inhoud(item('1', `Toets: \`${T_X}\``)) });
    git(dir, 'mv', OUD, SPEC);
    schrijf(dir, { [SPEC]: inhoud(item('1', `Toets: \`${T_X}\` (nieuw)`)), [T_X]: noemt('x/AC-1') });
    git(dir, 'add', '-A');
    expect(paden(dir)).toEqual([`docs:ac-toets:${SPEC}:AC-1:nieuw:${T_X}`]);
  });
});
