import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { adrOverzicht, nextAdr } from '../../scripts/kit/feiten-tekst.mjs';
import { expectAbsent } from '../support/absence';
import { commit, git, tempDir, opruimen, write } from '../hooks/follow-up-kit';

// templateregime/AC-11 (ADR 0089 points 1 and 6): `feiten adr` and `feiten specs` show two lists with a heading per
// directory, the directory of the app first; the next ADR number counts per directory (full list, removed numbers and
// numbers used by main stay reserved, a number in one directory reserves nothing in the other). The range 0001-0099 /
// 0100+ no longer exists.
afterEach(opruimen);
const REPO = path.resolve('.');
const script = path.resolve('scripts/kit/feiten.mjs');
const APP = 'docs/adr/';
const TEMPLATE = 'docs/template/adr/';
const APP_SPECS = 'docs/specs/';
const TEMPLATE_SPECS = 'docs/template/specs/';

const adr = (nummer: string, status: string, titel = 'Demo'): string => `# ${nummer} — ${titel}\n\nStatus: ${status}\n`;
// `acs`: the AC numbers of the spec (namespace demo); the AC is built when a test file names `demo/AC-n` (ADR 0104).
const spec = (status: string, acs: number[] = []): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\nKit.\n${
    acs.length === 0
      ? ''
      : `\n## Acceptatiecriteria\n\n${acs.map((n) => `- **demo/AC-${String(n)}** — Given something, then this.\n`).join('')}`
  }`;
const dekt = (...acs: number[]): string =>
  acs.map((n) => `test('demo/AC-${String(n)}: something', () => {});\n`).join('');

/** A repo with one commit, which is also `origin/main`; the tests fill the docs directories themselves. */
function leeg(): { root: string; base: string } {
  const root = tempDir('feiten-per-map-');
  git(root, ['init', '-q', '-b', 'main']);
  write(root, 'README.md', 'Example.\n');
  const base = commit(root, 'baseline');
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  return { root, base };
}

function draai(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CLAUDECODE: '0' },
  });
}

function uitvoer(cwd: string, ...args: string[]): string {
  const result = draai(cwd, ...args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

/** The lines `- ...` under every heading `docs/.../:`, in the order of the headings. */
function lijsten(tekst: string): Map<string, string[]> {
  const uit = new Map<string, string[]>();
  let huidige: string[] | undefined;
  for (const regel of tekst.split('\n')) {
    const kop = /^(docs\/[\w/]+\/):$/.exec(regel)?.[1];
    if (kop !== undefined) uit.set(kop, (huidige = []));
    else if (regel.startsWith('- ')) huidige?.push(regel);
  }
  return uit;
}

/** The free number per directory from the line `volgende: 0003 (docs/adr/) · 0002 (docs/template/adr/)`. */
function volgende(tekst: string): Record<string, string> {
  const regel = tekst.split('\n').find((r) => r.startsWith('volgende: ')) ?? '';
  return Object.fromEntries(
    [...regel.matchAll(/(\d{4}) \((docs\/[\w/]+\/)\)/g)].map(([, nummer = '', map = '']) => [map, nummer]),
  );
}

const volgendeVan = (root: string, ...args: string[]) => volgende(uitvoer(root, 'adr', ...args));

describe('templateregime/AC-11 feiten adr: two lists with a heading per directory, app first', () => {
  test('templateregime/AC-11 every directory its own heading and list, the directory of the app before that of the template', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'geaccepteerd', 'App decision'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd', 'Template decision'));
    commit(root);

    const tekst = uitvoer(root, 'adr');
    const perMap = lijsten(tekst);

    expect([...perMap.keys()]).toStrictEqual([APP, TEMPLATE]);
    expect(perMap.get(APP)).toStrictEqual(['- 0001 · App decision · geaccepteerd']);
    expect(perMap.get(TEMPLATE)).toStrictEqual(['- 0002 · Template decision · geaccepteerd']);
    expect(tekst.indexOf(`${APP}:`)).toBeLessThan(tekst.indexOf(`${TEMPLATE}:`));
  });

  test('templateregime/AC-11 an empty directory of the app stays visible as a heading without rows', () => {
    const { root } = leeg();
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd'));
    commit(root);

    const perMap = lijsten(uitvoer(root, 'adr'));

    expect([...perMap.keys()]).toStrictEqual([APP, TEMPLATE]);
    expect(perMap.get(APP)).toStrictEqual([]);
    expect(perMap.get(TEMPLATE)).toHaveLength(1);
  });

  test('templateregime/AC-11 the count line (overig) is under its own heading per directory', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'vervallen'));
    write(root, 'docs/template/adr/0001-template.md', adr('0001', 'vervangen door 0002'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd'));
    commit(root);

    const tekst = uitvoer(root, 'adr');

    expect(tekst).toContain(`overig ${APP}: 0 older geaccepteerd, 1 superseded/withdrawn`);
    expect(tekst).toContain(`overig ${TEMPLATE}: 0 older geaccepteerd, 1 superseded/withdrawn`);
    expect(lijsten(tekst).get(APP)).toStrictEqual([]);
  });

  test('templateregime/AC-11 --alle shows the full list per directory and no count line', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'vervallen', 'Old'));
    write(root, 'docs/template/adr/0001-template.md', adr('0001', 'vervangen door 0002', 'Older'));
    commit(root);

    const tekst = uitvoer(root, 'adr', '--alle');

    expect(lijsten(tekst).get(APP)).toStrictEqual(['- 0001 · Old · vervallen']);
    expect(lijsten(tekst).get(TEMPLATE)).toStrictEqual(['- 0001 · Older · vervangen door 0002']);
    expect(tekst).not.toContain('overig ');
  });
});

describe('templateregime/AC-11 feiten specs: two lists with a heading per directory, app first', () => {
  test('templateregime/AC-11 every directory its own heading and list, the directory of the app before that of the template', () => {
    const { root } = leeg();
    write(root, 'docs/specs/app-spec.md', spec('goedgekeurd'));
    write(root, 'docs/template/specs/template-spec.md', spec('voorstel'));
    commit(root);

    const tekst = uitvoer(root, 'specs');
    const perMap = lijsten(tekst);

    expect([...perMap.keys()]).toStrictEqual([APP_SPECS, TEMPLATE_SPECS]);
    expect(perMap.get(APP_SPECS)).toStrictEqual(['- app-spec.md · goedgekeurd']);
    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- template-spec.md · voorstel']);
    expect(tekst.indexOf(`${APP_SPECS}:`)).toBeLessThan(tekst.indexOf(`${TEMPLATE_SPECS}:`));
  });

  test('templateregime/AC-11 templates (_template.md, _mini.md) are in no list', () => {
    const { root } = leeg();
    write(root, 'docs/specs/_template.md', '# Template\n');
    write(root, 'docs/specs/_mini.md', '# Mini\n');
    write(root, 'docs/template/specs/echt.md', spec('goedgekeurd'));
    commit(root);

    const perMap = lijsten(uitvoer(root, 'specs'));

    expect(perMap.get(APP_SPECS)).toStrictEqual([]);
    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- echt.md · goedgekeurd']);
  });

  // ADR 0104: `gebouwd` follows from the AC coverage (a test file names `demo/AC-n`), not from the status line; the
  // count line counts the derived status. An old `status: gebouwd` without coverage reads as `goedgekeurd` and so is
  // in the list.
  test('templateregime/AC-11 the count line counts per directory the specs with a derived status other than voorstel, goedgekeurd and deels', () => {
    const { root } = leeg();
    write(root, 'test/demo.test.ts', dekt(1));
    write(root, 'docs/specs/oud.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/a.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/b.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/c.md', spec('vervallen'));
    commit(root);

    const tekst = uitvoer(root, 'specs');

    expect(tekst).toContain(`overig ${APP_SPECS}: 1 gebouwd (feiten specs --alle or ${APP_SPECS})`);
    expect(tekst).toContain(
      `overig ${TEMPLATE_SPECS}: 2 gebouwd, 1 vervallen (feiten specs --alle or ${TEMPLATE_SPECS})`,
    );
  });

  test('templateregime/AC-11 a partly built spec is in the list as deels n/m, also with an old status: gebouwd', () => {
    const { root } = leeg();
    write(root, 'test/demo.test.ts', dekt(1));
    write(root, 'docs/template/specs/deels.md', spec('goedgekeurd', [1, 2]));
    write(root, 'docs/template/specs/oud.md', spec('gebouwd', [1, 2]));
    commit(root);

    const perMap = lijsten(uitvoer(root, 'specs'));

    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- deels.md · deels 1/2', '- oud.md · deels 1/2']);
  });

  test('templateregime/AC-11 an old status: gebouwd without any coverage reads as goedgekeurd', () => {
    const { root } = leeg();
    write(root, 'docs/template/specs/oud.md', spec('gebouwd', [1]));
    commit(root);

    expect(lijsten(uitvoer(root, 'specs')).get(TEMPLATE_SPECS)).toStrictEqual(['- oud.md · goedgekeurd']);
  });

  test('templateregime/AC-11 --alle shows all specs per directory, built ones too', () => {
    const { root } = leeg();
    write(root, 'test/demo.test.ts', dekt(1));
    write(root, 'docs/specs/oud.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/nieuw.md', spec('vervallen'));
    commit(root);

    const tekst = uitvoer(root, 'specs', '--alle');

    expect(lijsten(tekst).get(APP_SPECS)).toStrictEqual(['- oud.md · gebouwd']);
    expect(lijsten(tekst).get(TEMPLATE_SPECS)).toStrictEqual(['- nieuw.md · vervallen']);
    expect(tekst).not.toContain('overig ');
  });
});

describe('templateregime/AC-11 the next ADR number counts per directory', () => {
  test('templateregime/AC-11 an empty directory starts at 0001', () => {
    const { root } = leeg();

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 the next number counts over the full list, also when the highest is withdrawn', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0010-actief.md', adr('0010', 'geaccepteerd'));
    write(root, 'docs/adr/0052-laatste.md', adr('0052', 'vervallen'));
    write(root, 'docs/template/adr/0020-actief.md', adr('0020', 'geaccepteerd'));
    write(root, 'docs/template/adr/0031-laatste.md', adr('0031', 'vervangen door 0020'));
    commit(root);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0053', [TEMPLATE]: '0032' });
  });

  test('templateregime/AC-11 the default and --alle give the same next number', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0052-laatste.md', adr('0052', 'vervallen'));
    write(root, 'docs/template/adr/0031-laatste.md', adr('0031', 'vervallen'));
    commit(root);

    expect(volgendeVan(root, '--alle')).toStrictEqual(volgendeVan(root));
  });

  test('templateregime/AC-11 a removed number stays reserved in its directory without a fictitious ADR in the list', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0070-oud.md', adr('0070', 'vervallen'));
    write(root, 'docs/template/adr/0080-oud.md', adr('0080', 'vervallen'));
    commit(root);
    git(root, ['rm', 'docs/adr/0070-oud.md', 'docs/template/adr/0080-oud.md']);
    commit(root);

    const tekst = uitvoer(root, 'adr', '--alle');

    expect(volgende(tekst)).toStrictEqual({ [APP]: '0071', [TEMPLATE]: '0081' });
    expect(lijsten(tekst).get(APP)).toStrictEqual([]);
    expect(lijsten(tekst).get(TEMPLATE)).toStrictEqual([]);
    expectAbsent(tekst, /^- (0070|0080) /m, {
      recognizes: ['- 0070 · Demo · vervallen', '- 0080 · Demo · vervallen'],
      allows: ['- 0071 · Demo · vervallen'],
    });
  });

  test('templateregime/AC-11 a number that main used in a directory after branching off is avoided in that directory', () => {
    const { root, base } = leeg();
    write(root, 'docs/adr/0070-main.md', adr('0070', 'geaccepteerd'));
    write(root, 'docs/template/adr/0080-main.md', adr('0080', 'geaccepteerd'));
    const main = commit(root);
    git(root, ['update-ref', 'refs/remotes/origin/main', main]);
    git(root, ['checkout', '--detach', base]);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0071', [TEMPLATE]: '0081' });
  });

  test('templateregime/AC-11 a number in docs/adr/ reserves nothing in docs/template/adr/', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0090-app.md', adr('0090', 'geaccepteerd'));
    commit(root);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 a number in docs/template/adr/ reserves nothing in docs/adr/', () => {
    const { root } = leeg();
    write(root, 'docs/template/adr/0090-template.md', adr('0090', 'geaccepteerd'));
    commit(root);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0091' });
  });

  test('templateregime/AC-11 a removed number in one directory reserves nothing in the other', () => {
    const { root } = leeg();
    write(root, 'docs/template/adr/0090-oud.md', adr('0090', 'vervallen'));
    commit(root);
    git(root, ['rm', 'docs/template/adr/0090-oud.md']);
    commit(root);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0091' });
  });

  test('templateregime/AC-11 a non-ADR file in the docs directories reserves no number', () => {
    const { root } = leeg();
    write(root, 'docs/adr/README.md', '# ADR\n');
    write(root, 'docs/template/specs/0099-geen-adr.md', spec('voorstel'));
    commit(root);

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0001' });
  });
});

// The archive was removed with the move (spec templateregime AC-11), but `docs/adr/archief/` still counts in
// `docs/adr/` as long as it exists (scripts/kit/adr-numbers.mjs); the old archive tests
// (compacte-kennisbasis-rails/AC-3) in the new form.
describe('templateregime/AC-11 a leftover docs/adr/archief/ counts for docs/adr/ and not for the template', () => {
  test('templateregime/AC-11 the archive counts, also when it has the highest number', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0050-actief.md', adr('0050', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0090-oud.md', adr('0090', 'vervallen'));

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 docs/adr/ counts, also when the archive ends lower', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0090-actief.md', adr('0090', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0050-oud.md', adr('0050', 'vervallen'));

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 the list does not show the archive', () => {
    const { root } = leeg();
    write(root, 'docs/adr/0050-actief.md', adr('0050', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0049-oud.md', adr('0049', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0048-oud.md', adr('0048', 'vervangen door 0050'));

    const tekst = uitvoer(root, 'adr', '--alle');

    expect(lijsten(tekst).get(APP)).toStrictEqual(['- 0050 · Demo · geaccepteerd']);
    expectAbsent(tekst, /^- (0049|0048) /m, {
      recognizes: ['- 0049 · Demo · geaccepteerd', '- 0048 · Demo · vervangen door 0050'],
      allows: ['- 0050 · Demo · geaccepteerd'],
    });
  });
});

// The free number also counts the ADR file names at the tip of every `refs/remotes/origin/*` and in the ADR
// directories of every worktree from `git worktree list` (uncommitted files too), so that two sessions or an open PR
// do not choose the same number. Local, without network or `gh`; the number stays per directory (ADR 0089 point 6).
describe('templateregime/AC-11 the next ADR number counts remote branches and other worktrees', () => {
  const BEIDE = [
    [APP, TEMPLATE],
    [TEMPLATE, APP],
  ] as const;

  /** A repo with ADR 0010 in both directories on main, so that "unchanged" is a real number (0011). */
  function metBasis(): string {
    const { root } = leeg();
    write(root, 'docs/adr/0010-basis.md', adr('0010', 'geaccepteerd'));
    write(root, 'docs/template/adr/0010-basis.md', adr('0010', 'geaccepteerd'));
    const main = commit(root);
    git(root, ['update-ref', 'refs/remotes/origin/main', main]);
    return root;
  }

  /** Sets `refs/remotes/origin/<branch>` on a commit with the given files; main and the worktree stay untouched. */
  function remoteBranch(root: string, branch: string, files: Record<string, string>): void {
    git(root, ['checkout', '-q', '--detach']);
    for (const [file, tekst] of Object.entries(files)) write(root, file, tekst);
    git(root, ['update-ref', `refs/remotes/origin/${branch}`, commit(root, `feat: ${branch}`)]);
    git(root, ['checkout', '-q', 'main']);
  }

  /** A second worktree next to `root` (`git worktree add`, detached HEAD on the current commit). */
  function extraWerkmap(root: string): string {
    const dir = path.join(tempDir('feiten-worktree-'), 'second');
    git(root, ['worktree', 'add', '-q', '--detach', dir]);
    return dir;
  }

  const basis = { [APP]: '0011', [TEMPLATE]: '0011' };
  const nummerIn = (map: string, nummer: string): string => `${map}${nummer}-example.md`;

  test.each(BEIDE)(
    'templateregime/AC-11 a remote branch with a higher number in %s: the next number is one higher, the other directory stays',
    (map, andere) => {
      const root = metBasis();
      remoteBranch(root, 'feat/x', { [nummerIn(map, '0094')]: adr('0094', 'voorgesteld') });

      expect(volgendeVan(root)).toStrictEqual({ [map]: '0095', [andere]: '0011' });
    },
  );

  test.each(BEIDE)(
    'templateregime/AC-11 a second worktree with a new, uncommitted ADR in %s: the next number is one higher',
    (map, andere) => {
      const root = metBasis();
      const tweede = extraWerkmap(root);
      write(tweede, nummerIn(map, '0096'), adr('0096', 'voorgesteld'));

      expect(volgendeVan(root)).toStrictEqual({ [map]: '0097', [andere]: '0011' });
    },
  );

  test('templateregime/AC-11 from the second worktree too, an uncommitted ADR in the first worktree counts', () => {
    const root = metBasis();
    const tweede = extraWerkmap(root);
    write(root, nummerIn(APP, '0093'), adr('0093', 'voorgesteld'));

    expect(volgendeVan(tweede)).toStrictEqual({ [APP]: '0094', [TEMPLATE]: '0011' });
  });

  test('templateregime/AC-11 a remote branch without new ADRs does not change the next number', () => {
    const root = metBasis();
    remoteBranch(root, 'feat/without', { 'src/voorbeeld.ts': 'export const x = 1;\n' });
    remoteBranch(root, 'feat/old', { 'docs/adr/0005-oud.md': adr('0005', 'geaccepteerd') });

    expect(volgendeVan(root)).toStrictEqual(basis);
  });

  test('templateregime/AC-11 a number in one directory reserves nothing in the other, not via a branch or worktree either', () => {
    const root = metBasis();
    remoteBranch(root, 'feat/app', { [nummerIn(APP, '0094')]: adr('0094', 'voorgesteld') });
    const tweede = extraWerkmap(root);
    write(tweede, nummerIn(TEMPLATE, '0050'), adr('0050', 'voorgesteld'));

    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0095', [TEMPLATE]: '0051' });
  });

  test('templateregime/AC-11 an invalid file name (not four digits) on a remote branch or in a worktree does not count', () => {
    const root = metBasis();
    const ongeldig = [
      '0095_x.md',
      '00950-x.md',
      '095-x.md',
      'README.md',
      '_template.md',
      'x0095-x.md',
      'sub/0095-x.md',
    ];
    remoteBranch(root, 'feat/invalid', {
      ...Object.fromEntries(ongeldig.map((naam) => [`${APP}${naam}`, adr('0095', 'voorgesteld')])),
      ...Object.fromEntries(ongeldig.map((naam) => [`${TEMPLATE}${naam}`, adr('0095', 'voorgesteld')])),
    });
    const tweede = extraWerkmap(root);
    for (const naam of ongeldig) write(tweede, `${APP}${naam}`, adr('0095', 'voorgesteld'));

    expect(volgendeVan(root)).toStrictEqual(basis);
  });

  test('templateregime/AC-11 without remote branches and without an extra worktree the next number is as before', () => {
    const root = metBasis();
    write(root, 'docs/adr/archief/0020-oud.md', adr('0020', 'vervallen'));

    expect(git(root, ['worktree', 'list', '--porcelain']).split('\n\n')).toHaveLength(1);
    expect(git(root, ['for-each-ref', 'refs/remotes/origin/'])).not.toContain('feat/');
    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0021', [TEMPLATE]: '0011' });
  });

  test('templateregime/AC-11 a worktree that no longer exists does not crash the script and the other worktrees count', () => {
    const root = metBasis();
    const weg = extraWerkmap(root);
    write(weg, nummerIn(APP, '0099'), adr('0099', 'voorgesteld'));
    const blijft = extraWerkmap(root);
    write(blijft, nummerIn(TEMPLATE, '0060'), adr('0060', 'voorgesteld'));
    rmSync(weg, { recursive: true, force: true });

    expect(git(root, ['worktree', 'list', '--porcelain'])).toContain('prunable');
    expect(volgendeVan(root)).toStrictEqual({ [APP]: '0011', [TEMPLATE]: '0061' });
  });
});

