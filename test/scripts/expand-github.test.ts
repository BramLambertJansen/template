import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { TITEL, issueBody, schrijfIssue } from '../../scripts/kit/check-toolchain.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import {
  beoordeelOpgelost,
  beoordeelSluiting,
  duplicaatDoelen,
  isLeerpuntDoel,
  leesGebeurtenis,
  leesOpgelost,
  stappen,
  teToetsen,
} from '../../scripts/kit/leerpunt-check.mjs';
import {
  bewijsPlan,
  leesLeerpuntSectie,
  leesSjabloon,
  plekVan,
  regelFout,
  scenarioFout,
  sluitOordeel,
  toetsBody,
} from '../../scripts/kit/leerpunt.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Spec english-conversion-expand, deel H (GitHub text): AC-21 PR body section, AC-22 issue form, owner comments, labels and
// the toolchain issue title, AC-23 frozen GitHub texts through g2Copy. Dutch and English test data lives in the fixture
// files of test/scripts/fixtures/english-conversion/expand/deel-h/; this file holds none. The tests never call GitHub.
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/english-conversion/expand/deel-h');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');
const json = (name: string): unknown => JSON.parse(fixture(name));
const SHAPE = 'the fixture has the shape of its interface';

// The concepts of the shared word table that deel H adds for the GitHub text, and the one place that names them. The
// main session adds them to rails/hooks/lib/bilingual.mjs; the g2Copy of AC-23 reads them by these names.
const LESSON_CONCEPTS = ['lessonSection', 'lessonEvidence', 'lessonScenario', 'ownerComment'];

interface Row {
  name: string;
  nl: string;
  en: string;
  mixed: string;
  expected: Record<string, unknown>;
}
interface Scenario {
  nummer: number;
  baselineRow: string;
  nl: string[];
  en: string[];
  mixedLabelsAndRuns: string[];
  duplicateRunNl: string[];
  duplicateRunAcrossLanguages: string[];
  emptyStartStateNl: string[];
  emptyStartStateEn: string[];
  countMismatchNl: string[];
  countMismatchEn: string[];
}
interface PlaceRow {
  name: string;
  nl: string;
  en: string;
  trede: string;
}
interface Section {
  diff: string[];
  placeRows: PlaceRow[];
  issueBodyPlace: string;
  rows: Row[];
  headings: { nl: string; en: string; notExact: string };
  scenario: Scenario;
}
const SECTION = unsafeCast<Section>(json('lesson-section.json'), SHAPE);
const DIFF = SECTION.diff;
const [FIRST_ROW] = SECTION.rows;

type Language = 'nl' | 'en' | 'mixed';
const heading = (language: Language): string => (language === 'nl' ? SECTION.headings.nl : SECTION.headings.en);
const sectionBody = (language: Language, rows: readonly Row[], extra: readonly string[] = []): string =>
  ['Summary', '', heading(language), ...rows.map((row) => row[language]), '', ...extra].join('\n');
const parsed = (body: string) => leesLeerpuntSectie(body);

