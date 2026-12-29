import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { coverageOfSpec, ownerStatus, specNames, lapsedAcs } from '../../rails/hooks/lib/ac-dekking.mjs';
import { specViolations as acCheckViolations } from '../../scripts/kit/ac-toets.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { adrs, specs } from '../../scripts/kit/feiten-secties.mjs';
import { adrOverview, specsOverview } from '../../scripts/kit/feiten-tekst.mjs';
import { errorCodeStatusViolations } from '../../scripts/kit/foutcode-status.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { approveSkeleton } from '../../scripts/kit/check-new-resource.mjs';
import { phase } from '../../scripts/kit/new-resource.mjs';
import { specHeadingsViolations } from '../../scripts/kit/spec-koppen.mjs';
import { withoutPromptViolations } from '../../scripts/kit/zonder-prompt.mjs';
import { git, makeGateRepo, cleanUpRepos } from './repo-kit';

// Spec english-conversion-expand, deel C (statuses everywhere else): AC-8 every reader of a spec or ADR status accepts the
// English word and gives the Dutch result; AC-9 the double run of check-docs and feiten specs on a g2Copy corpus. The Dutch
// and English test data lives in the fixture files of test/scripts/fixtures/english-conversion/expand/deel-c/; this file
// holds none.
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
      expect(ownerStatus(specText(dutch)), `Dutch ${dutch}`).toBe(dutch);
      expect(ownerStatus(specText(english)), `English ${english}`).toBe(dutch);
    }
  });

  test('english-conversion-expand/AC-8: an unknown English status is no owner status, as an unknown Dutch one is not', () => {
    expect(ownerStatus(specText(CASES.unknownDutchSpec))).toBeUndefined();
    for (const unknown of CASES.unknownSpec) expect(ownerStatus(specText(unknown)), unknown).toBeUndefined();
  });

  test('english-conversion-expand/AC-8: dekkingVanSpec gives the same coverage for an English status', () => {
    const files = ['test/demo.test.ts'];
    const boom = { files: files, read: (file: string) => (file === files[0] ? '// demo/AC-1\n' : null) };
    for (const [english, dutch] of CASES.specStatus) {
      const expected = coverageOfSpec({ file: SPEC, text: specText(dutch) }, boom);
      expect(coverageOfSpec({ file: SPEC, text: specText(english) }, boom), english).toStrictEqual(expected);
    }
    expect(coverageOfSpec({ file: SPEC, text: specText('approved') }, boom).stand).toBe('gebouwd');
  });

  test('english-conversion-expand/AC-8: an AC withdrawn by an ADR counts for an English accepted ADR only', () => {
    const text = fixture('spec-withdrawn-ac.md');
    const own = specNames(SPEC, text).own;
    const withdrawn = (status: string) => [
      ...lapsedAcs({ file: SPEC, text, own }, [SPEC, ADR], (file) => (file === ADR ? adrText(status) : text)),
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
    const dir = makeGateRepo({ extraFiles: files });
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
  afterAll(cleanUpRepos);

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
      const expected = acCheckViolations({ file: SPEC, now: specText(dutch), previous: null }, new Set());
      expect(
        acCheckViolations({ file: SPEC, now: specText(english), previous: null }, new Set()),
        english,
      ).toStrictEqual(expected);
    }
    expect(acCheckViolations({ file: SPEC, now: specText('withdrawn'), previous: null }, new Set())).toStrictEqual([]);
    expect(acCheckViolations({ file: SPEC, now: specText('approved'), previous: null }, new Set())).toHaveLength(1);
  });

  test('english-conversion-expand/AC-8: spec-koppen gives the result of the Dutch status, a withdrawn spec needs no headings', () => {
    for (const [english, dutch] of CASES.specStatus) {
      const expected = specHeadingsViolations({ file: SPEC, text: specText(dutch), old: null });
      expect(specHeadingsViolations({ file: SPEC, text: specText(english), old: null }), english).toStrictEqual(
        expected,
      );
    }
    expect(specHeadingsViolations({ file: SPEC, text: specText('withdrawn'), old: null })).toStrictEqual([]);
    expect(specHeadingsViolations({ file: SPEC, text: specText('approved'), old: null }).length).toBeGreaterThan(0);
  });
});