describe('templateregime/AC-11 feiten-tekst: the next number of one directory', () => {
  const ADRS = [
    { nummer: '0001', titel: 'Old', status: 'vervangen door 0039' },
    { nummer: '0039', titel: 'Stack', status: 'geaccepteerd' },
    { nummer: '0039', titel: 'Lintcache', status: 'vervallen' },
    { nummer: '0040', titel: 'Parked', status: 'voorgesteld' },
  ];

  test('templateregime/AC-11 nextAdr returns one bare number: the highest plus one, duplicate numbers and gaps count', () => {
    expect(nextAdr([])).toBe('0001');
    expect(nextAdr([{ nummer: '0039' }, { nummer: '0039' }, { nummer: '0101' }])).toBe('0102');
  });

  test('templateregime/AC-11 adrOverzicht counts the next number over the full list, also when the highest is withdrawn', () => {
    const lijst = [...ADRS, { nummer: '0052', titel: 'Last', status: 'vervallen' }];

    expect(adrOverzicht(lijst, false).volgende).toBe('0053');
    expect(adrOverzicht(lijst, true).volgende).toBe('0053');
  });

  test('templateregime/AC-11 adrOverzicht counts reserved numbers (removed, from main)', () => {
    expect(adrOverzicht(ADRS, false, ['0070']).volgende).toBe('0071');
    expect(adrOverzicht(ADRS, false, ['0010']).volgende).toBe('0041');
  });

  test('templateregime/AC-11 a reserved number does not appear as an ADR in the list', () => {
    expect(adrOverzicht(ADRS, true, ['0070']).lijst.map(({ nummer }) => nummer)).not.toContain('0070');
  });
});