// --- AC-21: the PR body section -------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-21: the lesson section of a PR body', () => {
  test.each(SECTION.rows.map((row) => [row.name, row] as const))(
    'english-conversion-expand/AC-21: row "%s" reads the same in Dutch and in English',
    (_name, row) => {
      const dutch = parsed(sectionBody('nl', [row]));
      expect(dutch).toEqual([row.expected]);
      expect(parsed(sectionBody('en', [row]))).toEqual(dutch);
    },
  );

  test('english-conversion-expand/AC-21: a section with every row form reads the same in English', () => {
    const dutch = parsed(sectionBody('nl', SECTION.rows));
    expect(dutch).toHaveLength(SECTION.rows.length);
    expect(parsed(sectionBody('en', SECTION.rows))).toEqual(dutch);
  });

  test('english-conversion-expand/AC-21: keywords of both languages in one row are each read on their own', () => {
    const dutch = parsed(sectionBody('nl', SECTION.rows));
    expect(parsed(sectionBody('mixed', SECTION.rows))).toEqual(dutch);
  });

  test('english-conversion-expand/AC-21: the heading must be exactly the lesson heading, as the Dutch one is', () => {
    const rows = SECTION.rows.map((row) => row.en).join('\n');
    expect(parsed(`${SECTION.headings.notExact}\n${rows}`)).toEqual([]);
    expect(parsed(`${SECTION.headings.en}\n${rows}`)).toHaveLength(SECTION.rows.length);
  });

  test.each(SECTION.rows.map((row) => [row.name, row] as const))(
    'english-conversion-expand/AC-21: row "%s" gets the same verdict from regelFout in English',
    (_name, row) => {
      const [dutch] = parsed(sectionBody('nl', [row]));
      const [english] = parsed(sectionBody('en', [row]));
      expect(dutch).toBeDefined();
      expect(english).toBeDefined();
      if (dutch === undefined || english === undefined) return;
      expect(regelFout(english, new Set(DIFF))).toEqual(regelFout(dutch, new Set(DIFF)));
    },
  );

  test('english-conversion-expand/AC-21: a refused English row is refused with the Dutch message', () => {
    const row = FIRST_ROW;
    expect(row).toBeDefined();
    if (row === undefined) return;
    const [dutch] = parsed(sectionBody('nl', [row]));
    const [english] = parsed(sectionBody('en', [row]));
    expect(english).toBeDefined();
    if (dutch === undefined || english === undefined) return;
    const without = new Set<string>();
    expect(regelFout(dutch, without)).not.toBeNull();
    expect(regelFout(english, without)).toBe(regelFout(dutch, without));
  });

  test('english-conversion-expand/AC-21: bewijsPlan gives the same plan for the English body', () => {
    const closed = SECTION.rows.map((row) => ({
      nummer: Number(row.expected['nummer']),
      labels: ['leerpunt'],
      body: SECTION.issueBodyPlace,
    }));
    const plan = (language: Language) =>
      bewijsPlan({ gesloten: closed, body: sectionBody(language, SECTION.rows), diff: DIFF });
    const dutch = plan('nl');
    expect(dutch.leerpunten).toHaveLength(SECTION.rows.length);
    expect(plan('en')).toEqual(dutch);
    expect(plan('mixed')).toEqual(dutch);
  });

  test.each(SECTION.placeRows.map((row) => [row.name, row] as const))(
    'english-conversion-expand/AC-21: the English place "%s" in the step cell reads as the Dutch place',
    (_name, row) => {
      const body = (line: string) => ['Summary', '', SECTION.headings.en, line].join('\n');
      const [dutch] = parsed(body(row.nl));
      const [english] = parsed(body(row.en));
      expect(dutch?.trede).toBe(row.trede);
      expect(english).toEqual(dutch);
      if (dutch === undefined || english === undefined) return;
      expect(regelFout(english, new Set(DIFF))).toEqual(regelFout(dutch, new Set(DIFF)));
      const closed = [{ nummer: dutch.nummer, labels: ['leerpunt'], body: SECTION.issueBodyPlace }];
      const plan = (line: string) => bewijsPlan({ gesloten: closed, body: body(line), diff: DIFF });
      expect(plan(row.en)).toEqual(plan(row.nl));
      expect(plan(row.nl).leerpunten).toHaveLength(1);
    },
  );

  test('english-conversion-expand/AC-21: a lesson row that the PR does not close is refused in English too', () => {
    const row = FIRST_ROW;
    expect(row).toBeDefined();
    if (row === undefined) return;
    const plan = (language: Language) => bewijsPlan({ gesloten: [], body: sectionBody(language, [row]), diff: DIFF });
    const dutch = plan('nl');
    expect(dutch.fouten).toHaveLength(1);
    expect(plan('en')).toEqual(dutch);
  });
});

