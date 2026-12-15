// Tests for scripts/kit/template-release.mjs (spec docs/template/specs/template-release.md, AC-2 and AC-3, plus
// `releasesUit` with the messages of release-versie/AC-1), written before the build. No network, no docker: fixture
// templates in a temporary directory; the script runs via spawnSync with the fixture as working directory.
//
// The interface the developer builds:
//
//   export function releasesUit(changelog: string): { versie: string; datum: string; notities: string[] }[]
//     the releases under `## [Unreleased]` in the order of the list (newest first); `notities` are the list items under
//     `### Bij een update` of that release. A note is the text of the item without `- `; an indented continuation line
//     belongs to the same item (the test normalizes whitespace and checks only the text). Throws with the messages of
//     `latestRelease` in test/scripts/template-version.test.ts: "the first heading is not …", "no release heading …",
//     "release heading without the form …".
//   CLI: `node scripts/kit/template-release.mjs <x.y.z> [--datum JJJJ-MM-DD]`, with the current directory as the root
//     of the template (as check-docs-drift.mjs uses `root = '.'`). Exit 0 on success; otherwise exit 1, a line
//     `✗ template:release: <reden>` on stdout or stderr, and not a single file changed. Runs its CLI only when the
//     script itself is called.
import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import {
  CHANGELOG,
  FRAGMENTEN,
  GATES_APP,
  GATES_TEMPLATE,
  RELEASE_SCRIPT,
  UNRELEASED_ZIN,
  VERSIE_BESTAND,
  changelogTekst,
  draai,
  git,
  importeer,
  laadModule,
  lees,
  mapInhoud,
  onderhoudMelding,
  ruimOp,
  schrijf,
  tijdelijkeMap,
  versieTekst,
} from './template-release-kit';

interface Notitie {
  versie: string;
  datum: string;
  notities: string[];
}
interface ReleaseModule {
  releasesUit: (changelog: string) => Notitie[];
}
const MIST = 'scripts/kit/template-release.mjs does not exist: the developer builds it (spec template-release)';
const { releasesUit } = await laadModule<ReleaseModule>(RELEASE_SCRIPT, {
  releasesUit: () => expect.fail(MIST),
});

afterEach(ruimOp);

const schoon = (tekst: string): string => tekst.replace(/^-\s+/, '').replace(/\s+/g, ' ').trim();

// --- releasesUit ---------------------------------------------------------------------------------------------------------

describe('release-versie/AC-1 via releasesUit: the messages for an invalid list', () => {
  test.each([
    [
      'a release heading without a date',
      '# List\n\n## [Unreleased]\n\n## [0.1.0]\n',
      /release heading without the form/,
    ],
    [
      'an older release heading without a date',
      '# List\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-01\n\n## [0.1.0]\n',
      /release heading without the form/,
    ],
    ['no "## [Unreleased]"', '# List\n\n## [0.1.0] - 2026-11-15\n', /first heading is not/],
    [
      '"## [Unreleased]" not as first heading',
      '# List\n\n## [0.1.0] - 2026-11-15\n\n## [Unreleased]\n',
      /first heading is not/,
    ],
    ['only "## [Unreleased]"', '# List\n\n## [Unreleased]\n', /no release heading/],
  ])('release-versie/AC-1: %s throws', (_geval, changelog, melding) => {
    expect(() => releasesUit(changelog)).toThrow(melding);
  });
});

