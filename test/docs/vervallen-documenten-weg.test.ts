import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
// CHANGED (english-conversion-docs/AC-3): the bilingual patterns below are proven on samples via expectAbsent
import { expectAbsent } from '../support/absence.ts';

// docs/template/specs/vervallen-documenten-weg.md, PR 1 (AC-1 to AC-5 and AC-7): withdrawn template documents are gone,
// their living ACs live in a living spec, and nothing refers to the deleted document any more. AC-6 (the check) is PR 2.
// The greps exclude this file itself (pathspec): it contains the search patterns.

const REPO = path.resolve(import.meta.dirname, '../..');
const ZICHZELF = ':!test/docs/vervallen-documenten-weg.test.ts';
// The part T fixture of the English conversion quotes this file's own search patterns and samples as kept units,
// so it is excluded for the same reason as ZICHZELF. Exactly this one file: not the directory, not other fixtures.
const FIXTURE_T = ':!test/scripts/fixtures/english-conversion/strings/t.json';
const UITZONDERINGEN = [
  ':!docs/template-changelog.md',
  ':!docs/template/specs/vervallen-documenten-weg.md',
  ZICHZELF,
  FIXTURE_T,
];
const AC1_PADEN = ['test', 'rails', 'scripts', ZICHZELF, FIXTURE_T];

function lees(pad: string): string {
  return readFileSync(path.join(REPO, pad), 'utf8');
}

/** `git grep --untracked`: a new file not yet added also counts. Exit 1 is no hit. */
function gitGrep(args: string[], paden: string[]): string[] {
  try {
    const uit = execFileSync('git', ['grep', '--untracked', '-n', '-I', ...args, '--', ...paden], {
      cwd: REPO,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return uit.split('\n').filter((regel) => regel !== '');
  } catch (error) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'status') === 1) return [];
    throw error;
  }
}

/** An empty list, or the hits as a readable failure. */
function treffers(lijst: string[]): string[] {
  return lijst.slice(0, 40);
}

const SPECS = [
  'adr-herzien-markering',
  'agent-merge-bytegrens',
  'agent-merge-niet-kritiek',
  'agent-token',
  'document-status-lokaal',
  'rolhek-effect',
  'rolhek-vooraf-krimp',
  'spec-en-bouw-in-een-pr',
  'specplicht',
];
const NAMESPACES = [
  'adr-herzien',
  'agent-merge-bytegrens',
  'agent-merge-niet-kritiek',
  'agent-token',
  'document-status-lokaal',
  'rolhek-effect',
  'rolhek-vooraf-krimp',
  'spec-en-bouw',
  'specplicht',
];
const ADR_0066 = 'docs/template/adr/0066-schrijfgrens-op-effect.md';