describe('english-conversion-expand/AC-21: the scenario block of a baseline row', () => {
  const { scenario } = SECTION;
  const regel = (language: Language) => {
    const row = SECTION.rows.find((candidate) => candidate.expected['nummer'] === scenario.nummer);
    const [found] = parsed(sectionBody(language, row === undefined ? [] : [row]));
    return found;
  };
  const verdict = (language: Language, block: readonly string[]): string[] => {
    const found = regel(language);
    expect(found).toBeDefined();
    if (found === undefined) return ['row not found'];
    return scenarioFout(
      [
        sectionBody(
          language,
          SECTION.rows.filter((r) => r.expected['nummer'] === scenario.nummer),
        ),
        ...block,
      ].join('\n'),
      found,
    );
  };

  test('english-conversion-expand/AC-21: Prompt, Start state, Criterion and the run lines are read like the Dutch labels', () => {
    expect(verdict('nl', scenario.nl)).toEqual([]);
    expect(verdict('en', scenario.en)).toEqual([]);
  });

  test('english-conversion-expand/AC-21: a block that mixes labels and run lines of both languages counts each run once', () => {
    expect(verdict('en', scenario.mixedLabelsAndRuns)).toEqual([]);
  });

  test('english-conversion-expand/AC-21: one run given twice in the two languages is a duplicate, as in Dutch', () => {
    const dutch = verdict('nl', scenario.duplicateRunNl);
    expect(dutch).toHaveLength(1);
    expect(verdict('en', scenario.duplicateRunAcrossLanguages)).toEqual(dutch);
  });

  test('english-conversion-expand/AC-21: an empty Start state is refused with the Dutch message', () => {
    const dutch = verdict('nl', scenario.emptyStartStateNl);
    expect(dutch).toHaveLength(1);
    expect(verdict('en', scenario.emptyStartStateEn)).toEqual(dutch);
  });

  test('english-conversion-expand/AC-21: run lines that contradict the without and with counts are refused as in Dutch', () => {
    const dutch = verdict('nl', scenario.countMismatchNl);
    expect(dutch).toHaveLength(1);
    expect(verdict('en', scenario.countMismatchEn)).toEqual(dutch);
  });
});

// --- AC-22: issue form, owner comments, labels and the toolchain title ----------------------------------------------------

interface IssueForm {
  headings: [string, string][];
  kinds: [string, string][];
  values: Record<string, string>;
  issueNumber: number;
  bothPresent: [string, string, string][];
  unknownKind: string;
  shrinkValues: Record<string, string>;
}
const FORM = unsafeCast<IssueForm>(json('issue-form.json'), SHAPE);
const FIELDS = leesSjabloon(
  readFileSync(path.resolve(import.meta.dirname, '../../.github/ISSUE_TEMPLATE/leerpunt.yml'), 'utf8'),
);

const english = (dutch: string, pairs: readonly [string, string][]): string =>
  pairs.find(([nl]) => nl === dutch)?.[1] ?? dutch;
function issueBodyOf(language: 'nl' | 'en', change: Record<string, string | null> = {}): string {
  const values = { ...FORM.values, ...change };
  return FORM.headings
    .flatMap(([nl, en]) => {
      const value = values[nl];
      if (value === null || value === undefined) return [];
      const shown = language === 'en' && nl === 'Soort' ? english(value, FORM.kinds) : value;
      return [`### ${language === 'nl' ? nl : en}`, '', shown === '' ? '_No response_' : shown, ''];
    })
    .join('\n');
}