describe('template-release/AC-2: releasesUit reads releases and notes', () => {
  test('template-release/AC-2: releases in the order of the list with version, date and only the notes under "When updating"', () => {
    const lijst = releasesUit(
      changelogTekst([
        { versie: '0.3.0', datum: '2026-11-25', notities: ['First note.', 'Second note.'] },
        { versie: '0.2.0', datum: '2026-11-18', notities: [] },
        { versie: '0.1.0', datum: '2026-11-15', notities: ['Old note.'] },
      ]),
    );

    expect(lijst.map(({ versie, datum }) => ({ versie, datum }))).toStrictEqual([
      { versie: '0.3.0', datum: '2026-11-25' },
      { versie: '0.2.0', datum: '2026-11-18' },
      { versie: '0.1.0', datum: '2026-11-15' },
    ]);
    expect(lijst.map(({ notities }) => notities.map(schoon))).toStrictEqual([
      ['First note.', 'Second note.'],
      [],
      ['Old note.'],
    ]);
  });

  test('template-release/AC-2: a "When updating" in the middle of a list item and text under [Unreleased] are no note', () => {
    const changelog = [
      '# List',
      '',
      '## [Unreleased]',
      '',
      '### When updating',
      '',
      '- Belongs to nothing.',
      '',
      '## [0.2.0] - 2026-11-18',
      '',
      '### Added',
      '',
      '- Something. When updating: do not take this as a note.',
      '',
    ].join('\n');

    expect(releasesUit(changelog).map(({ versie, notities }) => ({ versie, notities }))).toStrictEqual([
      { versie: '0.2.0', notities: [] },
    ]);
  });

  test('template-release/AC-2: a note that runs over two lines stays one note', () => {
    const changelog = [
      '# List',
      '',
      '## [Unreleased]',
      '',
      '## [0.2.0] - 2026-11-18',
      '',
      '### When updating',
      '',
      '- First part of the note',
      '  and the second part.',
      '- A second note.',
      '',
    ].join('\n');

    const [release] = releasesUit(changelog);
    expect(release?.notities.map(schoon)).toStrictEqual([
      'First part of the note and the second part.',
      'A second note.',
    ]);
  });
});

// --- AC-2: composing a release ---------------------------------------------------------------------------------------

const ORIGINEEL = changelogTekst([
  { versie: '0.2.0', datum: '2026-11-18', notities: ['Old note.'] },
  { versie: '0.1.0', datum: '2026-11-15', notities: [] },
]);

const fragment = (soort: string, items: string[], notities: string[] = []): string =>
  [
    '---',
    `kind: ${soort}`,
    '---',
    '',
    ...items.map((item) => `- ${item}`),
    ...(notities.length === 0 ? [] : ['', '### When updating', '', ...notities.map((n) => `- ${n}`)]),
    '',
  ].join('\n');

const FRAGMENT_A = fragment('fixed', ['Fix A.'], ['Do A.']);
const FRAGMENT_B = fragment('added', ['New B.']);
const FRAGMENT_C = fragment('added', ['New C.']);
const README = '# Fragments\n\nExplains the shape and is not a fragment itself.\n';

interface Opzet {
  versie?: string;
  fragmenten?: Record<string, string>;
  gates?: string;
  changelog?: string;
  metGit?: boolean;
}

function template({ versie = '0.2.0', fragmenten, gates = GATES_TEMPLATE, changelog = ORIGINEEL, metGit }: Opzet = {}) {
  const root = tijdelijkeMap('template-release');
  const bestanden = Object.fromEntries(
    Object.entries(fragmenten ?? { 'a.md': FRAGMENT_A, 'b.md': FRAGMENT_B, 'c.md': FRAGMENT_C }).map(
      ([naam, tekst]) => [`${FRAGMENTEN}/${naam}`, tekst],
    ),
  );
  schrijf(root, {
    '.claude/gates.json': gates,
    [CHANGELOG]: changelog,
    [VERSIE_BESTAND]: versieTekst(versie),
    [`${FRAGMENTEN}/README.md`]: README,
    ...bestanden,
  });
  if (metGit === true) {
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'begin');
  }
  return root;
}

const vandaag = (): string[] => {
  const nu = new Date();
  const lokaal = `${String(nu.getFullYear())}-${String(nu.getMonth() + 1).padStart(2, '0')}-${String(nu.getDate()).padStart(2, '0')}`;
  return [nu.toISOString().slice(0, 10), lokaal];
};

