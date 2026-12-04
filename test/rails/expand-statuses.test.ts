import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { dekkingVanSpec, eigenaarStatus, specNamen, vervallenAcs } from '../../rails/hooks/lib/ac-dekking.mjs';
import { specViolations as acToetsViolations } from '../../scripts/kit/ac-toets.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { adrs, specs } from '../../scripts/kit/feiten-secties.mjs';
import { adrOverzicht, specsOverzicht } from '../../scripts/kit/feiten-tekst.mjs';
import { foutcodeStatusViolations } from '../../scripts/kit/foutcode-status.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { fase } from '../../scripts/kit/new-resource.mjs';
import { specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';
import { zonderPromptViolations } from '../../scripts/kit/zonder-prompt.mjs';
import { git, maakRepo, ruimOp } from './schaduw-kit';

// Spec english-conversion-expand, deel C (statuses everywhere else): AC-8 every reader of a spec or ADR status accepts the
// English word and gives the Dutch result; AC-9 the double run of check-docs and feiten specs on a g2Copy corpus. The Dutch
// and English test data lives in the fixture files of test/scripts/fixtures/english-conversion/expand/deel-c/; this file
// holds none. The reader `check-new-resource` has no function of its own for its status rewrite (see the report).
const FIXTURES = path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/expand/deel-c');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

type Pairs = [english: string, dutch: string][];
interface Cases {
  specStatus: Pairs;
  adrStatus: Pairs;
  unknownSpec: string[];
  unknownAdr: string[];
  unknownDutchSpec: string;
  unknownDutchAdr: string;
}
interface Corpus {
  specs: [name: string, status: string][];
  adrs: [number: string, status: string][];
}
const CASES = unsafeCast<Cases>(JSON.parse(fixture('cases.json')), 'fixture cases.json has the shape of Cases');
const CORPUS = unsafeCast<Corpus>(JSON.parse(fixture('corpus.json')), 'fixture corpus.json has the shape of Corpus');

const specText = (status: string): string => fixture('spec.md').replace('{{status}}', status);
const adrText = (status: string): string => fixture('adr.md').replace('{{status}}', status);
const SPEC = 'docs/template/specs/demo.md';
const ADR_DIR = 'docs/template/adr';
const ADR = `${ADR_DIR}/0012-demo.md`;
const STATUS_CONCEPTS = ['specStatus', 'adrStatus'];

const keyed = (violations: readonly { key: string }[]): string[] => violations.map((v) => v.key).sort();

// --- ac-dekking (AC-8) --------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-8: ac-dekking', () => {
  test('english-conversion-expand/AC-8: eigenaarStatus reads an English spec status as its Dutch word', () => {
    for (const [english, dutch] of CASES.specStatus) {
      expect(eigenaarStatus(specText(dutch)), `Dutch ${dutch}`).toBe(dutch);
      expect(eigenaarStatus(specText(english)), `English ${english}`).toBe(dutch);
    }
  });

  test('english-conversion-expand/AC-8: an unknown English status is no owner status, as an unknown Dutch one is not', () => {
    expect(eigenaarStatus(specText(CASES.unknownDutchSpec))).toBeUndefined();
    for (const unknown of CASES.unknownSpec) expect(eigenaarStatus(specText(unknown)), unknown).toBeUndefined();
  });

  test('english-conversion-expand/AC-8: dekkingVanSpec gives the same coverage for an English status', () => {
    const files = ['test/demo.test.ts'];
    const boom = { bestanden: files, lees: (file: string) => (file === files[0] ? '// demo/AC-1\n' : null) };
    for (const [english, dutch] of CASES.specStatus) {
      const expected = dekkingVanSpec({ file: SPEC, text: specText(dutch) }, boom);
      expect(dekkingVanSpec({ file: SPEC, text: specText(english) }, boom), english).toStrictEqual(expected);
    }
    expect(dekkingVanSpec({ file: SPEC, text: specText('approved') }, boom).stand).toBe('gebouwd');
  });

  test('english-conversion-expand/AC-8: an AC withdrawn by an ADR counts for an English accepted ADR only', () => {
    const text = fixture('spec-withdrawn-ac.md');
    const eigen = specNamen(SPEC, text).eigen;
    const withdrawn = (status: string) => [
      ...vervallenAcs({ file: SPEC, text, eigen }, [SPEC, ADR], (file) => (file === ADR ? adrText(status) : text)),
    ];
    expect(withdrawn('geaccepteerd')).toStrictEqual(['AC-1']);
    expect(withdrawn('accepted')).toStrictEqual(['AC-1']);
    expect(withdrawn('proposed')).toStrictEqual(withdrawn('voorgesteld'));
    expect(withdrawn('accept')).toStrictEqual(withdrawn(CASES.unknownDutchAdr));
  });
});

