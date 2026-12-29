import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { adrOverview, nextAdr } from '../../scripts/kit/feiten-tekst.mjs';
import { expectAbsent } from '../support/absence';
import { commit, git, tempDir, cleanUp, write } from '../hooks/follow-up-kit';

// templateregime/AC-11 (ADR 0089 points 1 and 6): `feiten adr` and `feiten specs` show two lists with a heading per
// directory, the directory of the app first; the next ADR number counts per directory (full list, removed numbers and
// numbers used by main stay reserved, a number in one directory reserves nothing in the other). The range 0001-0099 /
// 0100+ no longer exists.
afterEach(cleanUp);
const REPO = path.resolve('.');
const script = path.resolve('scripts/kit/feiten.mjs');
const APP = 'docs/adr/';
const TEMPLATE = 'docs/template/adr/';
const APP_SPECS = 'docs/specs/';
const TEMPLATE_SPECS = 'docs/template/specs/';

const adr = (number: string, status: string, title = 'Demo'): string => `# ${number} — ${title}\n\nStatus: ${status}\n`;
// `acs`: the AC numbers of the spec (namespace demo); the AC is built when a test file names `demo/AC-n` (ADR 0104).
const spec = (status: string, acs: number[] = []): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\nKit.\n${
    acs.length === 0
      ? ''
      : `\n## Acceptatiecriteria\n\n${acs.map((n) => `- **demo/AC-${String(n)}** — Given something, then this.\n`).join('')}`
  }`;
const covers = (...acs: number[]): string =>
  acs.map((n) => `test('demo/AC-${String(n)}: something', () => {});\n`).join('');

/** A repo with one commit, which is also `origin/main`; the tests fill the docs directories themselves. */
function empty(): { root: string; base: string } {
  const root = tempDir('feiten-per-map-');
  git(root, ['init', '-q', '-b', 'main']);
  write(root, 'README.md', 'Example.\n');
  const base = commit(root, 'baseline');
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  return { root, base };
}

function run(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CLAUDECODE: '0' },
  });
}

function output(cwd: string, ...args: string[]): string {
  const result = run(cwd, ...args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

/** The lines `- ...` under every heading `docs/.../:`, in the order of the headings. */
function lists(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of text.split('\n')) {
    const heading = /^(docs\/[\w/]+\/):$/.exec(line)?.[1];
    if (heading !== undefined) out.set(heading, (current = []));
    else if (line.startsWith('- ')) current?.push(line);
  }
  return out;
}

/** The free number per directory from the line `volgende: 0003 (docs/adr/) · 0002 (docs/template/adr/)`. */
function next(text: string): Record<string, string> {
  const line = text.split('\n').find((r) => r.startsWith('volgende: ')) ?? '';
  return Object.fromEntries(
    [...line.matchAll(/(\d{4}) \((docs\/[\w/]+\/)\)/g)].map(([, number = '', map = '']) => [map, number]),
  );
}

const nextOf = (root: string, ...args: string[]) => next(output(root, 'adr', ...args));

describe('templateregime/AC-11 feiten adr: two lists with a heading per directory, app first', () => {
  test('templateregime/AC-11 every directory its own heading and list, the directory of the app before that of the template', () => {
    const { root } = empty();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'geaccepteerd', 'App decision'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd', 'Template decision'));
    commit(root);

    const text = output(root, 'adr');
    const perMap = lists(text);

    expect([...perMap.keys()]).toStrictEqual([APP, TEMPLATE]);
    expect(perMap.get(APP)).toStrictEqual(['- 0001 · App decision · geaccepteerd']);
    expect(perMap.get(TEMPLATE)).toStrictEqual(['- 0002 · Template decision · geaccepteerd']);
    expect(text.indexOf(`${APP}:`)).toBeLessThan(text.indexOf(`${TEMPLATE}:`));
  });

  test('templateregime/AC-11 an empty directory of the app stays visible as a heading without rows', () => {
    const { root } = empty();
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd'));
    commit(root);

    const perMap = lists(output(root, 'adr'));

    expect([...perMap.keys()]).toStrictEqual([APP, TEMPLATE]);
    expect(perMap.get(APP)).toStrictEqual([]);
    expect(perMap.get(TEMPLATE)).toHaveLength(1);
  });

  test('templateregime/AC-11 the count line (overig) is under its own heading per directory', () => {
    const { root } = empty();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'vervallen'));
    write(root, 'docs/template/adr/0001-template.md', adr('0001', 'vervangen door 0002'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'geaccepteerd'));
    commit(root);

    const text = output(root, 'adr');

    expect(text).toContain(`overig ${APP}: 0 older geaccepteerd, 1 superseded/withdrawn`);
    expect(text).toContain(`overig ${TEMPLATE}: 0 older geaccepteerd, 1 superseded/withdrawn`);
    expect(lists(text).get(APP)).toStrictEqual([]);
  });

  test('templateregime/AC-11 --alle shows the full list per directory and no count line', () => {
    const { root } = empty();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'vervallen', 'Old'));
    write(root, 'docs/template/adr/0001-template.md', adr('0001', 'vervangen door 0002', 'Older'));
    commit(root);

    const text = output(root, 'adr', '--alle');

    expect(lists(text).get(APP)).toStrictEqual(['- 0001 · Old · vervallen']);
    expect(lists(text).get(TEMPLATE)).toStrictEqual(['- 0001 · Older · vervangen door 0002']);
    expect(text).not.toContain('overig ');
  });
});

describe('templateregime/AC-11 feiten specs: two lists with a heading per directory, app first', () => {
  test('templateregime/AC-11 every directory its own heading and list, the directory of the app before that of the template', () => {
    const { root } = empty();
    write(root, 'docs/specs/app-spec.md', spec('goedgekeurd'));
    write(root, 'docs/template/specs/template-spec.md', spec('voorstel'));
    commit(root);

    const text = output(root, 'specs');
    const perMap = lists(text);

    expect([...perMap.keys()]).toStrictEqual([APP_SPECS, TEMPLATE_SPECS]);
    expect(perMap.get(APP_SPECS)).toStrictEqual(['- app-spec.md · goedgekeurd']);
    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- template-spec.md · voorstel']);
    expect(text.indexOf(`${APP_SPECS}:`)).toBeLessThan(text.indexOf(`${TEMPLATE_SPECS}:`));
  });

  test('templateregime/AC-11 templates (_template.md, _mini.md) are in no list', () => {
    const { root } = empty();
    write(root, 'docs/specs/_template.md', '# Template\n');
    write(root, 'docs/specs/_mini.md', '# Mini\n');
    write(root, 'docs/template/specs/echt.md', spec('goedgekeurd'));
    commit(root);

    const perMap = lists(output(root, 'specs'));

    expect(perMap.get(APP_SPECS)).toStrictEqual([]);
    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- echt.md · goedgekeurd']);
  });

  // ADR 0104: `gebouwd` follows from the AC coverage (a test file names `demo/AC-n`), not from the status line; the
  // count line counts the derived status. An old `status: gebouwd` without coverage reads as `goedgekeurd` and so is
  // in the list.
  test('templateregime/AC-11 the count line counts per directory the specs with a derived status other than voorstel, goedgekeurd and deels', () => {
    const { root } = empty();
    write(root, 'test/demo.test.ts', covers(1));
    write(root, 'docs/specs/oud.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/a.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/b.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/c.md', spec('vervallen'));
    commit(root);

    const text = output(root, 'specs');

    expect(text).toContain(`overig ${APP_SPECS}: 1 gebouwd (feiten specs --alle or ${APP_SPECS})`);
    expect(text).toContain(
      `overig ${TEMPLATE_SPECS}: 2 gebouwd, 1 vervallen (feiten specs --alle or ${TEMPLATE_SPECS})`,
    );
  });

  test('templateregime/AC-11 a partly built spec is in the list as deels n/m, also with an old status: gebouwd', () => {
    const { root } = empty();
    write(root, 'test/demo.test.ts', covers(1));
    write(root, 'docs/template/specs/deels.md', spec('goedgekeurd', [1, 2]));
    write(root, 'docs/template/specs/oud.md', spec('gebouwd', [1, 2]));
    commit(root);

    const perMap = lists(output(root, 'specs'));

    expect(perMap.get(TEMPLATE_SPECS)).toStrictEqual(['- deels.md · deels 1/2', '- oud.md · deels 1/2']);
  });

  test('templateregime/AC-11 an old status: gebouwd without any coverage reads as goedgekeurd', () => {
    const { root } = empty();
    write(root, 'docs/template/specs/oud.md', spec('gebouwd', [1]));
    commit(root);

    expect(lists(output(root, 'specs')).get(TEMPLATE_SPECS)).toStrictEqual(['- oud.md · goedgekeurd']);
  });

  test('templateregime/AC-11 --alle shows all specs per directory, built ones too', () => {
    const { root } = empty();
    write(root, 'test/demo.test.ts', covers(1));
    write(root, 'docs/specs/oud.md', spec('goedgekeurd', [1]));
    write(root, 'docs/template/specs/nieuw.md', spec('vervallen'));
    commit(root);

    const text = output(root, 'specs', '--alle');

    expect(lists(text).get(APP_SPECS)).toStrictEqual(['- oud.md · gebouwd']);
    expect(lists(text).get(TEMPLATE_SPECS)).toStrictEqual(['- nieuw.md · vervallen']);
    expect(text).not.toContain('overig ');
  });
});

describe('templateregime/AC-11 the next ADR number counts per directory', () => {
  test('templateregime/AC-11 an empty directory starts at 0001', () => {
    const { root } = empty();

    expect(nextOf(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 the next number counts over the full list, also when the highest is withdrawn', () => {
    const { root } = empty();
    write(root, 'docs/adr/0010-actief.md', adr('0010', 'geaccepteerd'));
    write(root, 'docs/adr/0052-laatste.md', adr('0052', 'vervallen'));
    write(root, 'docs/template/adr/0020-actief.md', adr('0020', 'geaccepteerd'));
    write(root, 'docs/template/adr/0031-laatste.md', adr('0031', 'vervangen door 0020'));
    commit(root);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0053', [TEMPLATE]: '0032' });
  });

  test('templateregime/AC-11 the default and --alle give the same next number', () => {
    const { root } = empty();
    write(root, 'docs/adr/0052-laatste.md', adr('0052', 'vervallen'));
    write(root, 'docs/template/adr/0031-laatste.md', adr('0031', 'vervallen'));
    commit(root);

    expect(nextOf(root, '--alle')).toStrictEqual(nextOf(root));
  });

  test('templateregime/AC-11 a removed number stays reserved in its directory without a fictitious ADR in the list', () => {
    const { root } = empty();
    write(root, 'docs/adr/0070-oud.md', adr('0070', 'vervallen'));
    write(root, 'docs/template/adr/0080-oud.md', adr('0080', 'vervallen'));
    commit(root);
    git(root, ['rm', 'docs/adr/0070-oud.md', 'docs/template/adr/0080-oud.md']);
    commit(root);

    const text = output(root, 'adr', '--alle');

    expect(next(text)).toStrictEqual({ [APP]: '0071', [TEMPLATE]: '0081' });
    expect(lists(text).get(APP)).toStrictEqual([]);
    expect(lists(text).get(TEMPLATE)).toStrictEqual([]);
    expectAbsent(text, /^- (0070|0080) /m, {
      recognizes: ['- 0070 · Demo · vervallen', '- 0080 · Demo · vervallen'],
      allows: ['- 0071 · Demo · vervallen'],
    });
  });

  test('templateregime/AC-11 a number that main used in a directory after branching off is avoided in that directory', () => {
    const { root, base } = empty();
    write(root, 'docs/adr/0070-main.md', adr('0070', 'geaccepteerd'));
    write(root, 'docs/template/adr/0080-main.md', adr('0080', 'geaccepteerd'));
    const main = commit(root);
    git(root, ['update-ref', 'refs/remotes/origin/main', main]);
    git(root, ['checkout', '--detach', base]);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0071', [TEMPLATE]: '0081' });
  });

  test('templateregime/AC-11 a number in docs/adr/ reserves nothing in docs/template/adr/', () => {
    const { root } = empty();
    write(root, 'docs/adr/0090-app.md', adr('0090', 'geaccepteerd'));
    commit(root);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 a number in docs/template/adr/ reserves nothing in docs/adr/', () => {
    const { root } = empty();
    write(root, 'docs/template/adr/0090-template.md', adr('0090', 'geaccepteerd'));
    commit(root);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0091' });
  });

  test('templateregime/AC-11 a removed number in one directory reserves nothing in the other', () => {
    const { root } = empty();
    write(root, 'docs/template/adr/0090-oud.md', adr('0090', 'vervallen'));
    commit(root);
    git(root, ['rm', 'docs/template/adr/0090-oud.md']);
    commit(root);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0091' });
  });

  test('templateregime/AC-11 a non-ADR file in the docs directories reserves no number', () => {
    const { root } = empty();
    write(root, 'docs/adr/README.md', '# ADR\n');
    write(root, 'docs/template/specs/0099-geen-adr.md', spec('voorstel'));
    commit(root);

    expect(nextOf(root)).toStrictEqual({ [APP]: '0001', [TEMPLATE]: '0001' });
  });
});

// The archive was removed with the move (spec templateregime AC-11), but `docs/adr/archief/` still counts in
// `docs/adr/` as long as it exists (scripts/kit/adr-numbers.mjs); the old archive tests
// (compacte-kennisbasis-rails/AC-3) in the new form.
describe('templateregime/AC-11 a leftover docs/adr/archief/ counts for docs/adr/ and not for the template', () => {
  test('templateregime/AC-11 the archive counts, also when it has the highest number', () => {
    const { root } = empty();
    write(root, 'docs/adr/0050-actief.md', adr('0050', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0090-oud.md', adr('0090', 'vervallen'));

    expect(nextOf(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 docs/adr/ counts, also when the archive ends lower', () => {
    const { root } = empty();
    write(root, 'docs/adr/0090-actief.md', adr('0090', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0050-oud.md', adr('0050', 'vervallen'));

    expect(nextOf(root)).toStrictEqual({ [APP]: '0091', [TEMPLATE]: '0001' });
  });

  test('templateregime/AC-11 the list does not show the archive', () => {
    const { root } = empty();
    write(root, 'docs/adr/0050-actief.md', adr('0050', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0049-oud.md', adr('0049', 'geaccepteerd'));
    write(root, 'docs/adr/archief/0048-oud.md', adr('0048', 'vervangen door 0050'));

    const text = output(root, 'adr', '--alle');

    expect(lists(text).get(APP)).toStrictEqual(['- 0050 · Demo · geaccepteerd']);
    expectAbsent(text, /^- (0049|0048) /m, {
      recognizes: ['- 0049 · Demo · geaccepteerd', '- 0048 · Demo · vervangen door 0050'],
      allows: ['- 0050 · Demo · geaccepteerd'],
    });
  });
});

// The free number also counts the ADR file names at the tip of every `refs/remotes/origin/*` and in the ADR
// directories of every worktree from `git worktree list` (uncommitted files too), so that two sessions or an open PR
// do not choose the same number. Local, without network or `gh`; the number stays per directory (ADR 0089 point 6).
describe('templateregime/AC-11 the next ADR number counts remote branches and other worktrees', () => {
  const BOTH = [
    [APP, TEMPLATE],
    [TEMPLATE, APP],
  ] as const;

  /** A repo with ADR 0010 in both directories on main, so that "unchanged" is a real number (0011). */
  function withBase(): string {
    const { root } = empty();
    write(root, 'docs/adr/0010-basis.md', adr('0010', 'geaccepteerd'));
    write(root, 'docs/template/adr/0010-basis.md', adr('0010', 'geaccepteerd'));
    const main = commit(root);
    git(root, ['update-ref', 'refs/remotes/origin/main', main]);
    return root;
  }

  /** Sets `refs/remotes/origin/<branch>` on a commit with the given files; main and the worktree stay untouched. */
  function remoteBranch(root: string, branch: string, files: Record<string, string>): void {
    git(root, ['checkout', '-q', '--detach']);
    for (const [file, text] of Object.entries(files)) write(root, file, text);
    git(root, ['update-ref', `refs/remotes/origin/${branch}`, commit(root, `feat: ${branch}`)]);
    git(root, ['checkout', '-q', 'main']);
  }

  /** A second worktree next to `root` (`git worktree add`, detached HEAD on the current commit). */
  function extraWorktree(root: string): string {
    const dir = path.join(tempDir('feiten-worktree-'), 'second');
    git(root, ['worktree', 'add', '-q', '--detach', dir]);
    return dir;
  }

  const base = { [APP]: '0011', [TEMPLATE]: '0011' };
  const numberIn = (map: string, number: string): string => `${map}${number}-example.md`;

  test.each(BOTH)(
    'templateregime/AC-11 a remote branch with a higher number in %s: the next number is one higher, the other directory stays',
    (map, other) => {
      const root = withBase();
      remoteBranch(root, 'feat/x', { [numberIn(map, '0094')]: adr('0094', 'voorgesteld') });

      expect(nextOf(root)).toStrictEqual({ [map]: '0095', [other]: '0011' });
    },
  );

  test.each(BOTH)(
    'templateregime/AC-11 a second worktree with a new, uncommitted ADR in %s: the next number is one higher',
    (map, other) => {
      const root = withBase();
      const second = extraWorktree(root);
      write(second, numberIn(map, '0096'), adr('0096', 'voorgesteld'));

      expect(nextOf(root)).toStrictEqual({ [map]: '0097', [other]: '0011' });
    },
  );

  test('templateregime/AC-11 from the second worktree too, an uncommitted ADR in the first worktree counts', () => {
    const root = withBase();
    const second = extraWorktree(root);
    write(root, numberIn(APP, '0093'), adr('0093', 'voorgesteld'));

    expect(nextOf(second)).toStrictEqual({ [APP]: '0094', [TEMPLATE]: '0011' });
  });

  test('templateregime/AC-11 a remote branch without new ADRs does not change the next number', () => {
    const root = withBase();
    remoteBranch(root, 'feat/without', { 'src/voorbeeld.ts': 'export const x = 1;\n' });
    remoteBranch(root, 'feat/old', { 'docs/adr/0005-oud.md': adr('0005', 'geaccepteerd') });

    expect(nextOf(root)).toStrictEqual(base);
  });

  test('templateregime/AC-11 a number in one directory reserves nothing in the other, not via a branch or worktree either', () => {
    const root = withBase();
    remoteBranch(root, 'feat/app', { [numberIn(APP, '0094')]: adr('0094', 'voorgesteld') });
    const second = extraWorktree(root);
    write(second, numberIn(TEMPLATE, '0050'), adr('0050', 'voorgesteld'));

    expect(nextOf(root)).toStrictEqual({ [APP]: '0095', [TEMPLATE]: '0051' });
  });

  test('templateregime/AC-11 an invalid file name (not four digits) on a remote branch or in a worktree does not count', () => {
    const root = withBase();
    const invalid = ['0095_x.md', '00950-x.md', '095-x.md', 'README.md', '_template.md', 'x0095-x.md', 'sub/0095-x.md'];
    remoteBranch(root, 'feat/invalid', {
      ...Object.fromEntries(invalid.map((name) => [`${APP}${name}`, adr('0095', 'voorgesteld')])),
      ...Object.fromEntries(invalid.map((name) => [`${TEMPLATE}${name}`, adr('0095', 'voorgesteld')])),
    });
    const second = extraWorktree(root);
    for (const name of invalid) write(second, `${APP}${name}`, adr('0095', 'voorgesteld'));

    expect(nextOf(root)).toStrictEqual(base);
  });

  test('templateregime/AC-11 without remote branches and without an extra worktree the next number is as before', () => {
    const root = withBase();
    write(root, 'docs/adr/archief/0020-oud.md', adr('0020', 'vervallen'));

    expect(git(root, ['worktree', 'list', '--porcelain']).split('\n\n')).toHaveLength(1);
    expect(git(root, ['for-each-ref', 'refs/remotes/origin/'])).not.toContain('feat/');
    expect(nextOf(root)).toStrictEqual({ [APP]: '0021', [TEMPLATE]: '0011' });
  });

  test('templateregime/AC-11 a worktree that no longer exists does not crash the script and the other worktrees count', () => {
    const root = withBase();
    const gone = extraWorktree(root);
    write(gone, numberIn(APP, '0099'), adr('0099', 'voorgesteld'));
    const stays = extraWorktree(root);
    write(stays, numberIn(TEMPLATE, '0060'), adr('0060', 'voorgesteld'));
    rmSync(gone, { recursive: true, force: true });

    expect(git(root, ['worktree', 'list', '--porcelain'])).toContain('prunable');
    expect(nextOf(root)).toStrictEqual({ [APP]: '0011', [TEMPLATE]: '0061' });
  });
});