describe('templateregime/AC-11 feiten in the real repo', () => {
  const telling = (tekst: string) => tekst.split('\n').filter((regel) => regel.startsWith('- ')).length;

  test('templateregime/AC-11 --alle shows more ADRs than the default and the same next number per directory', () => {
    const standaard = uitvoer(REPO, 'adr');
    const alles = uitvoer(REPO, 'adr', '--alle');

    expectAbsent(standaard, /· (vervallen|vervangen door \d{4})$/m, {
      recognizes: ['- 0001 · Old · vervallen', '- 0001 · Old · vervangen door 0039'],
      allows: ['- 0039 · Stack · geaccepteerd'],
    });
    expect(standaard).toMatch(
      /^overig docs\/template\/adr\/: \d+ older geaccepteerd, \d+ superseded\/withdrawn \(feiten adr --alle/m,
    );
    expect(alles).not.toContain('overig ');
    expect(telling(alles)).toBeGreaterThan(telling(standaard));
    expect(Object.keys(volgende(standaard))).toStrictEqual([APP, TEMPLATE]);
    expect(volgende(alles)).toStrictEqual(volgende(standaard));
  });

  test('templateregime/AC-11 adr and specs show the heading of the app directory before that of the template directory', () => {
    expect([...lijsten(uitvoer(REPO, 'adr')).keys()]).toStrictEqual([APP, TEMPLATE]);
    expect([...lijsten(uitvoer(REPO, 'specs')).keys()]).toStrictEqual([APP_SPECS, TEMPLATE_SPECS]);
  });

  test('templateregime/AC-11 the output no longer names the range 0099/0100 (template up to 0099, app from 0100)', () => {
    const tekst = `${uitvoer(REPO, 'adr', '--alle')}\n${uitvoer(REPO, 'adr')}`;

    expectAbsent(tekst, /tot 0099|vanaf 0100|\((?:template|app)(?:,|\))/, {
      recognizes: ['0053 (template, tot 0099) · 0100 (app, vanaf 0100)', '0053 (template)', '0100 (app)'],
      allows: ['volgende: 0090 (docs/adr/) · 0090 (docs/template/adr/)'],
    });
  });

  test('templateregime/AC-11 the next number of a directory is in the full output without a section name', () => {
    const tekst = uitvoer(REPO);

    expect(Object.keys(volgende(tekst))).toStrictEqual([APP, TEMPLATE]);
    // All sections of the whole repo: 4 s alone, above the default 15 s in a full gate:fast run on a slow machine.
  }, 60_000);
});

describe('templateregime/AC-11 feiten --json', () => {
  const adrRij = z.strictObject({ nummer: z.string(), titel: z.string(), status: z.string() });
  const specRij = z.strictObject({
    spec: z.string(),
    status: z.string(),
    stand: z.string(),
    gebouwd: z.number(),
    levend: z.number(),
  });
  const adrJson = z.strictObject({
    adr: z.strictObject({
      [APP]: z.array(adrRij),
      [`overig ${APP}`]: z.string(),
      [TEMPLATE]: z.array(adrRij),
      [`overig ${TEMPLATE}`]: z.string(),
      volgende: z.string(),
    }),
  });
  const adrAlleJson = z.strictObject({
    adr: z.strictObject({ [APP]: z.array(adrRij), [TEMPLATE]: z.array(adrRij), volgende: z.string() }),
  });
  const specsJson = z.strictObject({
    specs: z.strictObject({
      [APP_SPECS]: z.array(specRij),
      [`overig ${APP_SPECS}`]: z.string(),
      [TEMPLATE_SPECS]: z.array(specRij),
      [`overig ${TEMPLATE_SPECS}`]: z.string(),
    }),
  });
  const specsAlleJson = z.strictObject({
    specs: z.strictObject({ [APP_SPECS]: z.array(specRij), [TEMPLATE_SPECS]: z.array(specRij) }),
  });

  function fixture() {
    const { root } = leeg();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'geaccepteerd', 'App'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'vervallen', 'Template'));
    write(root, 'test/demo.test.ts', dekt(1));
    write(root, 'docs/specs/app.md', spec('goedgekeurd', [1, 2]));
    write(root, 'docs/template/specs/template.md', spec('goedgekeurd', [1]));
    commit(root);
    return root;
  }

  test('templateregime/AC-11 adr --json: a list and a count line per directory plus one volgende line', () => {
    const json = adrJson.parse(JSON.parse(uitvoer(fixture(), 'adr', '--json')));

    expect(json.adr[APP]).toStrictEqual([{ nummer: '0001', titel: 'App', status: 'geaccepteerd' }]);
    expect(json.adr[TEMPLATE]).toStrictEqual([]);
    expect(json.adr[`overig ${TEMPLATE}`]).toContain('1 superseded/withdrawn');
    expect(json.adr.volgende).toBe(`0002 (${APP}) · 0003 (${TEMPLATE})`);
  });

  test('templateregime/AC-11 adr --alle --json: the full list per directory, without count lines', () => {
    const json = adrAlleJson.parse(JSON.parse(uitvoer(fixture(), 'adr', '--alle', '--json')));

    expect(json.adr[TEMPLATE]).toStrictEqual([{ nummer: '0002', titel: 'Template', status: 'vervallen' }]);
  });

  test('templateregime/AC-11 specs --json: a list and a count line per directory', () => {
    const json = specsJson.parse(JSON.parse(uitvoer(fixture(), 'specs', '--json')));

    expect(json.specs[APP_SPECS]).toStrictEqual([
      { spec: 'app.md', status: 'deels 1/2', stand: 'deels', gebouwd: 1, levend: 2 },
    ]);
    expect(json.specs[TEMPLATE_SPECS]).toStrictEqual([]);
    expect(json.specs[`overig ${TEMPLATE_SPECS}`]).toBe(`1 gebouwd (feiten specs --alle or ${TEMPLATE_SPECS})`);
  });

  test('templateregime/AC-11 specs --alle --json: all specs per directory, without count lines', () => {
    const json = specsAlleJson.parse(JSON.parse(uitvoer(fixture(), 'specs', '--alle', '--json')));

    expect(json.specs[TEMPLATE_SPECS]).toStrictEqual([
      { spec: 'template.md', status: 'gebouwd', stand: 'gebouwd', gebouwd: 1, levend: 1 },
    ]);
  });
});