describe('english-conversion-expand/AC-22: the issue form', () => {
  test('english-conversion-expand/AC-22: the Dutch template is the one the English body is checked against', () => {
    expect(FIELDS.map((field) => field.label)).toEqual(FORM.headings.map(([nl]) => nl));
  });

  test('english-conversion-expand/AC-22: an issue body with the English headings and kind options is complete', () => {
    expect(toetsBody(issueBodyOf('nl'), FIELDS)).toEqual([]);
    expect(toetsBody(issueBodyOf('en'), FIELDS)).toEqual([]);
  });

  test('english-conversion-expand/AC-22: every English kind option is accepted like its Dutch option', () => {
    for (const [nl, en] of FORM.kinds) {
      expect(toetsBody(issueBodyOf('nl', { Soort: nl }), FIELDS)).toEqual([]);
      expect(toetsBody(issueBodyOf('en', { Soort: nl }), FIELDS)).toEqual([]);
      expect(en).not.toBe(nl);
    }
  });

  test.each([
    ['a missing required heading', { Bron: null }],
    ['an empty required value', { Kosten: '' }],
    ['an unknown kind', { Soort: FORM.unknownKind }],
  ] as const)('english-conversion-expand/AC-22: %s gives the same errors in English as in Dutch', (_name, change) => {
    const dutch = toetsBody(issueBodyOf('nl', change), FIELDS);
    expect(dutch.length).toBeGreaterThan(0);
    expect(toetsBody(issueBodyOf('en', change), FIELDS)).toEqual(dutch);
  });

  test('english-conversion-expand/AC-22: the rationale heading carries the parts check for the shrink place', () => {
    const dutch = toetsBody(issueBodyOf('nl', { ...FORM.shrinkValues, Onderbouwing: 'x' }), FIELDS);
    expect(dutch.length).toBeGreaterThan(0);
    expect(toetsBody(issueBodyOf('en', { ...FORM.shrinkValues, Onderbouwing: 'x' }), FIELDS)).toEqual(dutch);
  });

  test('english-conversion-expand/AC-22: the place is read under the English heading', () => {
    const change = { 'Voorstel voor de plek': FORM.shrinkValues['Voorstel voor de plek'] ?? '' };
    expect(plekVan(issueBodyOf('nl', change))).toBe(change['Voorstel voor de plek']);
    expect(plekVan(issueBodyOf('en', change))).toBe(plekVan(issueBodyOf('nl', change)));
  });

  const bothPresent = (nl: string, en: string): string =>
    `issue #${String(FORM.issueNumber)}: heading "### ${nl}" and "### ${en}" both present`;
  const both = (errors: string[]) => errors.filter((error) => error.includes('both present'));

  test('english-conversion-expand/AC-22: a heading in both its Dutch and English form is an error for the issue number (D23)', () => {
    const extra = FORM.bothPresent.flatMap(([, en, value]) => ['', `### ${en}`, '', value]);
    const errors = toetsBody([issueBodyOf('nl'), ...extra].join('\n'), FIELDS, FORM.issueNumber);
    expect(both(errors)).toEqual(FORM.bothPresent.map(([nl, en]) => bothPresent(nl, en)));
    expect(errors).toContain(bothPresent('Soort', 'Kind'));
    expect(errors).toContain(bothPresent('Onderbouwing', 'Rationale'));
  });

  test('english-conversion-expand/AC-22: the same Dutch heading twice gives no both-present error', () => {
    const body = [issueBodyOf('nl'), '### Soort', '', 'Doorgeglipte fout'].join('\n');
    expect(both(toetsBody(body, FIELDS, FORM.issueNumber))).toEqual([]);
  });

  test('english-conversion-expand/AC-22: a body with only English headings gives no both-present error', () => {
    expect(both(toetsBody(issueBodyOf('en'), FIELDS, FORM.issueNumber))).toEqual([]);
  });
});

interface OwnerComments {
  outdated: Record<'nl' | 'en' | 'enCapital' | 'enEmpty' | 'nlEmpty', string>;
  duplicate: Record<'nl' | 'en' | 'enCapital' | 'enSelf' | 'nlSelf', string>;
  resolved: Record<'nl' | 'en' | 'enPrOnly' | 'nlPrOnly' | 'enEmpty' | 'enBadItem', string>;
  issueNumber: number;
  ownerId: number;
  otherId: number;
  accounts: unknown;
}
const OWNER = unsafeCast<OwnerComments>(json('owner-comments.json'), SHAPE);
const comment = (body: string, id: number = OWNER.ownerId) => ({ body, association: 'NONE', id });
const verdictOf = (body: string, id?: number) =>
  sluitOordeel(OWNER.issueNumber, { prs: [], comments: [comment(body, id)], accounts: OWNER.accounts });