// The move table (How it works): target id and the test files that now prove or name it.
const HOOKS = 'test/hooks';
const VERHUIZING: [string, string[]][] = [
  ['rolhek-vooraf/AC-1', [`${HOOKS}/rolhek-padcorpus-vooraf.test.ts`, `${HOOKS}/rolhek-padcorpus.ts`]],
  ['rolhek-vooraf/AC-2', [`${HOOKS}/rolhek-gh-allowlist.test.ts`, `${HOOKS}/rolhek-zelfladend.test.ts`]],
  ['rolhek-vooraf/AC-3', [`${HOOKS}/rolhek-zelfladend.test.ts`, `${HOOKS}/shell-glob-klasse-bash.test.ts`]],
  ['rolhek-vooraf/AC-4', [`${HOOKS}/rolhek-gh-allowlist.test.ts`]],
  ['rolhek-vooraf/AC-5', [`${HOOKS}/laden-commondir.test.ts`]],
  ['rolhek-vooraf/AC-6', [`${HOOKS}/rolhek-verse-main.test.ts`, `${HOOKS}/werkstraat.test.ts`]],
  ['sandbox-plaatshouders/AC-1', [`${HOOKS}/sandbox-plaatshouders.test.ts`]],
  ['sandbox-plaatshouders/AC-2', [`${HOOKS}/sandbox-plaatshouders.test.ts`]],
  ['sandbox-plaatshouders/AC-3', [`${HOOKS}/sandbox-plaatshouders.test.ts`]],
  ['sandbox-plaatshouders/AC-4', [`${HOOKS}/sandbox-plaatshouders.test.ts`]],
  ['sandbox-plaatshouders/AC-5', [`${HOOKS}/sandbox-plaatshouders.test.ts`]],
  ['agent-samenvoegen/AC-8', ['test/scripts/pr-merge.test.ts']],
  ['agent-samenvoegen/AC-9', [`${HOOKS}/rolhek-pr-merge.test.ts`]],
  ['agent-samenvoegen/AC-10', ['test/scripts/pr-merge-omvang-steekproef.test.ts']],
  ['agent-samenvoegen/AC-11', ['test/docs/geen-externe-review-docs.test.ts']],
  [
    'gebouwd-zonder-nummer/AC-13',
    ['test/rails/spec-en-bouw.test.ts', `${HOOKS}/rolhek-beslisroute.test.ts`, 'test/rails/check-roadmap-bewijsvorm.test.ts'],
  ],
  ['gebouwd-zonder-nummer/AC-14', ['test/rails/spec-en-bouw.test.ts']],
];
const DOELSPECS = ['rolhek-vooraf', 'sandbox-plaatshouders', 'agent-samenvoegen', 'gebouwd-zonder-nummer'];

function specPad(naam: string): string {
  return `docs/template/specs/${naam}.md`;
}

function escape(tekst: string): string {
  return tekst.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`);
}

/** The target id as a whole word: not stuck to a letter, digit or hyphen (so AC-1 is not AC-10). */
function heelWoord(id: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9-])${escape(id)}(?![A-Za-z0-9])`);
}

// --- AC-1 -----------------------------------------------------------------------------------------------------------------------

describe('vervallen-documenten-weg/AC-1 move', () => {
  test.each(VERHUIZING.map(([id]) => id))('vervallen-documenten-weg/AC-1: %s is an AC line in its target spec', (id) => {
    const [naam = ''] = id.split('/');
    expect(existsSync(path.join(REPO, specPad(naam))), `${specPad(naam)} exists`).toBe(true);
    const regels = lees(specPad(naam)).split('\n');
    expect(
      regels.some((regel) => regel.startsWith(`- **${id}**`)),
      `AC line "- **${id}**" in ${specPad(naam)}`,
    ).toBe(true);
  });

  test.each(VERHUIZING.flatMap(([id, bestanden]) => bestanden.map((bestand): [string, string] => [id, bestand])))(
    'vervallen-documenten-weg/AC-1: %s is a whole word in %s',
    (id, bestand) => {
      expect(existsSync(path.join(REPO, bestand)), `${bestand} exists`).toBe(true);
      expect(heelWoord(id).test(lees(bestand)), `${id} in ${bestand}`).toBe(true);
    },
  );

  test('vervallen-documenten-weg/AC-1: no reference left to the four old namespaces in test, rails and scripts', () => {
    const uit = gitGrep(
      [
        '-F',
        '-e',
        'rolhek-vooraf-krimp/AC',
        '-e',
        'rolhek-effect/AC',
        '-e',
        'agent-merge-niet-kritiek/AC',
        '-e',
        'spec-en-bouw/AC',
      ],
      AC1_PADEN,
    );
    expect(treffers(uit)).toEqual([]);
  });

  test('vervallen-documenten-weg/AC-1: the grep exclusions are exactly the changelog, the spec, this file and the part T fixture', () => {
    const verwacht = [
      ':!docs/template-changelog.md',
      ':!docs/template/specs/vervallen-documenten-weg.md',
      ':!test/docs/vervallen-documenten-weg.test.ts',
      ':!test/scripts/fixtures/english-conversion/strings/t.json',
    ];
    expect(UITZONDERINGEN).toEqual(verwacht);
    expect(AC1_PADEN.filter((p) => p.startsWith(':'))).toEqual(verwacht.slice(2));
    // A literal exclusion pathspec covers the path itself and everything below it.
    const uitgesloten = (bestand: string): boolean =>
      [...UITZONDERINGEN, ...AC1_PADEN].some((p) => p.startsWith(':!') && (bestand === p.slice(2) || bestand.startsWith(`${p.slice(2)}/`)));
    const strings = 'test/scripts/fixtures/english-conversion/strings';
    expect(uitgesloten(`${strings}/t.json`)).toBe(true);
    for (const ander of ['s.json', 'v.json', 'z.json', 'z-form-nl.yml']) {
      expect(uitgesloten(`${strings}/${ander}`), `${ander} is not excluded`).toBe(false);
    }
  });
});