/** The lines of the new section between the [Unreleased] block and the old releases, without empty lines. */
function nieuweSectie(origineel: string, nieuw: string): string[] {
  const grens = origineel.indexOf('## [0.2.0]');
  const voor = origineel.slice(0, grens);
  const na = origineel.slice(grens);
  expect(nieuw.slice(0, voor.length), 'the [Unreleased] block changed').toBe(voor);
  expect(nieuw.slice(nieuw.length - na.length), 'older releases changed').toBe(na);
  return nieuw
    .slice(voor.length, nieuw.length - na.length)
    .split('\n')
    .filter((regel) => regel.trim() !== '');
}

describe('template-release/AC-2: pnpm template:release merges the fragments', () => {
  test('template-release/AC-2: three fragments become one release section under [Unreleased], without empty subheadings', () => {
    const root = template();

    const uit = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(uit.status, uit.uit).toBe(0);
    expect(nieuweSectie(ORIGINEEL, lees(root, CHANGELOG))).toStrictEqual([
      '## [0.3.0] - 2026-12-01',
      '### Added',
      '- New B.',
      '- New C.',
      '### Fixed',
      '- Fix A.',
      '### When updating',
      '- Do A.',
    ]);
  });

  test('template-release/AC-2: TEMPLATE_VERSION becomes 0.3.0, the fragments are gone and README.md stays', () => {
    const root = template();

    draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(lees(root, VERSIE_BESTAND)).toBe(versieTekst('0.3.0'));
    expect(readdirSync(`${root}/${FRAGMENTEN}`)).toStrictEqual(['README.md']);
  });

  test('template-release/AC-2: releasesUit on the new list gives 0.3.0 with exactly the note of a first', () => {
    const root = template();

    draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    const lijst = releasesUit(lees(root, CHANGELOG));
    expect(lijst.map(({ versie, datum }) => ({ versie, datum }))).toStrictEqual([
      { versie: '0.3.0', datum: '2026-12-01' },
      { versie: '0.2.0', datum: '2026-11-18' },
      { versie: '0.1.0', datum: '2026-11-15' },
    ]);
    expect(lijst[0]?.notities.map(schoon)).toStrictEqual(['Do A.']);
  });

  test('template-release/AC-2: the order of the items follows the file name, also when the names are arranged differently', () => {
    const root = template({
      fragmenten: { 'z-last.md': fragment('added', ['Z.']), 'a-first.md': fragment('added', ['A.']) },
    });

    draai(RELEASE_SCRIPT, ['0.2.1', '--datum', '2026-12-01'], { cwd: root });

    expect(nieuweSectie(ORIGINEEL, lees(root, CHANGELOG))).toStrictEqual([
      '## [0.2.1] - 2026-12-01',
      '### Added',
      '- A.',
      '- Z.',
    ]);
  });

  test('template-release/AC-2: all five kinds come in the fixed order, without --datum with the date of today', () => {
    const root = template({
      fragmenten: {
        'a-documentation.md': fragment('documentation', ['Doc.']),
        'b-removed.md': fragment('removed', ['Gone.']),
        'c-fixed.md': fragment('fixed', ['Solved.']),
        'd-changed.md': fragment('changed', ['Different.']),
        'e-added.md': fragment('added', ['Extra.']),
      },
    });

    const uit = draai(RELEASE_SCRIPT, ['0.2.1'], { cwd: root });

    expect(uit.status, uit.uit).toBe(0);
    const sectie = nieuweSectie(ORIGINEEL, lees(root, CHANGELOG));
    expect(vandaag().map((datum) => `## [0.2.1] - ${datum}`)).toContain(sectie[0]);
    expect(sectie.slice(1)).toStrictEqual([
      '### Added',
      '- Extra.',
      '### Changed',
      '- Different.',
      '### Fixed',
      '- Solved.',
      '### Removed',
      '- Gone.',
      '### Documentation',
      '- Doc.',
    ]);
  });

  test('template-release/AC-2: the script does not commit, tag or push; it changes only the list, the version and the fragments', () => {
    const root = template({ metGit: true });
    const commitsVoor = git(root, 'rev-list', '--all', '--count');

    const uit = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(uit.status, uit.uit).toBe(0);
    expect(git(root, 'rev-list', '--all', '--count')).toBe(commitsVoor);
    expect(git(root, 'tag')).toBe('');
    // `git()` trims the output, so the first porcelain line loses its leading space: compare line by line, trimmed.
    const status = git(root, 'status', '--porcelain')
      .split('\n')
      .map((regel) => regel.trim())
      .toSorted();
    expect(status).toStrictEqual([
      `D ${FRAGMENTEN}/a.md`,
      `D ${FRAGMENTEN}/b.md`,
      `D ${FRAGMENTEN}/c.md`,
      `M ${CHANGELOG}`,
      `M ${VERSIE_BESTAND}`,
    ]);
  });

  test('template-release/AC-2: the [Unreleased] block stays the sentence without a list item', () => {
    const root = template();

    draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(lees(root, CHANGELOG)).toContain(`## [Unreleased]\n\n${UNRELEASED_ZIN}\n\n## [0.3.0] - 2026-12-01`);
  });

  test('template-release/AC-2: only a patch raise without a note is allowed', () => {
    const root = template({ fragmenten: { 'b.md': FRAGMENT_B } });

    const uit = draai(RELEASE_SCRIPT, ['0.2.1', '--datum', '2026-12-01'], { cwd: root });

    expect(uit.status, uit.uit).toBe(0);
    expect(lees(root, VERSIE_BESTAND)).toBe(versieTekst('0.2.1'));
  });

  test('template-release/AC-2: importing the script does nothing, not even with fragments in the worktree', () => {
    const root = template();
    const voor = mapInhoud(root);

    const uit = importeer(RELEASE_SCRIPT, root);

    expect(uit.status, uit.uit).toBe(0);
    expect(mapInhoud(root)).toStrictEqual(voor);
  });
});