describe('english-conversion-expand/AC-22: owner comments', () => {
  test('english-conversion-expand/AC-22: "outdated:" counts like "achterhaald:" for an owner account', () => {
    expect(verdictOf(OWNER.outdated.nl)).toBe('achterhaald');
    expect(verdictOf(OWNER.outdated.en)).toBe('achterhaald');
    expect(verdictOf(OWNER.outdated.enCapital)).toBe(verdictOf(OWNER.outdated.nl.replace('a', 'A')));
  });

  test('english-conversion-expand/AC-22: "outdated:" of an account that is not an owner does not count', () => {
    expect(verdictOf(OWNER.outdated.nl, OWNER.otherId)).toBe('zonder-bewijs');
    expect(verdictOf(OWNER.outdated.en, OWNER.otherId)).toBe('zonder-bewijs');
  });

  test('english-conversion-expand/AC-22: "outdated:" without a reason does not count, as in Dutch', () => {
    expect(verdictOf(OWNER.outdated.nlEmpty)).toBe('zonder-bewijs');
    expect(verdictOf(OWNER.outdated.enEmpty)).toBe('zonder-bewijs');
  });

  test('english-conversion-expand/AC-22: "duplicate of #<n>" gives the same targets as "duplicaat van #<n>"', () => {
    const targets = (body: string) => duplicaatDoelen(OWNER.issueNumber, [comment(body)], OWNER.accounts);
    expect(targets(OWNER.duplicate.nl)).toEqual([7]);
    expect(targets(OWNER.duplicate.en)).toEqual([7]);
    expect(targets(OWNER.duplicate.enCapital)).toEqual(targets(OWNER.duplicate.nl.replace('d', 'D')));
    expect(targets(OWNER.duplicate.nlSelf)).toEqual([]);
    expect(targets(OWNER.duplicate.enSelf)).toEqual([]);
  });

  test('english-conversion-expand/AC-22: "duplicate of #<n>" of an account that is not an owner has no target', () => {
    expect(duplicaatDoelen(OWNER.issueNumber, [comment(OWNER.duplicate.nl, OWNER.otherId)], OWNER.accounts)).toEqual(
      [],
    );
    expect(duplicaatDoelen(OWNER.issueNumber, [comment(OWNER.duplicate.en, OWNER.otherId)], OWNER.accounts)).toEqual(
      [],
    );
  });

  test('english-conversion-expand/AC-22: a closed duplicate with an English comment is a duplicate', async () => {
    const judge = (body: string) =>
      beoordeelSluiting(
        OWNER.issueNumber,
        { prs: [], comments: [comment(body)], reden: 'duplicate', accounts: OWNER.accounts },
        () => Promise.resolve({ number: 7, labels: [{ name: 'leerpunt' }] }),
      );
    expect(await judge(OWNER.duplicate.nl)).toBe('duplicaat');
    expect(await judge(OWNER.duplicate.en)).toBe('duplicaat');
  });

  test('english-conversion-expand/AC-22: "resolved:" reads the same references as "opgelost:"', () => {
    const dutch = leesOpgelost(OWNER.resolved.nl);
    expect(dutch).toEqual([
      { soort: 'pr', waarde: '834' },
      { soort: 'commit', waarde: 'abc1234' },
      { soort: 'adr', waarde: '0100' },
    ]);
    expect(leesOpgelost(OWNER.resolved.en)).toEqual(dutch);
    expect(leesOpgelost(OWNER.resolved.enEmpty)).toBeNull();
    expect(leesOpgelost(OWNER.resolved.enBadItem)).toBeNull();
  });

  test('english-conversion-expand/AC-22: a closed issue with an English "resolved:" comment counts as resolved', async () => {
    const judge = (body: string) =>
      beoordeelOpgelost(
        OWNER.issueNumber,
        { reden: 'completed', comments: [comment(body)], standaardBranch: 'main', accounts: OWNER.accounts },
        () => Promise.resolve({ merged: true, base: { ref: 'main' } }),
      );
    expect(await judge(OWNER.resolved.nlPrOnly)).toBe('opgelost');
    expect(await judge(OWNER.resolved.enPrOnly)).toBe('opgelost');
  });
});

describe('english-conversion-expand/AC-22: the lesson labels', () => {
  const gebeurtenis = (label: string) =>
    leesGebeurtenis(
      { action: 'closed', issue: { number: 3, state: 'closed', body: '', labels: [{ name: label }] } },
      'issues',
    );

  test('english-conversion-expand/AC-22: the label "lesson" stays Dutch-only (D20): it does not select an issue like "leerpunt"', () => {
    expect(teToetsen(gebeurtenis('leerpunt')).sluiten).toBe(true);
    expect(teToetsen(gebeurtenis('lesson'))).toEqual(teToetsen(gebeurtenis('bug')));
    expect(teToetsen(gebeurtenis('lesson'))).not.toEqual(teToetsen(gebeurtenis('leerpunt')));
  });

  test('english-conversion-expand/AC-22: a closing target with the label "lesson" stays Dutch-only (D20)', () => {
    expect(isLeerpuntDoel({ number: 7, labels: [{ name: 'leerpunt' }] })).toBe(true);
    expect(isLeerpuntDoel({ number: 7, labels: [{ name: 'lesson' }] })).toBe(false);
    expect(isLeerpuntDoel({ number: 7, labels: [{ name: 'lessons' }] })).toBe(false);
  });

  test('english-conversion-expand/AC-22: the evidence job treats a closed issue labelled "lesson" as no lesson, Dutch-only (D20)', () => {
    const [row] = parsed(sectionBody('nl', SECTION.rows.slice(0, 1)));
    const body = sectionBody('nl', SECTION.rows.slice(0, 1));
    const plan = (label: string) =>
      bewijsPlan({ gesloten: [{ nummer: row?.nummer ?? 0, labels: label ? [label] : [] }], body, diff: DIFF });
    expect(plan('leerpunt').leerpunten).toEqual([row?.nummer]);
    expect(plan('lesson')).toEqual(plan(''));
    expect(plan('lesson')).not.toEqual(plan('leerpunt'));
  });

  test('english-conversion-expand/AC-22: the check keeps writing the Dutch labels, whatever labels the issue has', () => {
    const steps = stappen({ fouten: ['x'], oordeel: 'zonder-bewijs', heropend: false });
    expect(steps.map((step) => step.label)).toEqual(['leerpunt-onvolledig', 'leerpunt-zonder-bewijs']);
  });
});