// --- AC-2 -----------------------------------------------------------------------------------------------------------------------

function statusVan(naam: string): string {
  const kop = /^---\n([\s\S]*?)\n---/.exec(lees(specPad(naam)));
  const regel = (kop?.[1] ?? '').split('\n').find((r) => r.startsWith('status:'));
  return (regel ?? '').slice('status:'.length).trim();
}

function baselineSleutels(): string[] {
  const json: unknown = JSON.parse(lees('.kit/baseline.json'));
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('.kit/baseline.json is not an object');
  return Object.values(json).flatMap((lijst) => (Array.isArray(lijst) ? lijst.map(String) : []));
}

describe('vervallen-documenten-weg/AC-2 status', () => {
  // CHANGED (gebouwd-zonder-nummer/AC-27, ADR 0104): every `status: gebouwd` was converted to `goedgekeurd`;
  // "gebouwd" follows from the AC coverage.
  // CHANGED (english-conversion-docs/AC-14): one expected status word per row; deel M translates sandbox-plaatshouders (approved)
  // CHANGED (english-conversion-docs/AC-13): deel L translates rolhek-vooraf (approved)
  test.each([
    ['rolhek-vooraf', /^approved\b/],
    ['sandbox-plaatshouders', /^approved\b/],
  ])('vervallen-documenten-weg/AC-2: %s has the expected status word', (naam, verwacht) => {
    expect(statusVan(naam)).toMatch(verwacht);
  });

  test.each(['agent-samenvoegen', 'gebouwd-zonder-nummer'])(
    'vervallen-documenten-weg/AC-2: %s has no AC line with (not yet built) right after the id',
    (naam) => {
      // CHANGED (english-conversion-docs/AC-3): also catch the English "(not yet built)" right after the id; pattern proven on samples
      expectAbsent(lees(specPad(naam)), /^- \*\*[^*]+\*\*\s*\((nog niet gebouwd|not yet built)\)/m, {
        recognizes: ['- **x/AC-1** (nog niet gebouwd) text', '- **x/AC-1** (not yet built) text'],
        allows: ['- **x/AC-1** — Given … (not yet built)', '- **x/AC-1** — Given … (nog niet gebouwd)'],
      });
    },
  );

  test('vervallen-documenten-weg/AC-2: docsViolations gives no docs:ac: for the four target specs, and the baseline has none', async () => {
    const sleutels = (await docsViolations(REPO)).map(({ key }) => key);
    for (const naam of DOELSPECS) {
      const voorvoegsel = `docs:ac:${naam}:`;
      expect(
        sleutels.filter((sleutel) => sleutel.startsWith(voorvoegsel)),
        `docsViolations for ${naam}`,
      ).toEqual([]);
      expect(
        baselineSleutels().filter((sleutel) => sleutel.startsWith(voorvoegsel)),
        `baseline for ${naam}`,
      ).toEqual([]);
    }
  });
});

// --- AC-3 -----------------------------------------------------------------------------------------------------------------------

// CHANGED (english-conversion-docs/AC-3): bilingual status pattern; ADRs write `Status:`, so case-insensitive
const STATUS_VERVALLEN = /^status: (vervallen|vervangen door|withdrawn|superseded by)/im;