// --- check-docs (AC-8) --------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-8: check-docs', () => {
  const STATUS_KEY = /:(?:status|vervallen-in-template)$/;
  let kinds: Map<string, string[]>;
  const specFile = (side: string, status: string) => `docs/template/specs/${side}-${status.replaceAll(' ', '-')}.md`;
  const adrFile = (index: number, side: string) => `${ADR_DIR}/${String(9000 + index)}-${side}.md`;

  beforeAll(async () => {
    const files: Record<string, string> = {};
    CASES.specStatus.forEach(([english, dutch]) => {
      files[specFile('en', english)] = specText(english);
      files[specFile('nl', dutch)] = specText(dutch);
    });
    for (const unknown of [...CASES.unknownSpec, CASES.unknownDutchSpec])
      files[specFile('unknown', unknown)] = specText(unknown);
    const adrStatuses: [string, string][] = [
      ...CASES.adrStatus.flatMap(([english, dutch]): [string, string][] => [
        ['en', english],
        ['nl', dutch],
      ]),
      ...[...CASES.unknownAdr, CASES.unknownDutchAdr].map((unknown): [string, string] => ['unknown', unknown]),
    ];
    adrStatuses.forEach(([side, status], index) => {
      files[adrFile(index, side)] = adrText(status);
    });
    const dir = maakRepo({ extraBestanden: files });
    kinds = new Map();
    for (const violation of await docsViolations(dir)) {
      if (!STATUS_KEY.test(violation.key)) continue;
      const [, file = '', kind = ''] = /^docs:(.+):([\w-]+)$/.exec(violation.key) ?? [];
      kinds.set(file, [...(kinds.get(file) ?? []), kind].sort());
    }
    adrStatuses.forEach(([side, status], index) =>
      kinds.set(`adr ${side} ${status}`, kinds.get(adrFile(index, side)) ?? []),
    );
    CASES.specStatus.forEach(([english, dutch]) => {
      kinds.set(`spec en ${english}`, kinds.get(specFile('en', english)) ?? []);
      kinds.set(`spec nl ${dutch}`, kinds.get(specFile('nl', dutch)) ?? []);
    });
    for (const unknown of [...CASES.unknownSpec, CASES.unknownDutchSpec])
      kinds.set(`spec unknown ${unknown}`, kinds.get(specFile('unknown', unknown)) ?? []);
  }, 120_000);
  afterAll(ruimOp);

  test('english-conversion-expand/AC-8: a spec with an English status gets the violations of its Dutch form', () => {
    for (const [english, dutch] of CASES.specStatus)
      expect(kinds.get(`spec en ${english}`), english).toStrictEqual(kinds.get(`spec nl ${dutch}`));
    expect(kinds.get('spec nl vervallen')).toStrictEqual(['vervallen-in-template']);
    expect(kinds.get('spec en withdrawn')).toStrictEqual(['vervallen-in-template']);
    expect(kinds.get('spec en approved')).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-8: an ADR with an English status gets the violations of its Dutch form', () => {
    for (const [english, dutch] of CASES.adrStatus)
      expect(kinds.get(`adr en ${english}`), english).toStrictEqual(kinds.get(`adr nl ${dutch}`));
    expect(kinds.get('adr nl vervangen door 0012')).toStrictEqual(['vervallen-in-template']);
    expect(kinds.get('adr en superseded by 0012')).toStrictEqual(['vervallen-in-template']);
    expect(kinds.get('adr en accepted')).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-8: an unknown English status is refused as an unknown Dutch one is', () => {
    expect(kinds.get(`spec unknown ${CASES.unknownDutchSpec}`)).toStrictEqual(['status']);
    for (const unknown of CASES.unknownSpec)
      expect(kinds.get(`spec unknown ${unknown}`), unknown).toStrictEqual(['status']);
    expect(kinds.get(`adr unknown ${CASES.unknownDutchAdr}`)).toStrictEqual(['status']);
    for (const unknown of CASES.unknownAdr)
      expect(kinds.get(`adr unknown ${unknown}`), unknown).toStrictEqual(['status']);
  });
});