interface Toolchain {
  nl: string;
  en: string;
  botLogin: string;
  otherLogin: string;
  repo: string;
  day: string;
  messages: string[];
  issueNumber: number;
}
const TOOLCHAIN = unsafeCast<Toolchain>(json('toolchain-title.json'), SHAPE);

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown>;
}
function toolchainGithub(open: { title: string; login: string; body: string }[]) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const body =
      typeof init?.body === 'string'
        ? unsafeCast<Record<string, unknown>>(JSON.parse(init.body), 'a JSON request body')
        : {};
    calls.push({ method, url, body });
    const issues = open.map((issue) => ({
      number: TOOLCHAIN.issueNumber,
      title: issue.title,
      body: issue.body,
      user: { login: issue.login },
    }));
    const answer = method === 'GET' ? issues : { number: 42 };
    return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  };
  return { github: { token: 't', repo: TOOLCHAIN.repo, fetch }, calls };
}
const writes = (calls: Call[]) => calls.filter((call) => call.method !== 'GET');

describe('english-conversion-expand/AC-22: the toolchain issue title', () => {
  test('english-conversion-expand/AC-22: the Dutch title is still the one the script matches and writes', () => {
    expect(TITEL).toBe(TOOLCHAIN.nl);
  });

  test.each([
    ['the Dutch title', TOOLCHAIN.nl],
    ['the English title', TOOLCHAIN.en],
  ])(
    'english-conversion-expand/AC-22: an open issue with %s is found and left alone when nothing changed',
    async (_name, title) => {
      const { github, calls } = toolchainGithub([
        { title, login: TOOLCHAIN.botLogin, body: issueBody(TOOLCHAIN.messages, TOOLCHAIN.day) },
      ]);
      const line = await schrijfIssue(TOOLCHAIN.messages, TOOLCHAIN.day, github);
      expect(line).toBe(`Issue #${String(TOOLCHAIN.issueNumber)} ongewijzigd.`);
      expect(writes(calls)).toEqual([]);
    },
  );

  test.each([
    ['the Dutch title', TOOLCHAIN.nl],
    ['the English title', TOOLCHAIN.en],
  ])(
    'english-conversion-expand/AC-22: an open issue with %s is closed when the messages are gone',
    async (_name, title) => {
      const { github, calls } = toolchainGithub([{ title, login: TOOLCHAIN.botLogin, body: 'old' }]);
      const line = await schrijfIssue([], TOOLCHAIN.day, github);
      expect(line).toBe(`Issue #${String(TOOLCHAIN.issueNumber)} gesloten.`);
      expect(writes(calls).map((call) => call.body['state'])).toContain('closed');
    },
  );

  test('english-conversion-expand/AC-22: an issue with the English title of another author is not the workflow issue', async () => {
    const { github } = toolchainGithub([{ title: TOOLCHAIN.en, login: TOOLCHAIN.otherLogin, body: 'old' }]);
    const line = await schrijfIssue(TOOLCHAIN.messages, TOOLCHAIN.day, github);
    expect(line).toBe('Issue #42 aangemaakt.');
  });

  test('english-conversion-expand/AC-22: a new issue is still written with the Dutch title', async () => {
    const { github, calls } = toolchainGithub([]);
    await schrijfIssue(TOOLCHAIN.messages, TOOLCHAIN.day, github);
    expect(writes(calls).map((call) => call.body['title'])).toEqual([TOOLCHAIN.nl]);
  });
});