describe('templateregime/AC-11 feiten-tekst: the next number of one directory', () => {
  const ADRS = [
    { number: '0001', title: 'Old', status: 'vervangen door 0039' },
    { number: '0039', title: 'Stack', status: 'geaccepteerd' },
    { number: '0039', title: 'Lintcache', status: 'vervallen' },
    { number: '0040', title: 'Parked', status: 'voorgesteld' },
  ];

  test('templateregime/AC-11 nextAdr returns one bare number: the highest plus one, duplicate numbers and gaps count', () => {
    expect(nextAdr([])).toBe('0001');
    expect(nextAdr([{ number: '0039' }, { number: '0039' }, { number: '0101' }])).toBe('0102');
  });

  test('templateregime/AC-11 adrOverzicht counts the next number over the full list, also when the highest is withdrawn', () => {
    const list = [...ADRS, { number: '0052', title: 'Last', status: 'vervallen' }];

    expect(adrOverview(list, false).next).toBe('0053');
    expect(adrOverview(list, true).next).toBe('0053');
  });

  test('templateregime/AC-11 adrOverzicht counts reserved numbers (removed, from main)', () => {
    expect(adrOverview(ADRS, false, ['0070']).next).toBe('0071');
    expect(adrOverview(ADRS, false, ['0010']).next).toBe('0041');
  });

  test('templateregime/AC-11 a reserved number does not appear as an ADR in the list', () => {
    expect(adrOverview(ADRS, true, ['0070']).list.map(({ number }) => number)).not.toContain('0070');
  });
});