// --- ac-toets and spec-koppen (AC-8) ------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-8: ac-toets and spec-koppen', () => {
  test('english-conversion-expand/AC-8: ac-toets gives the result of the Dutch status, a withdrawn spec needs no Toets', () => {
    for (const [english, dutch] of CASES.specStatus) {
      const expected = acToetsViolations({ file: SPEC, nu: specText(dutch), toen: null }, new Set());
      expect(acToetsViolations({ file: SPEC, nu: specText(english), toen: null }, new Set()), english).toStrictEqual(
        expected,
      );
    }
    expect(acToetsViolations({ file: SPEC, nu: specText('withdrawn'), toen: null }, new Set())).toStrictEqual([]);
    expect(acToetsViolations({ file: SPEC, nu: specText('approved'), toen: null }, new Set())).toHaveLength(1);
  });

  test('english-conversion-expand/AC-8: spec-koppen gives the result of the Dutch status, a withdrawn spec needs no headings', () => {
    for (const [english, dutch] of CASES.specStatus) {
      const expected = specKoppenViolations({ file: SPEC, text: specText(dutch), oud: null });
      expect(specKoppenViolations({ file: SPEC, text: specText(english), oud: null }), english).toStrictEqual(expected);
    }
    expect(specKoppenViolations({ file: SPEC, text: specText('withdrawn'), oud: null })).toStrictEqual([]);
    expect(specKoppenViolations({ file: SPEC, text: specText('approved'), oud: null }).length).toBeGreaterThan(0);
  });
});

// --- feiten-secties and feiten-tekst (AC-8) -----------------------------------------------------------------------------

function lezer(files: Record<string, string>) {
  return {
    lees: (file: string) => files[file] ?? null,
    lijst: (map: string) =>
      Object.keys(files)
        .filter((file) => file.startsWith(`${map}/`) && !file.slice(map.length + 1).includes('/'))
        .map((file) => file.slice(map.length + 1)),
  };
}

describe('english-conversion-expand/AC-8: feiten', () => {
  test('english-conversion-expand/AC-8: feiten-secties lists an English ADR status as its Dutch word', () => {
    for (const [english, dutch] of CASES.adrStatus) {
      const lijst = adrs(lezer({ [ADR]: adrText(english) }), ADR_DIR);
      expect(
        lijst.map((adr) => adr.status),
        english,
      ).toStrictEqual([dutch]);
    }
    expect(adrs(lezer({ [ADR]: adrText('accept') }), ADR_DIR).map((adr) => adr.status)).toStrictEqual(
      adrs(lezer({ [ADR]: adrText(CASES.unknownDutchAdr) }), ADR_DIR).map((adr) => adr.status),
    );
  });

  test('english-conversion-expand/AC-8: feiten-secties lists an English spec status as its Dutch word', () => {
    for (const [english, dutch] of CASES.specStatus) {
      const lijst = specs(lezer({ [SPEC]: specText(english) }), 'docs/template/specs');
      expect(
        lijst.map((spec) => spec.status),
        english,
      ).toStrictEqual([dutch]);
    }
  });

  test('english-conversion-expand/AC-8: feiten-tekst filters ADRs with English statuses as with Dutch ones', () => {
    const nummers = (list: readonly { nummer: string }[]) => list.map((adr) => adr.nummer);
    const pair = (status: string, nummer: string) => ({ nummer, titel: 'demo', status });
    const dutch = CASES.adrStatus.map(([, status], index) => pair(status, String(index + 1).padStart(4, '0')));
    const english = CASES.adrStatus.map(([status], index) => pair(status, String(index + 1).padStart(4, '0')));
    const [nl, en] = [adrOverzicht(dutch, false), adrOverzicht(english, false)];
    expect(nummers(en.lijst)).toStrictEqual(nummers(nl.lijst));
    expect(en.overig).toBe(nl.overig);
    expect(en.volgende).toBe(nl.volgende);
  });

  test('english-conversion-expand/AC-8: feiten-tekst filters specs with English statuses as with Dutch ones', () => {
    const names = (list: readonly { spec: string }[]) => list.map((spec) => spec.spec);
    const pair = (status: string, spec: string) => ({ spec, status });
    const dutch = CASES.specStatus.map(([, status], index) => pair(status, `spec-${String(index)}.md`));
    const english = CASES.specStatus.map(([status], index) => pair(status, `spec-${String(index)}.md`));
    const [nl, en] = [specsOverzicht(dutch, false), specsOverzicht(english, false)];
    expect(names(unsafeCast<{ spec: string }[]>(en.lijst, 'a filtered list'))).toStrictEqual(
      names(unsafeCast<{ spec: string }[]>(nl.lijst, 'a filtered list')),
    );
    expect(unsafeCast<{ overig: string }>(en, 'the filtered overview').overig).toBe(
      unsafeCast<{ overig: string }>(nl, 'the filtered overview').overig,
    );
  });
});