describe('vervallen-documenten-weg/AC-3 deletion', () => {
  test.each([...SPECS.map(specPad), ADR_0066])('vervallen-documenten-weg/AC-3: %s does not exist', (pad) => {
    expect([pad].filter((bestand) => existsSync(path.join(REPO, bestand)))).toEqual([]);
  });

  test('vervallen-documenten-weg/AC-3: no document in docs/template with status withdrawn or superseded by', () => {
    // CHANGED (english-conversion-docs/AC-3): bilingual pattern (Dutch and English), one constant for the grep and the sample
    // proof; the proof runs first (the empty text has no hit), so a hit fails on `treffers` with its path and line.
    // AC text holds.
    expectAbsent('', STATUS_VERVALLEN, {
      recognizes: ['status: withdrawn', 'Status: superseded by 0099', 'Status: vervangen door 0099', 'status: vervallen'],
      allows: ['status: approved', 'Status: accepted', 'Status: geaccepteerd', 'text status: withdrawn'],
    });
    const uit = gitGrep(['-i', '-E', '-e', STATUS_VERVALLEN.source], ['docs/template']);
    expect(treffers(uit)).toEqual([]);
  });
});

// --- AC-4 -----------------------------------------------------------------------------------------------------------------------

/** Per deleted spec the path, per namespace the AC reference, and the ADR file name. */
const ZOEKPATRONEN = [...SPECS.map((naam) => `specs/${naam}.md`), ...NAMESPACES.map((ns) => `${ns}/AC-`), '0066-schrijfgrens'];

/**
 * `spec <naam>` (name optionally in backticks, not followed by a letter, digit or `-`), with whether the mention
 * is history: on a line that starts with `Herzien:` or `Revised:`, or on a continuation line of it (up to the next empty line).
 * CHANGED (english-conversion-docs/AC-3): `Revised:` is the English label of `Herzien:`.
 */