describe('templateregime/AC-11 feiten in the real repo', () => {
  const telling = (text: string) => text.split('\n').filter((line) => line.startsWith('- ')).length;

  test('templateregime/AC-11 --alle shows more ADRs than the default and the same next number per directory', () => {
    const standard = output(REPO, 'adr');
    const all = output(REPO, 'adr', '--alle');

    expectAbsent(standard, /· (vervallen|vervangen door \d{4})$/m, {
      recognizes: ['- 0001 · Old · vervallen', '- 0001 · Old · vervangen door 0039'],
      allows: ['- 0039 · Stack · geaccepteerd'],
    });
    expect(standard).toMatch(
      /^overig docs\/template\/adr\/: \d+ older geaccepteerd, \d+ superseded\/withdrawn \(feiten adr --alle/m,
    );
    expect(all).not.toContain('overig ');
    expect(telling(all)).toBeGreaterThan(telling(standard));
    expect(Object.keys(next(standard))).toStrictEqual([APP, TEMPLATE]);
    expect(next(all)).toStrictEqual(next(standard));
  });

  test('templateregime/AC-11 adr and specs show the heading of the app directory before that of the template directory', () => {
    expect([...lists(output(REPO, 'adr')).keys()]).toStrictEqual([APP, TEMPLATE]);
    expect([...lists(output(REPO, 'specs')).keys()]).toStrictEqual([APP_SPECS, TEMPLATE_SPECS]);
  });

  test('templateregime/AC-11 the output no longer names the range 0099/0100 (template up to 0099, app from 0100)', () => {
    const text = `${output(REPO, 'adr', '--alle')}\n${output(REPO, 'adr')}`;

    expectAbsent(text, /tot 0099|vanaf 0100|\((?:template|app)(?:,|\))/, {
      recognizes: ['0053 (template, tot 0099) · 0100 (app, vanaf 0100)', '0053 (template)', '0100 (app)'],
      allows: ['volgende: 0090 (docs/adr/) · 0090 (docs/template/adr/)'],
    });
  });

  test('templateregime/AC-11 the next number of a directory is in the full output without a section name', () => {
    const text = output(REPO);

    expect(Object.keys(next(text))).toStrictEqual([APP, TEMPLATE]);
    // All sections of the whole repo: 4 s alone, above the default 15 s in a full gate:fast run on a slow machine.
  }, 60_000);
});

describe('templateregime/AC-11 feiten --json', () => {
  const adrRow = z.strictObject({ number: z.string(), title: z.string(), status: z.string() });
  const specRow = z.strictObject({
    spec: z.string(),
    status: z.string(),
    stand: z.string(),
    built: z.number(),
    living: z.number(),
  });
  const adrJson = z.strictObject({
    adr: z.strictObject({
      [APP]: z.array(adrRow),
      [`overig ${APP}`]: z.string(),
      [TEMPLATE]: z.array(adrRow),
      [`overig ${TEMPLATE}`]: z.string(),
      next: z.string(),
    }),
  });
  const adrAllJson = z.strictObject({
    adr: z.strictObject({ [APP]: z.array(adrRow), [TEMPLATE]: z.array(adrRow), next: z.string() }),
  });
  const specsJson = z.strictObject({
    specs: z.strictObject({
      [APP_SPECS]: z.array(specRow),
      [`overig ${APP_SPECS}`]: z.string(),
      [TEMPLATE_SPECS]: z.array(specRow),
      [`overig ${TEMPLATE_SPECS}`]: z.string(),
    }),
  });
  const specsAllJson = z.strictObject({
    specs: z.strictObject({ [APP_SPECS]: z.array(specRow), [TEMPLATE_SPECS]: z.array(specRow) }),
  });

  function fixture() {
    const { root } = empty();
    write(root, 'docs/adr/0001-app.md', adr('0001', 'geaccepteerd', 'App'));
    write(root, 'docs/template/adr/0002-template.md', adr('0002', 'vervallen', 'Template'));
    write(root, 'test/demo.test.ts', covers(1));
    write(root, 'docs/specs/app.md', spec('goedgekeurd', [1, 2]));
    write(root, 'docs/template/specs/template.md', spec('goedgekeurd', [1]));
    commit(root);
    return root;
  }

  test('templateregime/AC-11 adr --json: a list and a count line per directory plus one volgende line', () => {
    const json = adrJson.parse(JSON.parse(output(fixture(), 'adr', '--json')));

    expect(json.adr[APP]).toStrictEqual([{ number: '0001', title: 'App', status: 'geaccepteerd' }]);
    expect(json.adr[TEMPLATE]).toStrictEqual([]);
    expect(json.adr[`overig ${TEMPLATE}`]).toContain('1 superseded/withdrawn');
    expect(json.adr.next).toBe(`0002 (${APP}) · 0003 (${TEMPLATE})`);
  });

  test('templateregime/AC-11 adr --alle --json: the full list per directory, without count lines', () => {
    const json = adrAllJson.parse(JSON.parse(output(fixture(), 'adr', '--alle', '--json')));

    expect(json.adr[TEMPLATE]).toStrictEqual([{ number: '0002', title: 'Template', status: 'vervallen' }]);
  });

  test('templateregime/AC-11 specs --json: a list and a count line per directory', () => {
    const json = specsJson.parse(JSON.parse(output(fixture(), 'specs', '--json')));

    expect(json.specs[APP_SPECS]).toStrictEqual([
      { spec: 'app.md', status: 'deels 1/2', stand: 'deels', built: 1, living: 2 },
    ]);
    expect(json.specs[TEMPLATE_SPECS]).toStrictEqual([]);
    expect(json.specs[`overig ${TEMPLATE_SPECS}`]).toBe(`1 gebouwd (feiten specs --alle or ${TEMPLATE_SPECS})`);
  });

  test('templateregime/AC-11 specs --alle --json: all specs per directory, without count lines', () => {
    const json = specsAllJson.parse(JSON.parse(output(fixture(), 'specs', '--alle', '--json')));

    expect(json.specs[TEMPLATE_SPECS]).toStrictEqual([
      { spec: 'template.md', status: 'gebouwd', stand: 'gebouwd', built: 1, living: 1 },
    ]);
  });
});