// --- new-resource, foutcode-status, zonder-prompt (AC-8) ----------------------------------------------------------------

const message = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no error';
};

describe('english-conversion-expand/AC-8: new-resource, foutcode-status and zonder-prompt', () => {
  test('english-conversion-expand/AC-8: new-resource builds from an approved spec and refuses a proposed one as before', () => {
    expect(fase(specText('goedgekeurd'), 'demo')).toBe('bouw');
    expect(fase(specText('approved'), 'demo')).toBe('bouw');
    expect(message(() => fase(specText('proposed'), 'demo'))).toBe(message(() => fase(specText('voorstel'), 'demo')));
    expect(message(() => fase(specText('proposed'), 'demo'))).toContain('staat op voorstel');
    expect(message(() => fase(specText('withdrawn'), 'demo'))).toBe(message(() => fase(specText('vervallen'), 'demo')));
  });

  test('english-conversion-expand/AC-8: new-resource refuses an unknown English status as an unknown Dutch one', () => {
    expect(message(() => fase(specText('accept'), 'demo'))).toContain("status 'accept'");
    expect(message(() => fase(specText(CASES.unknownDutchSpec), 'demo'))).toContain(
      `status '${CASES.unknownDutchSpec}'`,
    );
  });

  test('english-conversion-expand/AC-8: foutcode-status skips a withdrawn spec and checks an approved one', () => {
    const run = (status: string) => {
      const file = 'docs/specs/uploads.md';
      return keyed(foutcodeStatusViolations([file], () => fixture('errors-spec.md').replace('{{status}}', status)));
    };
    for (const [english, dutch] of CASES.specStatus) expect(run(english), english).toStrictEqual(run(dutch));
    expect(run('withdrawn')).toStrictEqual([]);
    expect(run('approved')).toStrictEqual(['docs:docs/specs/uploads.md:foutcode-status:FILE_TOO_LARGE']);
  });

  test('english-conversion-expand/AC-8: zonder-prompt reads an English valid ADR and skips an English withdrawn one', () => {
    const settings = JSON.stringify({
      permissions: { allow: [], ask: [], deny: [] },
      sandbox: { autoAllowBashIfSandboxed: true, excludedCommands: ['gh api *'] },
    });
    const adr = 'docs/template/adr/0030-demo.md';
    const run = (status: string) =>
      keyed(
        zonderPromptViolations(['.claude/settings.json', adr], (file) =>
          file === adr ? fixture('prompt-adr.md').replace('{{status}}', status) : settings,
        ),
      );
    expect(run('geaccepteerd')).toStrictEqual(['docs:zonder-prompt:docs/template/adr/0030-demo.md:gh api *']);
    for (const [english, dutch] of CASES.adrStatus) expect(run(english), english).toStrictEqual(run(dutch));
  });
});