// --- AC-3: refusing without changing anything ------------------------------------------------------------------------

const KAPOT = JSON.stringify({ onderhoud: 'broken', template: { repository: 'acme/template' } });
const ALLEEN_NOTITIE = { 'a.md': FRAGMENT_A };

interface Geval {
  naam: string;
  versie: string;
  opzet: Opzet;
  /** Text that must be in the message, or a pattern. */
  melding: RegExp | string;
}

describe('template-release/AC-3: refusing with exit 1 and not a single file changed', () => {
  test.each<Geval>([
    { naam: 'no semver', versie: 'abc', opzet: {}, melding: /version/i },
    { naam: 'a version with only two parts', versie: '0.3', opzet: {}, melding: /version/i },
    { naam: 'a version with a prefix', versie: 'v0.3.0', opzet: {}, melding: /version/i },
    { naam: 'a version equal to TEMPLATE_VERSION', versie: '0.2.0', opzet: {}, melding: /version/i },
    { naam: 'a lower version', versie: '0.1.9', opzet: {}, melding: /version/i },
    {
      naam: 'only the patch number raised for a fragment with "When updating"',
      versie: '0.2.1',
      opzet: { fragmenten: ALLEEN_NOTITIE },
      melding: /When updating/,
    },
    { naam: 'no fragments', versie: '0.3.0', opzet: { fragmenten: {} }, melding: /fragment/i },
    {
      naam: 'a fragment with an unknown kind',
      versie: '0.3.0',
      opzet: { fragmenten: { 'broken.md': '---\nkind: new\n---\n\n- Something.\n' } },
      melding: 'broken.md',
    },
    {
      naam: 'a fragment without a list item',
      versie: '0.3.0',
      opzet: { fragmenten: { 'empty.md': '---\nkind: fixed\n---\n\nText.\n' } },
      melding: 'empty.md',
    },
    {
      naam: 'a fragment without front matter',
      versie: '0.3.0',
      opzet: { fragmenten: { 'bare.md': '- Something.\n' } },
      melding: 'bare.md',
    },
    {
      naam: 'run in an app (no onderhoud)',
      versie: '0.3.0',
      opzet: { gates: GATES_APP },
      melding: /template|onderhoud/i,
    },
    {
      naam: 'an onderhoud with an invalid shape',
      versie: '0.3.0',
      opzet: { gates: KAPOT },
      melding: onderhoudMelding('broken'),
    },
  ])('template-release/AC-3: $naam', ({ versie, opzet, melding }) => {
    const root = template(opzet);
    const voor = mapInhoud(root);

    const uit = draai(RELEASE_SCRIPT, [versie, '--datum', '2026-12-01'], { cwd: root });

    expect(uit.status, uit.uit).toBe(1);
    expect(uit.uit).toContain('✗ template:release:');
    if (typeof melding === 'string') expect(uit.uit).toContain(melding);
    else expect(uit.uit).toMatch(melding);
    expect(mapInhoud(root)).toStrictEqual(voor);
  });

  test('template-release/AC-3: a fragment directory with only a README counts as no fragments', () => {
    const root = template({ fragmenten: {} });
    expect(readdirSync(`${root}/${FRAGMENTEN}`)).toStrictEqual(['README.md']);

    const uit = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(uit.status, uit.uit).toBe(1);
  });
});