// --- feiten-secties and feiten-tekst (AC-8) -----------------------------------------------------------------------------

function readerOf(files: Record<string, string>) {
  return {
    read: (file: string) => files[file] ?? null,
    list: (map: string) =>
      Object.keys(files)
        .filter((file) => file.startsWith(`${map}/`) && !file.slice(map.length + 1).includes('/'))
        .map((file) => file.slice(map.length + 1)),
  };
}

type Lang = 'dutch' | 'english';
const word = (lang: Lang, [english, dutch]: [string, string]): string => (lang === 'dutch' ? dutch : english);
const numbered = (index: number): string => String(index + 1).padStart(4, '0');

/** The ADRs `feiten-secties` lists for the ADR cases plus twelve accepted ones, so the filter of `feiten-tekst` has work. */
function adrList(lang: Lang) {
  const accepted: [string, string] = ['accepted', 'geaccepteerd'];
  const statuses = [...CASES.adrStatus, ...Array.from({ length: 12 }, () => accepted)];
  const files = Object.fromEntries(
    statuses.map((pair, index) => [`${ADR_DIR}/${numbered(index)}-demo.md`, adrText(word(lang, pair))]),
  );
  return adrs(readerOf(files), ADR_DIR);
}

/** The specs `feiten-secties` lists for the spec cases. */
function specList(lang: Lang) {
  const files = Object.fromEntries(
    CASES.specStatus.map((pair, index) => [
      `docs/template/specs/spec-${numbered(index)}.md`,
      specText(word(lang, pair)),
    ]),
  );
  return specs(readerOf(files), 'docs/template/specs');
}

interface SpecView {
  list: { spec: string; status: string }[];
  rest: string;
}
const specView = (list: ReturnType<typeof specList>, all: boolean): SpecView =>
  unsafeCast<SpecView>(specsOverview(list, all), 'a specs overview is a list when alle, else { lijst, overig }');