// --- the double run (AC-9) -----------------------------------------------------------------------------------------------

type Lang = 'dutch' | 'english';
const copy = (text: string, lang: Lang): string => (lang === 'dutch' ? text : g2Copy(text, STATUS_CONCEPTS));

/** The corpus fixture as repository files, in Dutch or as the g2Copy of the status concepts. */
function corpusFiles(lang: Lang): Record<string, string> {
  const files: Record<string, string> = { 'test/alpha.test.ts': fixture('corpus-test.txt') };
  for (const [name, status] of CORPUS.specs)
    files[`docs/template/specs/${name}.md`] = copy(
      fixture('corpus-spec.md').replaceAll('{{name}}', name).replace('{{status}}', status),
      lang,
    );
  for (const [number, status] of CORPUS.adrs)
    files[`docs/template/adr/${number}-example.md`] = copy(
      fixture('corpus-adr.md').replaceAll('{{number}}', number).replace('{{status}}', status),
      lang,
    );
  return files;
}

/** A violation key with English status words mapped back to Dutch, because keys may embed them. */
function canonicalKey(key: string): string {
  const pairs = STATUS_CONCEPTS.flatMap((name) => WORDS[name]?.pairs ?? []);
  return pairs.reduce((text, [dutch, english]) => text.replaceAll(english, dutch), key);
}

async function checkDocsKeys(base: Lang, head: Lang): Promise<string[]> {
  const dir = maakRepo({ extraBestanden: corpusFiles(base) });
  for (const [file, text] of Object.entries(corpusFiles(head))) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  git(dir, undefined, 'add', '-A');
  git(dir, '2026-11-05T12:00:00Z', 'commit', '-q', '--allow-empty', '-m', 'head corpus');
  return [...new Set((await docsViolations(dir)).map((violation) => canonicalKey(violation.key)))].sort();
}

function featuresOf(files: Record<string, string>) {
  const reader = lezer(files);
  return { specs: specs(reader, 'docs/template/specs'), adrs: adrs(reader, 'docs/template/adr') };
}

describe('english-conversion-expand/AC-9: double run', () => {
  afterAll(ruimOp);

  test('english-conversion-expand/AC-9: check-docs gives equal canonical keys for Dutch/Dutch, English/English and Dutch base with English head', async () => {
    const dutch = await checkDocsKeys('dutch', 'dutch');
    expect(dutch, 'the Dutch corpus reports the withdrawn spec in the template').toContain(
      'docs:docs/template/specs/gamma.md:vervallen-in-template',
    );
    expect(
      dutch.filter((key) => key.endsWith(':status')),
      'the Dutch corpus has valid statuses',
    ).toStrictEqual([]);
    expect(await checkDocsKeys('english', 'english')).toStrictEqual(dutch);
    expect(await checkDocsKeys('dutch', 'english')).toStrictEqual(dutch);
  }, 180_000);

  test('english-conversion-expand/AC-9: feiten specs and adr give equal results on the English copy of the corpus', () => {
    const dutch = featuresOf(corpusFiles('dutch'));
    expect(dutch.specs.map((spec) => spec.status).sort()).toStrictEqual([
      'goedgekeurd',
      'vervallen',
      'voorstel',
      'voorstel',
    ]);
    expect(featuresOf(corpusFiles('english'))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-9: feiten specs and adr give equal results on the English copy of the real docs/template tree', () => {
    const root = path.resolve(import.meta.dirname, '../..');
    const tree = (lang: Lang): Record<string, string> =>
      Object.fromEntries(
        ['docs/template/specs', 'docs/template/adr'].flatMap((map) =>
          readdirSync(path.join(root, map))
            .filter((name) => name.endsWith('.md'))
            .map((name) => [`${map}/${name}`, copy(readFileSync(path.join(root, map, name), 'utf8'), lang)] as const),
        ),
      );
    const dutch = featuresOf(tree('dutch'));
    expect(dutch.specs.length).toBeGreaterThan(0);
    expect(featuresOf(tree('english'))).toStrictEqual(dutch);
  });
});