function vermeldingen(tekst: string): { naam: string; historie: boolean }[] {
  const patroon = new RegExp(`(?<![A-Za-z0-9])spec\\s+\`?(${SPECS.map(escape).join('|')})\`?(?![A-Za-z0-9-])`, 'gi');
  const regels = tekst.split('\n');
  const inHerzien: boolean[] = [];
  let open = false;
  for (const regel of regels) {
    if (regel.trim() === '') open = false;
    else if (/^(Herzien|Revised):/.test(regel)) open = true; // CHANGED (english-conversion-docs/AC-3): both labels
    // CHANGED (english-conversion-docs/AC-5, D16): a verbatim file holds a revision paragraph as one JSON string on
    // one line; only that line is history, the next string is not.
    inHerzien.push(open || /^\s*"(Status: \w+ )?(Herzien|Revised):/.test(regel));
  }
  return [...tekst.matchAll(patroon)].map((m) => ({
    naam: m[1] ?? '',
    historie: inHerzien[tekst.slice(0, m.index).split('\n').length - 1] ?? false,
  }));
}

describe('vervallen-documenten-weg/AC-4 references', () => {
  test('vervallen-documenten-weg/AC-4 (a): no path, namespace AC or ADR file name of a deleted document in the repo', () => {
    const args = ZOEKPATRONEN.flatMap((patroon) => ['-e', patroon]);
    expect(treffers(gitGrep(['-F', ...args], ['.', ...UITZONDERINGEN]))).toEqual([]);
  });

  // CHANGED (english-conversion-docs/AC-3): the title names the English label `Revised:` next to `Herzien:`. AC text holds.
  test('vervallen-documenten-weg/AC-4 (b): a mention "spec <naam>" of a deleted spec is only in a Herzien: or Revised: line', () => {
    const kandidaten = new Set<string>();
    for (const naam of SPECS) {
      for (const regel of gitGrep(['-l', '-i', '-F', '-e', naam], ['.', ...UITZONDERINGEN])) kandidaten.add(regel);
    }
    const fouten: string[] = [];
    for (const bestand of [...kandidaten].sort()) {
      // `-n` is passed to gitGrep, but `-l` drops the line number: the line is only the path.
      for (const { naam, historie } of vermeldingen(lees(bestand))) {
        if (!historie) fouten.push(`${bestand}: spec ${naam} outside a Herzien: or Revised: line`);
      }
    }
    expect(treffers(fouten)).toEqual([]);
  });

  test('vervallen-documenten-weg/AC-4 (b): the mention rule recognizes the forms from the spec (self-test)', () => {
    expect(vermeldingen('see spec agent-token (withdrawn)')).toEqual([{ naam: 'agent-token', historie: false }]);
    expect(vermeldingen('Herzien: 2026-11-17: zie spec agent-token')).toEqual([{ naam: 'agent-token', historie: true }]);
    expect(vermeldingen('Herzien: 2026-11-17: zie\nspec agent-token\n\nspec specplicht')).toEqual([
      { naam: 'agent-token', historie: true },
      { naam: 'specplicht', historie: false },
    ]);
    expect(vermeldingen('Herzien: a\nHerzien: zie spec `specplicht` en meer')).toEqual([{ naam: 'specplicht', historie: true }]);
    // CHANGED (english-conversion-docs/AC-3): the English label `Revised:` counts as history, including its continuation lines
    expect(vermeldingen('Revised: 2026-12-06: see spec agent-token')).toEqual([{ naam: 'agent-token', historie: true }]);
    expect(vermeldingen('Revised: 2026-12-06: see\nspec agent-token\n\nspec specplicht')).toEqual([
      { naam: 'agent-token', historie: true },
      { naam: 'specplicht', historie: false },
    ]);
    expect(vermeldingen('see spec agent-token (revised: later)')).toEqual([{ naam: 'agent-token', historie: false }]);
    // CHANGED (english-conversion-docs/AC-5): a revision paragraph as one JSON string of a verbatim file is history, only
    // on its own line; another string, also the next line, is not
    expect(vermeldingen('  "Revised: 2026-11-19: see spec agent-token",\n  "spec specplicht"')).toEqual([
      { naam: 'agent-token', historie: true },
      { naam: 'specplicht', historie: false },
    ]);
    expect(vermeldingen('  "Status: accepted Revised: 2026-11-19: spec agent-token"')).toEqual([
      { naam: 'agent-token', historie: true },
    ]);
    expect(vermeldingen('  "see spec agent-token, Revised: later"')).toEqual([{ naam: 'agent-token', historie: false }]);
    expect(vermeldingen('see Spec Agent-Token')).toHaveLength(1);
    expect(vermeldingen('see spec agent-token-extra')).toEqual([]);
    expect(vermeldingen('see spec specplichtig')).toEqual([]);
    expect(vermeldingen('see spec agent-samenvoegen')).toEqual([]);
  });
});

// --- AC-5 -----------------------------------------------------------------------------------------------------------------------

describe('vervallen-documenten-weg/AC-5 messages', () => {
  test('vervallen-documenten-weg/AC-5: zelfladend.mjs holds (spec rolhek-vooraf AC-3) exactly six times', () => {
    const tekst = lees('rails/hooks/lib/zelfladend.mjs');
    expect(tekst.split('(spec rolhek-vooraf AC-3)').length - 1).toBe(6);
  });
});

// --- AC-7 -----------------------------------------------------------------------------------------------------------------------

describe('vervallen-documenten-weg/AC-7 green', () => {
  test('vervallen-documenten-weg/AC-7: docsViolations on the repo gives no key outside the baseline', async () => {
    const bekend = new Set(baselineSleutels());
    const sleutels = (await docsViolations(REPO)).map(({ key }) => key);
    expect(sleutels.filter((sleutel) => !bekend.has(sleutel))).toEqual([]);
  });

  test('vervallen-documenten-weg/AC-7: no baseline key names a deleted spec or ADR 0066', () => {
    const slecht = baselineSleutels().filter(
      (sleutel) =>
        sleutel.includes('0066-schrijfgrens') ||
        SPECS.some((naam) => sleutel.includes(`specs/${naam}.md`) || sleutel.startsWith(`docs:ac:${naam}:`)) ||
        NAMESPACES.some((ns) => sleutel.startsWith(`docs:ac:${ns}:`)),
    );
    expect(slecht).toEqual([]);
  });
});