// --- schaduwmodus/AC-10: a filled registry refuses the release (ADR 0106 point 8) ------------------------------------

const SCHADUW_REGEL = {
  naam: 'trial',
  soort: 'hook',
  spec: 'docs/template/specs/x.md',
  rids: ['R-WEB-01'],
  start: '2026-11-20',
  eind: '2026-12-01',
  drempel: { hard: 'a', aanpassen: 'b', verwijderen: 'c' },
  aangepast: 0,
};

describe('schaduwmodus/AC-10: template:release refuses a filled shadow registry', () => {
  test('schaduwmodus/AC-10: with a check in .kit/schaduw.json it refuses without changing anything; with [] the release goes through', () => {
    const root = template();
    schrijf(root, {
      '.kit/schaduw.json': `${JSON.stringify([SCHADUW_REGEL, { ...SCHADUW_REGEL, naam: 'second' }])}\n`,
    });
    const voor = mapInhoud(root);

    const geweigerd = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(geweigerd.uit).toContain(
      '✗ template:release: .kit/schaduw.json holds 2 check(s) (trial, second); an app gets no check in shadow, take the decision first (ADR 0106 point 8)',
    );
    expect(geweigerd.status, geweigerd.uit).toBe(1);
    expect(mapInhoud(root)).toStrictEqual(voor);
    expect(lees(root, CHANGELOG)).toBe(ORIGINEEL);
    expect(lees(root, VERSIE_BESTAND)).toBe(versieTekst('0.2.0'));

    schrijf(root, { '.kit/schaduw.json': '[]\n' });
    const door = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });
    expect(door.status, door.uit).toBe(0);
    expect(lees(root, VERSIE_BESTAND)).toBe(versieTekst('0.3.0'));
  });
});

// --- schaduwmodus/AC-18: a registry that is not a JSON list refuses the release (B-9) --------------------------------

describe('schaduwmodus/AC-18: template:release refuses a registry that is no JSON list', () => {
  test.each([
    ['an object', '{}\n'],
    ['invalid JSON', '{'],
  ])('schaduwmodus/AC-18: with %s in .kit/schaduw.json it refuses and everything stays unchanged', (_naam, inhoud) => {
    const root = template();
    schrijf(root, { '.kit/schaduw.json': inhoud });
    const voor = mapInhoud(root);

    const geweigerd = draai(RELEASE_SCRIPT, ['0.3.0', '--datum', '2026-12-01'], { cwd: root });

    expect(geweigerd.uit).toContain(
      '✗ template:release: .kit/schaduw.json is no JSON list; fix the registry before the release (ADR 0106 point 8)',
    );
    expect(geweigerd.status, geweigerd.uit).toBe(1);
    expect(mapInhoud(root)).toStrictEqual(voor);
    expect(lees(root, CHANGELOG)).toBe(ORIGINEEL);
    expect(lees(root, VERSIE_BESTAND)).toBe(versieTekst('0.2.0'));
  });
});