// --- AC-23: frozen GitHub texts through g2Copy ----------------------------------------------------------------------------

// The frozen fixtures under deel-h/frozen/ are merged PR bodies with `## Leerpunt` and owner comments, read once from
// GitHub by the main session. The copy goes through g2Copy, which throws on a concept the table lacks; that is turned into
// a failing assertion here so the test goes red on a missing concept, not on an error.
const copyOf = (text: string): string => {
  try {
    return g2Copy(text, LESSON_CONCEPTS);
  } catch (error) {
    return `g2Copy failed: ${error instanceof Error ? error.message : String(error)}`;
  }
};
const FROZEN_BODIES = ['frozen/pr-with-evidence.md', 'frozen/pr-with-baseline.md'];

describe('english-conversion-expand/AC-23: frozen GitHub texts', () => {
  test('english-conversion-expand/AC-23: the word table holds the concepts of the lesson section', () => {
    for (const name of LESSON_CONCEPTS) expect(Object.keys(WORDS), name).toContain(name);
  });

  test.each(FROZEN_BODIES)(
    'english-conversion-expand/AC-23: the copy of %s has the English section heading',
    (file) => {
      const copy = copyOf(fixture(file));
      expect(copy).toContain(SECTION.headings.en);
      expect(copy).not.toContain(SECTION.headings.nl);
    },
  );

  test.each(FROZEN_BODIES)('english-conversion-expand/AC-23: the copy of %s reads like the frozen original', (file) => {
    const original = fixture(file);
    const expected = parsed(original);
    expect(expected.length).toBeGreaterThan(0);
    expect(parsed(copyOf(original))).toEqual(expected);
  });

  test('english-conversion-expand/AC-23: the copy of a frozen body gets the same plan', () => {
    const original = fixture('frozen/pr-with-evidence.md');
    const closed = parsed(original).map((row) => ({
      nummer: row.nummer,
      labels: ['leerpunt'],
      body: SECTION.issueBodyPlace,
    }));
    const plan = (body: string) => bewijsPlan({ gesloten: closed, body, diff: DIFF });
    expect(plan(original).fouten).toEqual([]);
    expect(plan(copyOf(original))).toEqual(plan(original));
  });

  test('english-conversion-expand/AC-23: the copy of a frozen baseline body passes the scenario check', () => {
    const original = fixture('frozen/pr-with-baseline.md');
    const [row] = parsed(original);
    const [copied] = parsed(copyOf(original));
    expect(row).toBeDefined();
    expect(copied).toBeDefined();
    if (row === undefined || copied === undefined) return;
    expect(scenarioFout(original, row)).toEqual([]);
    expect(scenarioFout(copyOf(original), copied)).toEqual(scenarioFout(original, row));
  });

  test('english-conversion-expand/AC-23: the copy of the frozen owner comments gives the same results', () => {
    const frozen = unsafeCast<{ outdated: string[]; duplicate: string[]; resolved: string[] }>(
      json('frozen/owner-comments.json'),
      SHAPE,
    );
    for (const [body] of [frozen.outdated, frozen.duplicate, frozen.resolved].map((list) => list)) {
      expect(body).toBeDefined();
      expect(copyOf(body ?? '')).not.toBe(body);
    }
    const verdict = (text: string) =>
      sluitOordeel(OWNER.issueNumber, { prs: [], comments: [comment(text)], accounts: OWNER.accounts });
    const targets = (text: string) => duplicaatDoelen(OWNER.issueNumber, [comment(text)], OWNER.accounts);
    const references = (text: string) => leesOpgelost(text);
    for (const text of frozen.outdated) {
      expect(verdict(text)).toBe('achterhaald');
      expect(verdict(copyOf(text))).toBe(verdict(text));
    }
    for (const text of frozen.duplicate) {
      expect(targets(text)).toEqual([7]);
      expect(targets(copyOf(text))).toEqual(targets(text));
    }
    for (const text of frozen.resolved) {
      expect(references(text)).not.toBeNull();
      expect(references(copyOf(text))).toEqual(references(text));
    }
  });
});