describe('english-conversion-expand/AC-8: feiten', () => {
  test('english-conversion-expand/AC-8: feiten-secties lists an English ADR status as its Dutch word', () => {
    for (const [english, dutch] of CASES.adrStatus) {
      const list = adrs(readerOf({ [ADR]: adrText(english) }), ADR_DIR);
      expect(
        list.map((adr) => adr.status),
        english,
      ).toStrictEqual([dutch]);
    }
    expect(adrs(readerOf({ [ADR]: adrText('accept') }), ADR_DIR).map((adr) => adr.status)).toStrictEqual(
      adrs(readerOf({ [ADR]: adrText(CASES.unknownDutchAdr) }), ADR_DIR).map((adr) => adr.status),
    );
  });

  test('english-conversion-expand/AC-8: feiten-secties lists an English spec status as its Dutch word', () => {
    for (const [english, dutch] of CASES.specStatus) {
      const list = specs(readerOf({ [SPEC]: specText(english) }), 'docs/template/specs');
      expect(
        list.map((spec) => spec.status),
        english,
      ).toStrictEqual([dutch]);
    }
  });

  test('english-conversion-expand/AC-8: feiten-secties shows the raw word of an unknown English spec status', () => {
    const status = (raw: string) =>
      specs(readerOf({ [SPEC]: specText(raw) }), 'docs/template/specs').map((spec) => spec.status);
    expect(status('accept')).toStrictEqual(['accept']);
    expect(status(CASES.unknownDutchSpec)).toStrictEqual([CASES.unknownDutchSpec]);
  });

  test('english-conversion-expand/AC-8: feiten-tekst filters the ADR list of English statuses as the Dutch one', () => {
    const [nl, en] = [adrOverview(adrList('dutch'), false), adrOverview(adrList('english'), false)];
    expect(nl.list.length, 'the Dutch overview lists ADRs').toBeGreaterThan(0);
    expect(nl.rest, 'the Dutch overview counts the older accepted ones').toContain('3 older geaccepteerd');
    expect(en).toStrictEqual(nl);
    expect(adrOverview(adrList('english'), true)).toStrictEqual(adrOverview(adrList('dutch'), true));
    expect(en.list.map((adr) => adr.status)).not.toContain('accepted');
  });

  test('english-conversion-expand/AC-8: feiten-tekst filters the spec list of English statuses as the Dutch one', () => {
    const [nl, en] = [specView(specList('dutch'), false), specView(specList('english'), false)];
    expect(nl.list.map((spec) => spec.status).sort(), 'the Dutch overview keeps the open specs').toStrictEqual([
      'goedgekeurd',
      'voorstel',
    ]);
    expect(en).toStrictEqual(nl);
    expect(specList('english').map((spec) => spec.status)).toStrictEqual(specList('dutch').map((spec) => spec.status));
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

const skeleton = (status: string): string => fixture('skeleton.md').replace('{{status}}', status);
const statusLine = (text: string): string => /^status:.*$/m.exec(text)?.[0] ?? '(no status line)';

describe('english-conversion-expand/AC-8: new-resource, foutcode-status and zonder-prompt', () => {
  test('english-conversion-expand/AC-8: new-resource builds from an approved spec and refuses a proposed one as before', () => {
    expect(phase(specText('goedgekeurd'), 'demo')).toBe('bouw');
    expect(phase(specText('approved'), 'demo')).toBe('bouw');
    expect(message(() => phase(specText('proposed'), 'demo'))).toBe(message(() => phase(specText('voorstel'), 'demo')));
    expect(message(() => phase(specText('proposed'), 'demo'))).toContain('is proposed');
    expect(message(() => phase(specText('withdrawn'), 'demo'))).toBe(
      message(() => phase(specText('vervallen'), 'demo')),
    );
  });

  test('english-conversion-expand/AC-8: new-resource refuses an unknown English status as an unknown Dutch one', () => {
    expect(message(() => phase(specText('accept'), 'demo'))).toContain("status 'accept'");
    expect(message(() => phase(specText(CASES.unknownDutchSpec), 'demo'))).toContain(
      `status '${CASES.unknownDutchSpec}'`,
    );
  });

  test('english-conversion-expand/AC-8: check-new-resource approves a skeleton on voorstel and on proposed alike', () => {
    const dutch = approveSkeleton(skeleton('voorstel'));
    expect(statusLine(dutch)).toBe('status: goedgekeurd');
    expect(approveSkeleton(skeleton('proposed'))).toBe(dutch);
  });

  test('english-conversion-expand/AC-8: check-new-resource leaves an unknown status on the skeleton as it is', () => {
    for (const unknown of ['accept', CASES.unknownDutchSpec])
      expect(statusLine(approveSkeleton(skeleton(unknown)))).toBe(`status: ${unknown}`);
  });

  test('english-conversion-expand/AC-8: foutcode-status skips a withdrawn spec and checks an approved one', () => {
    const run = (status: string) => {
      const file = 'docs/specs/uploads.md';
      return keyed(errorCodeStatusViolations([file], () => fixture('errors-spec.md').replace('{{status}}', status)));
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
        withoutPromptViolations(['.claude/settings.json', adr], (file) =>
          file === adr ? fixture('prompt-adr.md').replace('{{status}}', status) : settings,
        ),
      );
    expect(run('geaccepteerd')).toStrictEqual(['docs:zonder-prompt:docs/template/adr/0030-demo.md:gh api *']);
    for (const [english, dutch] of CASES.adrStatus) expect(run(english), english).toStrictEqual(run(dutch));
  });
});

// --- the double run (AC-9) -----------------------------------------------------------------------------------------------

const copy = (text: string, lang: Lang): string => (lang === 'dutch' ? text : g2Copy(text, STATUS_CONCEPTS));
const ROOT = path.resolve(import.meta.dirname, '../..');
const TREES = ['docs/template/specs', 'docs/template/adr'];

/** The real spec and ADR trees, in Dutch or as the g2Copy of the status concepts (form `status`: only status lines change). */
function realTree(lang: Lang): Record<string, string> {
  return Object.fromEntries(
    TREES.flatMap((map) =>
      readdirSync(path.join(ROOT, map))
        .filter((name) => name.endsWith('.md'))
        .map((name) => [`${map}/${name}`, copy(readFileSync(path.join(ROOT, map, name), 'utf8'), lang)] as const),
    ),
  );
}

/** The small corpus fixture as repository files: one spec or ADR per status. */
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

const NEUTRAL = new Map(
  STATUS_CONCEPTS.flatMap((name) => WORDS[name]?.pairs ?? []).flatMap(([dutch, english]) => [
    [dutch, english],
    [english, english],
  ]),
);
const NEUTRAL_WORDS = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:${[...NEUTRAL.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(?![\\p{L}\\p{N}_])`,
  'gu',
);

/**
 * A violation key with every status word written as its English word: a key may embed one (a Dutch word or its copy), and
 * `proposed` is the English of both `voorstel` and `voorgesteld`, so Dutch is no unique target.
 */
const canonicalKey = (key: string): string => key.replace(NEUTRAL_WORDS, (found) => NEUTRAL.get(found) ?? found);

/** The check-docs keys of a temporary repository whose origin/main is the base tree and whose HEAD is the head tree. */
async function checkDocsKeys(base: Record<string, string>, head: Record<string, string>): Promise<string[]> {
  const dir = makeGateRepo({ extraFiles: base });
  for (const [file, text] of Object.entries(head)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  git(dir, undefined, 'add', '-A');
  git(dir, '2026-11-05T12:00:00Z', 'commit', '-q', '--allow-empty', '-m', 'head tree');
  return (await docsViolations(dir)).map((violation) => canonicalKey(violation.key)).sort();
}

function featuresOf(files: Record<string, string>) {
  const reader = readerOf(files);
  return { specs: specs(reader, 'docs/template/specs'), adrs: adrs(reader, 'docs/template/adr') };
}

describe('english-conversion-expand/AC-9: double run', () => {
  afterAll(cleanUpRepos);

  test('english-conversion-expand/AC-9: the status copy of the real trees changes status lines only', () => {
    const [dutch, english] = [realTree('dutch'), realTree('english')];
    let changed = 0;
    for (const [file, text] of Object.entries(dutch)) {
      const [before, after] = [text.split('\n'), (english[file] ?? '').split('\n')];
      expect(after.length, file).toBe(before.length);
      before.forEach((line, index) => {
        if (line === after[index]) return;
        changed += 1;
        expect(line, `${file}:${String(index + 1)} is a status line`).toMatch(/^[Ss]tatus: /);
      });
    }
    expect(changed, 'the copy changes at least one status line').toBeGreaterThan(0);
  });

  test('english-conversion-expand/AC-9: check-docs gives equal canonical keys on the small corpus', async () => {
    const dutch = await checkDocsKeys(corpusFiles('dutch'), corpusFiles('dutch'));
    expect(dutch, 'the Dutch corpus reports the withdrawn spec in the template').toContain(
      canonicalKey('docs:docs/template/specs/gamma.md:vervallen-in-template'),
    );
    expect(
      dutch.filter((key) => key.endsWith(':status')),
      'the Dutch corpus has valid statuses',
    ).toStrictEqual([]);
    expect(await checkDocsKeys(corpusFiles('english'), corpusFiles('english'))).toStrictEqual(dutch);
    expect(await checkDocsKeys(corpusFiles('dutch'), corpusFiles('english'))).toStrictEqual(dutch);
  }, 180_000);

  test('english-conversion-expand/AC-9: check-docs gives equal canonical keys on the real trees in the three runs', async () => {
    const [dutch, english] = [realTree('dutch'), realTree('english')];
    const dutchRun = await checkDocsKeys(dutch, dutch);
    expect(dutchRun.length, 'the Dutch real trees are not vacuously green').toBeGreaterThan(0);
    expect(await checkDocsKeys(english, english), 'English base and head').toStrictEqual(dutchRun);
    expect(await checkDocsKeys(dutch, english), 'Dutch base and English head').toStrictEqual(dutchRun);
  }, 600_000);

  test('english-conversion-expand/AC-9: feiten specs and adr give equal results on the small corpus', () => {
    const dutch = featuresOf(corpusFiles('dutch'));
    expect(dutch.specs.map((spec) => spec.status).sort()).toStrictEqual([
      'goedgekeurd',
      'vervallen',
      'voorstel',
      'voorstel',
    ]);
    expect(featuresOf(corpusFiles('english'))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-9: feiten specs and adr give equal results on the real trees', () => {
    const dutch = featuresOf(realTree('dutch'));
    expect(dutch.specs.length).toBeGreaterThan(0);
    expect(dutch.adrs.length).toBeGreaterThan(0);
    expect(featuresOf(realTree('english'))).toStrictEqual(dutch);
  });
});
