import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { opslagmap } from '../../rails/hooks/lib/meting.mjs';
import { bewakingMeldingIn } from '../../scripts/kit/bewaking.mjs';
import { krapEnBelast, weinigGeheugen } from '../../scripts/kit/geheugen.mjs';
import { feitenAanroepen } from '../../scripts/kit/leespad-feiten.mjs';
import { APP_STUB, AppInitError, appAgentregels, planAppInit } from '../../scripts/kit/app-init.mjs';
import { receptFouten } from '../../scripts/kit/check-schillen.mjs';
import { maakEnvLocal } from '../../scripts/kit/nieuwe-app.mjs';
import { bestandsplan, namen, plan } from '../../scripts/kit/new-resource.mjs';
import { doelProbleem, normViolations } from '../../scripts/kit/normen.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { receptRolhekViolations } from '../../scripts/kit/recept-rolhek.mjs';
import { kaartRijen, receptRijen, receptenSectie } from '../../scripts/kit/recepten.mjs';
import { fragmentFout, leesFragment, releaseSectie, releasesUit } from '../../scripts/kit/template-release.mjs';
import { templateStand } from '../../scripts/kit/template-status.mjs';
import { zonderPromptViolations } from '../../scripts/kit/zonder-prompt.mjs';
import { envPairs, envWithout } from '../support/env-pairs.ts';
import { ruleId } from '../support/rule-ids.ts';
import {
  CHANGELOG,
  FRAGMENTEN,
  TEMPLATE_RELEASES,
  bouwApp,
  bouwTemplate,
  changelogTekst,
  git,
  ruimOp,
  schrijf,
  tijdelijkeMap,
} from './template-release-kit';

// Spec english-conversion-expand, part J (generators and the rest of the kit): AC-26 the readers of the kit accept the
// English forms (here: `normen` `dropped:` and `template-release` `kind:`, `### When updating`, the fragment kinds), AC-27
// the generators stay byte-equal. The Dutch and English test data lives in the fixture files of
// test/scripts/fixtures/english-conversion/expand/deel-j/; this file holds none.
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/english-conversion/expand/deel-j');
const read = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');
const json = (name: string): unknown => JSON.parse(read(name));
const fill = (template: string, values: Record<string, string>): string =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{{${key}}}`, value), template);
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// --- AC-26: normen ('geschrapt:' / 'dropped:') ---------------------------------------------------------------------------

interface NormenFixture {
  intro: string;
  bookBase: string;
  bookHead: string;
  dropLine: string;
  newLine: string;
  shortLine: string;
  words: [string, string];
  unknownWords: string[];
  goodReason: string;
  shortReason: string;
}
const NORMEN = unsafeCast<NormenFixture>(json('normen.json'), 'fixture normen.json has the shape of NormenFixture');
const [DUTCH_WORD, ENGLISH_WORD] = NORMEN.words;

const list = (word: string, ...lines: string[]): string =>
  NORMEN.intro + lines.map((line) => fill(line, { word })).join('');
const WITHOUT_BYTES = { oud: {}, nieuw: {} };
const keys = (violations: { key: string }[]): string[] => violations.map(({ key }) => key).toSorted();

/** One shrink-check run of `normen`: the rulebook before and after, and the list before and after. */
function run(books: { base: string; head: string }, lists: { base: string; head: string }) {
  return normViolations({
    boek: { oud: books.base, nieuw: books.head },
    lijst: { oud: lists.base, nieuw: lists.head },
    bytes: WITHOUT_BYTES,
  });
}

describe('normen: the dropped keyword', () => {
  const books = { base: NORMEN.bookBase, head: NORMEN.bookHead };
  const baseLines = [NORMEN.dropLine];
  const headLines = [NORMEN.dropLine, NORMEN.newLine];

  test.each([
    ['Dutch base and Dutch head', DUTCH_WORD, DUTCH_WORD],
    ['English base and English head', ENGLISH_WORD, ENGLISH_WORD],
    ['Dutch base and English head', DUTCH_WORD, ENGLISH_WORD],
  ])('english-conversion-expand/AC-26: the shrink check is green in the run %s', (_run, baseWord, headWord) => {
    const violations = run(books, { base: list(baseWord, ...baseLines), head: list(headWord, ...headLines) });
    expect(violations.map(({ message }) => message)).toStrictEqual([]);
  });

  test.each([
    ['Dutch base and Dutch head', DUTCH_WORD, DUTCH_WORD],
    ['English base and English head', ENGLISH_WORD, ENGLISH_WORD],
    ['Dutch base and English head', DUTCH_WORD, ENGLISH_WORD],
  ])(
    'english-conversion-expand/AC-26: a line that vanished from the list gives the same keys in the run %s',
    (_run, baseWord, headWord) => {
      const expected = keys(
        run(books, { base: list(DUTCH_WORD, ...headLines), head: list(DUTCH_WORD, NORMEN.newLine) }),
      );
      expect(expected.some((key) => key.includes(':weg:'))).toBe(true);
      const actual = keys(run(books, { base: list(baseWord, ...headLines), head: list(headWord, NORMEN.newLine) }));
      expect(actual).toStrictEqual(expected);
    },
  );

  test('english-conversion-expand/AC-26: dropped: with a reason of at least three words is a valid target', () => {
    const stand = { gedefinieerd: new Set<string>(), keten: new Map<string, string>() };
    expect(doelProbleem(`${ENGLISH_WORD} ${NORMEN.goodReason}`, stand)).toBeNull();
    expect(doelProbleem(`${DUTCH_WORD} ${NORMEN.goodReason}`, stand)).toBeNull();
  });

  test('english-conversion-expand/AC-26: dropped: with a short reason is refused like the Dutch form', () => {
    const stand = { gedefinieerd: new Set<string>(), keten: new Map<string, string>() };
    const dutch = doelProbleem(`${DUTCH_WORD} ${NORMEN.shortReason}`, stand);
    expect(dutch).not.toBeNull();
    expect(doelProbleem(`${ENGLISH_WORD} ${NORMEN.shortReason}`, stand)).toBe(dutch);
  });

  test('english-conversion-expand/AC-26: a short dropped: reason is red in the whole list, with the Dutch keys', () => {
    const lines = [NORMEN.shortLine, NORMEN.newLine];
    const dutch = run(books, { base: NORMEN.intro, head: list(DUTCH_WORD, ...lines) });
    const english = run(books, { base: NORMEN.intro, head: list(ENGLISH_WORD, ...lines) });
    expect(dutch.length).toBeGreaterThan(0);
    expect(english.map(({ message }) => message)).toStrictEqual(dutch.map(({ message }) => message));
  });

  test.each(NORMEN.unknownWords)('english-conversion-expand/AC-26: the unknown keyword %s is refused', (word) => {
    const violations = run(books, { base: NORMEN.intro, head: list(word, ...headLines) });
    expect(violations.some(({ key }) => key.includes(':doel:'))).toBe(true);
  });
});

// --- AC-26: template-release (kind:, ### When updating, the fragment kinds) ---------------------------------------------

interface ReleaseFixture {
  fragment: string;
  changelog: string;
  kinds: [string, string][];
  keyPair: [string, string];
  updatePair: [string, string];
  unknownKinds: string[];
  unknownUpdateHeadings: string[];
  fragmentName: string;
  bothUpdatesFragment: string;
  bothUpdatesMessage: string;
  bothKeysFragments: string[];
  bothKeysMessage: string;
  bothChangelog: string;
  bothChangelogMessage: string;
}
const RELEASE = unsafeCast<ReleaseFixture>(
  json('release.json'),
  'fixture release.json has the shape of ReleaseFixture',
);
const [DUTCH_KEY, ENGLISH_KEY] = RELEASE.keyPair;
const [DUTCH_UPDATE, ENGLISH_UPDATE] = RELEASE.updatePair;
const fragment = (key: string, kind: string, update: string): string => fill(RELEASE.fragment, { key, kind, update });

describe('template-release: English fragment words', () => {
  test.each(RELEASE.kinds)(
    'english-conversion-expand/AC-26: kind: %s is the same fragment as the Dutch kind (%s)',
    (dutchKind, englishKind) => {
      const dutch = fragment(DUTCH_KEY, dutchKind, DUTCH_UPDATE);
      const english = fragment(ENGLISH_KEY, englishKind, ENGLISH_UPDATE);
      expect(fragmentFout(RELEASE.fragmentName, dutch)).toBeNull();
      expect(fragmentFout(RELEASE.fragmentName, english)).toBeNull();
      expect(leesFragment(english)).toStrictEqual(leesFragment(dutch));
      const release = { versie: '1.2.0', datum: '2026-01-02' };
      expect(releaseSectie(release, [{ naam: RELEASE.fragmentName, fragment: leesFragment(english) }])).toBe(
        releaseSectie(release, [{ naam: RELEASE.fragmentName, fragment: leesFragment(dutch) }]),
      );
    },
  );

  test('english-conversion-expand/AC-26: the Dutch key with an English kind and the English key with a Dutch kind are read on their own', () => {
    const [dutchKind, englishKind] = RELEASE.kinds[2] ?? ['', ''];
    const expected = leesFragment(fragment(DUTCH_KEY, dutchKind, DUTCH_UPDATE));
    expect(fragmentFout(RELEASE.fragmentName, fragment(ENGLISH_KEY, dutchKind, ENGLISH_UPDATE))).toBeNull();
    expect(leesFragment(fragment(ENGLISH_KEY, dutchKind, ENGLISH_UPDATE))).toStrictEqual(expected);
    expect(fragmentFout(RELEASE.fragmentName, fragment(DUTCH_KEY, englishKind, DUTCH_UPDATE))).toBeNull();
    expect(leesFragment(fragment(DUTCH_KEY, englishKind, DUTCH_UPDATE))).toStrictEqual(expected);
  });

  test.each(RELEASE.unknownKinds)('english-conversion-expand/AC-26: the unknown kind "%s" is refused', (kind) => {
    const dutch = fragmentFout(RELEASE.fragmentName, fragment(DUTCH_KEY, kind, DUTCH_UPDATE));
    const english = fragmentFout(RELEASE.fragmentName, fragment(ENGLISH_KEY, kind, ENGLISH_UPDATE));
    expect(english).not.toBeNull();
    expect(english).toBe(dutch);
  });

  test.each(RELEASE.unknownUpdateHeadings)(
    'english-conversion-expand/AC-26: the heading "%s" is not the update heading',
    (heading) => {
      // The Dutch key keeps this negative independent of the `kind:` reader: only the heading is under test.
      const [dutchKind] = RELEASE.kinds[2] ?? ['', ''];
      const refused = fragmentFout(RELEASE.fragmentName, fragment(DUTCH_KEY, dutchKind, heading));
      expect(refused).toContain('is not allowed');
      expect(refused).toContain(heading);
    },
  );

  test('english-conversion-expand/AC-26: ### When updating gives the same release notes as the Dutch heading', () => {
    const dutch = releasesUit(fill(RELEASE.changelog, { update: DUTCH_UPDATE }));
    const english = releasesUit(fill(RELEASE.changelog, { update: ENGLISH_UPDATE }));
    expect(dutch[0]?.notities.length).toBeGreaterThan(0);
    expect(english).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-26: a fragment whose English update heading has no item is refused like the Dutch one', () => {
    const [, englishKind] = RELEASE.kinds[2] ?? ['', ''];
    const bare = (key: string, kind: string, update: string): string =>
      fragment(key, kind, update).replace(/\n- Draai het opnieuw\.\n$/, '\n');
    const dutch = fragmentFout(RELEASE.fragmentName, bare(DUTCH_KEY, 'opgelost', DUTCH_UPDATE));
    expect(dutch).not.toBeNull();
    const english = fragmentFout(RELEASE.fragmentName, bare(ENGLISH_KEY, englishKind, ENGLISH_UPDATE));
    expect(english).toContain('without a list item');
  });

  test.each([
    ['Dutch first', DUTCH_UPDATE, ENGLISH_UPDATE],
    ['English first', ENGLISH_UPDATE, DUTCH_UPDATE],
  ])(
    'english-conversion-expand/AC-26: both update headings in one fragment give the exact D23 message (%s)',
    (_order, first, second) => {
      const both = fill(RELEASE.bothUpdatesFragment, { first, second });
      expect(fragmentFout(RELEASE.fragmentName, both)).toBe(RELEASE.bothUpdatesMessage);
    },
  );

  test.each<[string, number]>([
    ['Dutch first', 0],
    ['English first', 1],
  ])(
    'english-conversion-expand/AC-26: both front-matter keys in one fragment give the exact D23 message (%s)',
    (_order, index) => {
      expect(fragmentFout(RELEASE.fragmentName, RELEASE.bothKeysFragments[index] ?? '')).toBe(RELEASE.bothKeysMessage);
    },
  );

  test.each([
    ['Dutch first', DUTCH_UPDATE, ENGLISH_UPDATE],
    ['English first', ENGLISH_UPDATE, DUTCH_UPDATE],
  ])(
    'english-conversion-expand/AC-26: a release section with both update headings throws the exact D23 message (%s)',
    (_order, first, second) => {
      const changelog = fill(RELEASE.bothChangelog, { first, second });
      expect(() => releasesUit(changelog)).toThrow(new RegExp(`^${escapeRegExp(RELEASE.bothChangelogMessage)}$`));
    },
  );
});

// --- AC-27: the generators stay byte-equal -------------------------------------------------------------------------------

// The hashes below were taken on main before phase 2 part J; generator output switches in phase 6.
const GOLDEN = unsafeCast<Record<string, string>>(json('golden.json'), 'fixture golden.json maps names to hashes');
interface GoldenInputs {
  release: { versie: string; datum: string };
  fragments: { naam: string; tekst: string }[];
  status: { version: string; readme: string; fragments: Record<string, string> };
}
const GOLDEN_INPUTS = unsafeCast<GoldenInputs>(
  json('golden-inputs.json'),
  'fixture golden-inputs.json has the shape of GoldenInputs',
);
const ROOT = path.resolve(import.meta.dirname, '../..');
// The files plan() reads of the repo, frozen as they were on b56db7f's template (suffix `.fixture`, so no tool lints or
// typechecks them). Not the live files: after `app:init` and `new:resource` (check:new-resource) those are the app's, and
// a later template edit would move the golden too. Of db/migrations plan() reads only the names (the version after the
// latest) and whether a table `golden_items` exists, so one stub with the latest name is enough.
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
  'docs/operations/privacyregister.md',
];
const LATEST_MIGRATION = '20261202120000_file_deletion_jobs.sql';
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function resourceRoot(spec: string | null): string {
  const root = mkdtempSync(path.join(tmpdir(), 'expand-kit-'));
  dirs.push(root);
  for (const file of NEEDED) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), read(`new-resource/${file}.fixture`));
  }
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  writeFileSync(path.join(root, 'db/migrations', LATEST_MIGRATION), '-- stub: plan() reads only the name\n');
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec !== null) writeFileSync(path.join(root, 'docs/specs/golden-items.md'), spec);
  return root;
}

const hashOf = (files: { pad: string; inhoud: string }[]): string =>
  sha256(files.map(({ pad, inhoud }) => `${pad}\n${inhoud}`).join('\n--\n'));

describe('generators: output is byte-equal to before phase 2', () => {
  test('english-conversion-expand/AC-27: new-resource writes the same spec skeleton', async () => {
    // CHANGED (english-conversion-expand/AC-27, english-conversion-strings/AC-31): golden `newResourceSkeleton` follows the
    // English spec skeleton scripts/kit/templates/spec.md.tmpl of phase 6 part Y (K5, D4 exception); was 5b34f8b8…2a65.
    // AC text holds: the AC keeps the generator output byte-equal until phase 6, and part Y is that phase-6 change.
    // CHANGED (account-module/AC-41): the example of a route is src/api/routes/files.ts; was 48371dde…a563.
    const skeleton = await plan(resourceRoot(null), 'golden-items');
    expect(sha256(skeleton.bestanden[0]?.inhoud ?? '')).toBe(GOLDEN['newResourceSkeleton']);
  });

  test('english-conversion-expand/AC-27: new-resource writes the same files for an approved spec', async () => {
    const root = resourceRoot('---\nstatus: goedgekeurd\nnamespace: golden-items\n---\n\n# golden-items\n');
    const built = await plan(root, 'golden-items', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    // CHANGED (ticket 25): the golden `newResourceBuild` (was 82fa0b61…9531) follows the comment of the migration template,
    // which now points at the golden path instead of a removed review.
    expect(hashOf(built.bestanden)).toBe(GOLDEN['newResourceBuild']);
    expect(sha256(JSON.stringify([built.gates, built.declaratie]))).toBe(GOLDEN['newResourceGates']);
    expect(sha256(JSON.stringify(bestandsplan(namen('golden-items'), '20000101000000')))).toBe(
      GOLDEN['newResourcePlan'],
    );
  });

  test('english-conversion-expand/AC-27: the spec template is unchanged', () => {
    // CHANGED (english-conversion-expand/AC-27): the R-id rename may rename the one R-id in the template; everything else stays byte-equal
    const specTemplate = readFileSync(path.join(ROOT, 'docs/specs/_template.md'), 'utf8').replaceAll(
      ruleId('R-WERK-04'),
      'R-WERK-04',
    );
    // CHANGED (english-conversion-expand/AC-27, english-conversion-strings/AC-31): goldens `specTemplate` (was
    // 9d94b44f…252f) and `specSkeletonTemplate` (was 071b46ad…a21a) follow the English templates of phase 6 part Y (K5,
    // D4 exception). AC text holds: the templates stay byte-equal until phase 6, and part Y is that phase-6 change.
    // CHANGED (build-skills/AC-11): the golden `specTemplate` (was 21566f95…5b82) follows the new name of the skill
    // `new-integration`, the only change in that file.
    // CHANGED (account-module/AC-41): the example of a route in both templates is src/api/routes/files.ts; were
    // dab3c1c3…0eb1 and 054e97f3…2a78.
    // CHANGED (ADR 0100 point 4): the golden `specTemplate` (was 0265ecff…4984) follows the sentence that the absence of
    // something removed is no criterion.
    expect(sha256(specTemplate)).toBe(GOLDEN['specTemplate']);
    expect(sha256(readFileSync(path.join(ROOT, 'scripts/kit/templates/spec.md.tmpl'), 'utf8'))).toBe(
      GOLDEN['specSkeletonTemplate'],
    );
  });

  test('english-conversion-expand/AC-27: the mini spec template is unchanged', () => {
    // CHANGED (english-conversion-expand/AC-27, english-conversion-strings/AC-31): golden `specMini` follows the English
    // docs/specs/_mini.md of phase 6 part Y (K5, D4 exception); was 872c5def…6bde. AC text holds: the template stays
    // byte-equal until phase 6, and part Y is that phase-6 change.
    // CHANGED (ADR 0128, ticket 67): the intro of the mini spec no longer covers functional UI; was 573325b9…e89b.
    // CHANGED (account-module/AC-41): the example of a route is src/api/routes/files.ts; was 4d4ba8ae…563e.
    expect(sha256(readFileSync(path.join(ROOT, 'docs/specs/_mini.md'), 'utf8'))).toBe(GOLDEN['specMini']);
  });

  // The golden values of the next tests come from the code of b56db7f, the commit before the part A merge (#1150).
  test('english-conversion-expand/AC-27: template-release writes the same release section', () => {
    const fragments = GOLDEN_INPUTS.fragments.map(({ naam, tekst }) => {
      expect(fragmentFout(naam, tekst), naam).toBeNull();
      return { naam, fragment: leesFragment(tekst) };
    });
    const section = releaseSectie(GOLDEN_INPUTS.release, fragments);
    expect(section).toContain('### When updating\n');
    expect(sha256(section)).toBe(GOLDEN['releaseSection']);
  });

  test.each([
    ['the tag is present', true, 'statusTagPresent'],
    ['the tag is missing', false, 'statusTagMissing'],
  ])(
    'english-conversion-expand/AC-27: template-status writes the same lines in the template when %s',
    (_when, tag, key) => {
      const { version, readme, fragments } = GOLDEN_INPUTS.status;
      const root = `${tijdelijkeMap('expand-kit-golden-status')}/template`;
      mkdirSync(root);
      bouwTemplate(root, { totEnMet: version });
      if (!tag) git(root, 'tag', '-d', `template-v${version}`);
      schrijf(root, {
        [`${FRAGMENTEN}/README.md`]: readme,
        ...Object.fromEntries(Object.entries(fragments).map(([name, text]) => [`${FRAGMENTEN}/${name}`, text])),
      });
      git(root, 'add', '-A');
      git(root, 'commit', '-q', '-m', 'fragmenten');
      expect(sha256(templateStand(root).join('\n'))).toBe(GOLDEN[key]);
    },
  );

  test('english-conversion-expand/AC-27: app-init writes the same files', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'expand-kit-app-'));
    dirs.push(root);
    const files: Record<string, string> = {
      'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
      'README.md':
        '# App-template\n\nFundering voor apps.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
      'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
      'src/web/index.html': '<!doctype html><html><head><title>App-template</title></head></html>\n',
      '.claude/gates.json':
        '{\n  "paden": {\n    "AGENTS.md": { "besluit": "eigenaar" },\n    "src/**": { "besluit": "agent" }\n  },\n  "template": { "repository": "Owner/template" },\n  "goedkeurders": ["someone"]\n}\n',
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    const written = planAppInit(root, { slug: 'golden-app', name: 'Golden App', sha: 'abc1234', owner: 'owner-login' });
    // CHANGED (english-conversion-docs/AC-24): golden `appInit` follows the English origin line `Built on […]` that app:init
    // writes since part W (owner decision 2026-12-06); was dfd20370…607d. Every other byte of the output is unchanged.
    // CHANGED (template release 0.5.0): the changelog of the app names the current template version, so a release changes the
    // bytes. The golden is of version 0.4.0: that line is checked here and hashed with that version.
    const started = (version: string): string => `- Started from template v${version} (abc1234).\n`;
    const changelog = written.find(({ pad }) => pad === 'CHANGELOG.md');
    expect(changelog?.inhoud).toContain(started(TEMPLATE_VERSION));
    const ofGolden = written.map(({ pad, inhoud }) => ({
      pad,
      inhoud: inhoud.replace(started(TEMPLATE_VERSION), started('0.4.0')),
    }));
    expect(hashOf(ofGolden)).toBe(GOLDEN['appInit']);
    expect(sha256(APP_STUB + appAgentregels('Golden App'))).toBe(GOLDEN['appAgentRules']);
  });

  test('english-conversion-expand/AC-27: nieuwe-app writes the same .env.local', () => {
    const example = readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    const ports = { pg: 54330, mailUi: 54331, smtp: 54332, api: 8790, web: 5180, origin: 'http://localhost:5180' };
    expect(sha256(maakEnvLocal(example, ports))).toBe(GOLDEN['nieuweAppEnv']);
  });
});

// --- AC-26: recepten and recept-rolhek (recipeTable, refusalWord) -----------------------------------------------------------

interface Cells {
  task: string;
  local: string;
  same: string;
}
interface RecipesFixture {
  card: string;
  dutch: Cells;
  english: Cells;
  mixedHeaders: Cells[];
  nearMissHeaders: Cells[];
  dutchUnknownHeader: Cells;
  mixedSameRows: string;
  nearMissSame: string[];
}
const RECIPES = unsafeCast<RecipesFixture>(
  json('recepten.json'),
  'fixture recepten.json has the shape of RecipesFixture',
);
const card = (cells: Cells): string => fill(RECIPES.card, { ...cells });
const DUTCH_ROWS = receptRijen(card(RECIPES.dutch));

describe('recepten: the table in English', () => {
  test.each([
    ['the English header and `same`', RECIPES.english],
    ['a Dutch task column and an English local column', RECIPES.mixedHeaders[0]],
    ['an English task column and a Dutch local column', RECIPES.mixedHeaders[1]],
  ])('english-conversion-expand/AC-26: %s give the same rows as the Dutch table', (_name, cells) => {
    expect(DUTCH_ROWS).toHaveLength(2);
    expect(DUTCH_ROWS[0]?.cloud).toBe(DUTCH_ROWS[0]?.lokaal);
    expect(receptRijen(card(unsafeCast<Cells>(cells, 'a row of the fixture list is a Cells record')))).toStrictEqual(
      DUTCH_ROWS,
    );
  });

  test('english-conversion-expand/AC-26: kaartRijen gives the same line numbers for the English table', () => {
    expect(kaartRijen(card(RECIPES.dutch))).toHaveLength(2);
    expect(kaartRijen(card(RECIPES.english))).toStrictEqual(kaartRijen(card(RECIPES.dutch)));
  });

  test('english-conversion-expand/AC-26: `same` in one row and `idem` in another both take the local cell', () => {
    const rows = kaartRijen(RECIPES.mixedSameRows);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.cloud).toBe(row.lokaal);
  });

  test.each([true, false])(
    'english-conversion-expand/AC-26: the facts section gives the same output (cloud %s)',
    (cloud) => {
      const options = { cloud, alle: false };
      expect(receptenSectie(card(RECIPES.english), options)).toStrictEqual(
        receptenSectie(card(RECIPES.dutch), options),
      );
    },
  );

  test.each(RECIPES.nearMissHeaders)(
    'english-conversion-expand/AC-26: the near-miss header "$task | $local" is refused like an unknown Dutch one',
    (cells) => {
      const dutch = receptenSectie(card(RECIPES.dutchUnknownHeader), { cloud: false, alle: false });
      expect(kaartRijen(card(cells))).toStrictEqual([]);
      expect(kaartRijen(card(RECIPES.dutchUnknownHeader))).toStrictEqual([]);
      expect(receptenSectie(card(cells), { cloud: false, alle: false })).toStrictEqual(dutch);
    },
  );

  test.each(RECIPES.nearMissSame)('english-conversion-expand/AC-26: the cloud cell "%s" stays literal', (same) => {
    const rows = kaartRijen(card({ ...RECIPES.dutch, same }));
    expect(rows[0]?.cloud).toBe(same);
    expect(rows[0]?.cloud).not.toBe(rows[0]?.lokaal);
  });
});

interface RefusalFixture {
  command: string;
  skill: string;
  pairs: [string, string][];
  nearMiss: string[];
  listPairs: [string, string][];
  codeBlock: [string, string];
  card: string;
  cardCells: Record<
    'dutch' | 'english' | 'dutchRefusal' | 'englishRefusal',
    { task: string; local: string; cloud: string }
  >;
}
const REFUSAL = unsafeCast<RefusalFixture>(
  json('recept-rolhek.json'),
  'fixture recept-rolhek.json has the shape of RefusalFixture',
);
const CARD_FILE = 'docs/operations/recepten.md';
const GATES_FILE = '.claude/gates.json';
const SETTINGS_FILE = '.claude/settings.json';

function recipeViolations(extra: Record<string, string>) {
  const files: Record<string, string> = {
    [GATES_FILE]: readFileSync(path.resolve(import.meta.dirname, '../..', GATES_FILE), 'utf8'),
    [SETTINGS_FILE]: readFileSync(path.resolve(import.meta.dirname, '../..', SETTINGS_FILE), 'utf8'),
    ...extra,
  };
  return receptRolhekViolations(Object.keys(files), (file) => files[file] ?? '');
}
const skillViolations = (text: string) => recipeViolations({ [REFUSAL.skill]: text });
const refusedKey = `docs:recept-rolhek:${REFUSAL.skill}:${REFUSAL.command}`;

describe('recept-rolhek: refusal words and the card in English', () => {
  test.each(REFUSAL.pairs)(
    'english-conversion-expand/AC-26: %j and its English form both exempt the command',
    (dutch, english) => {
      expect(skillViolations(dutch)).toStrictEqual([]);
      expect(skillViolations(english)).toStrictEqual([]);
    },
  );

  test('english-conversion-expand/AC-26: without a refusal word the command is reported, in Dutch and English', () => {
    const dutch = skillViolations(`Push met \`${REFUSAL.command}\`.\n`);
    expect(dutch.map(({ key }) => key)).toStrictEqual([refusedKey]);
    expect(skillViolations(`Push with \`${REFUSAL.command}\`.\n`)).toStrictEqual(dutch);
  });

  test.each(REFUSAL.nearMiss)('english-conversion-expand/AC-26: the near miss %j is not a refusal word', (text) => {
    expect(skillViolations(text).map(({ key }) => key)).toStrictEqual([refusedKey]);
  });

  test.each(REFUSAL.listPairs)(
    'english-conversion-expand/AC-26: %j and its English form give the same violation',
    (dutch, english) => {
      expect(skillViolations(dutch).map(({ key }) => key)).toStrictEqual([refusedKey]);
      expect(skillViolations(english)).toStrictEqual(skillViolations(dutch));
    },
  );

  test('english-conversion-expand/AC-26: a code block has no refusal exemption in English either', () => {
    const [dutch, english] = REFUSAL.codeBlock;
    expect(skillViolations(dutch)).toHaveLength(1);
    expect(skillViolations(english)).toStrictEqual(skillViolations(dutch));
  });

  test('english-conversion-expand/AC-26: the English card header reports like the Dutch one, `same` like `idem`', () => {
    const cells = REFUSAL.cardCells;
    const dutch = recipeViolations({ [CARD_FILE]: fill(REFUSAL.card, cells.dutch) });
    expect(dutch.map(({ key }) => key)).toStrictEqual([`docs:recept-rolhek:${CARD_FILE}:${REFUSAL.command}`]);
    expect(recipeViolations({ [CARD_FILE]: fill(REFUSAL.card, cells.english) })).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-26: the card has no refusal exemption under an English header', () => {
    const cells = REFUSAL.cardCells;
    const dutch = recipeViolations({ [CARD_FILE]: fill(REFUSAL.card, cells.dutchRefusal) });
    expect(dutch).toHaveLength(1);
    expect(recipeViolations({ [CARD_FILE]: fill(REFUSAL.card, cells.englishRefusal) })).toStrictEqual(dutch);
  });
});

// --- AC-26: the zonder-prompt module (noPrompt) ----------------------------------------------------------------------

interface SettingsFixture {
  excluded: string[];
  allow: string[];
  ask: string[];
}
interface NoPromptFixture {
  doc: string;
  settings: Record<'gh' | 'ghAllowed' | 'list' | 'two', SettingsFixture>;
  claimPairs: [string, string][];
  listPairs: [string, string][];
  mixedClaims: [string, string];
  dutchMixedBaseline: string;
  roleGate: [string, string][];
  roleGateNearMiss: [string, string][];
  claimNearMiss: [string, string][];
  separatorNearMiss: [string, string][];
  inCode: string[];
  copy: { unchanged: string[]; pairs: [string, string][] };
}
const NO_PROMPT = unsafeCast<NoPromptFixture>(
  json('zonder-prompt.json'),
  'fixture zonder-prompt.json has the shape of NoPromptFixture',
);

function promptViolations(text: string, settings: SettingsFixture) {
  const files: Record<string, string> = {
    [SETTINGS_FILE]: JSON.stringify({
      permissions: { allow: settings.allow, ask: settings.ask, deny: [] },
      sandbox: { autoAllowBashIfSandboxed: true, excludedCommands: settings.excluded },
    }),
    [NO_PROMPT.doc]: text,
  };
  return zonderPromptViolations(Object.keys(files), (file) => files[file] ?? '');
}
const { settings: SETTINGS } = NO_PROMPT;

describe('zonder-prompt: the claim and its separators in English', () => {
  test.each(NO_PROMPT.claimPairs)(
    'english-conversion-expand/AC-26: %j and its English form give the same violation',
    (dutch, english) => {
      const expected = promptViolations(dutch, SETTINGS.gh);
      expect(expected).toHaveLength(1);
      expect(promptViolations(english, SETTINGS.gh)).toStrictEqual(expected);
      expect(promptViolations(english, SETTINGS.ghAllowed)).toStrictEqual(promptViolations(dutch, SETTINGS.ghAllowed));
    },
  );

  test.each(NO_PROMPT.listPairs)(
    'english-conversion-expand/AC-26: the list %j reads the same with and / or in English',
    (dutch, english) => {
      const expected = promptViolations(dutch, SETTINGS.list);
      expect(expected).toHaveLength(1);
      expect(promptViolations(english, SETTINGS.list)).toStrictEqual(expected);
    },
  );

  test('english-conversion-expand/AC-26: a Dutch and an English word in one line read like the all-Dutch line', () => {
    const expected = promptViolations(NO_PROMPT.dutchMixedBaseline, SETTINGS.two);
    expect(expected).toHaveLength(2);
    for (const line of NO_PROMPT.mixedClaims) expect(promptViolations(line, SETTINGS.two)).toStrictEqual(expected);
  });

  test.each(NO_PROMPT.roleGate)(
    'english-conversion-expand/AC-26: the role gate sentence %j skips the claim like the Dutch one',
    (dutch, english) => {
      expect(promptViolations(dutch, SETTINGS.gh)).toStrictEqual([]);
      expect(promptViolations(english, SETTINGS.gh)).toStrictEqual([]);
    },
  );

  test.each(NO_PROMPT.roleGate)(
    'english-conversion-expand/AC-26: control, without the role gate word %j is one violation',
    (dutch, english) => {
      for (const line of [dutch, english]) {
        const control = line.replace(/rolhek|role gate|hooks/gi, 'this');
        expect(control).not.toBe(line);
        expect(promptViolations(control, SETTINGS.gh)).toHaveLength(1);
      }
    },
  );

  test.each(NO_PROMPT.roleGateNearMiss)(
    'english-conversion-expand/AC-26: the near-miss sentence %j does not skip the claim',
    (dutch, english) => {
      const expected = promptViolations(dutch, SETTINGS.gh);
      expect(expected).toHaveLength(1);
      expect(promptViolations(english, SETTINGS.gh)).toStrictEqual(expected);
    },
  );

  test.each(NO_PROMPT.claimNearMiss)(
    'english-conversion-expand/AC-26: the near-miss claim %j is no claim',
    (dutch, english) => {
      expect(promptViolations(dutch, SETTINGS.gh)).toStrictEqual([]);
      expect(promptViolations(english, SETTINGS.gh)).toStrictEqual([]);
    },
  );

  test.each(NO_PROMPT.separatorNearMiss)(
    'english-conversion-expand/AC-26: the unknown separator in %j ends the list',
    (dutch, english) => {
      const expected = promptViolations(dutch, SETTINGS.two);
      expect(expected).toHaveLength(1);
      expect(promptViolations(english, SETTINGS.two)).toStrictEqual(expected);
    },
  );

  test.each(NO_PROMPT.inCode)('english-conversion-expand/AC-26: a claim inside code is no claim (%j)', (text) => {
    expect(promptViolations(text, SETTINGS.gh)).toStrictEqual([]);
  });
});

// The G2 copy of the noPrompt concept (form `claim`): the words are substituted only inside a claim sentence, outside code.
const claimCopy = (text: string): string => g2Copy(text, ['noPrompt']);

describe('zonder-prompt: g2Copy of the noPrompt concept (form claim)', () => {
  test.each(NO_PROMPT.copy.unchanged)(
    // A claim sentence is detected only by the Dutch phrase, so English prose with `of` / `en` is never rewritten.
    'english-conversion-expand/AC-26: %j has no Dutch claim phrase and stays as it is',
    (text) => {
      expect(claimCopy(text)).toBe(text);
    },
  );

  test.each(NO_PROMPT.copy.pairs)(
    'english-conversion-expand/AC-26: the claim copy of %j substitutes only the claim sentence',
    (dutch, expected) => {
      expect(claimCopy(dutch)).toBe(expected);
    },
  );

  test.each([...NO_PROMPT.copy.pairs, ...NO_PROMPT.copy.unchanged.map((text) => [text, text] as const)])(
    'english-conversion-expand/AC-26: the claim copy is idempotent on the output of %j',
    (_dutch, expected) => {
      expect(claimCopy(expected)).toBe(expected);
    },
  );

  test('english-conversion-expand/AC-26: the copy of a Dutch fixture equals the English element of a pure pair', () => {
    // Both listPairs and the last roleGate pair ("Via hooks:") are pure translations. The claim pairs 0 and 1 translate
    // their opening words too ("Hier draait" / "Here runs"), which g2Copy leaves alone, so they compare from the first
    // code span on; the third (upper case) is never mapped by g2Copy.
    const pure = [...NO_PROMPT.listPairs, ...NO_PROMPT.roleGate.slice(-1)];
    expect(pure).toHaveLength(3);
    for (const [dutch, english] of pure) expect(claimCopy(dutch), dutch).toBe(english);
    const fromCode = (line: string): string => line.slice(line.indexOf('`'));
    for (const [dutch, english] of NO_PROMPT.claimPairs.slice(0, 2))
      expect(fromCode(claimCopy(dutch)), dutch).toBe(fromCode(english));
  });

  test('english-conversion-expand/AC-26: the copy keeps the violations of the Dutch line (same claim, same list)', () => {
    for (const [dutch] of [...NO_PROMPT.claimPairs.slice(0, 2), ...NO_PROMPT.listPairs]) {
      const settings = NO_PROMPT.listPairs.some(([line]) => line === dutch) ? SETTINGS.list : SETTINGS.gh;
      expect(promptViolations(claimCopy(dutch), settings)).toStrictEqual(promptViolations(dutch, settings));
    }
  });
});

// --- AC-26: check-schillen (shellHeading) ----------------------------------------------------------------------------------

interface ShellFixture {
  headings: { dutch: string; english: string };
  bothMessage: string;
  nearMissHeadings: string[];
  dutchNearMissHeading: string;
  required: string[];
  files: string[];
  route: string;
  missingPath: string;
  missingRef: string;
  goldenPath: string;
  skill: string;
}
const SHELL = unsafeCast<ShellFixture>(json('schillen.json'), 'fixture schillen.json has the shape of ShellFixture');

/** A root with the recipe files; `heading` is the whole heading block (it may hold `{{lines}}`), `weg` a reference left out. */
function shellRoot({ heading, weg, extra }: { heading: string; weg?: string; extra?: string }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'expand-kit-shell-'));
  dirs.push(root);
  const put = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  for (const file of SHELL.files) put(file, '// fixture\n');
  const lines = [...SHELL.required.filter((ref) => ref !== weg).map((ref) => `- \`${ref}\``), SHELL.route];
  if (extra !== undefined) lines.push(`- ${extra}`);
  put('docs/gouden-pad.md', fill(SHELL.goldenPath, { heading, lines: lines.join('\n') }));
  put('.claude/skills/new-screen/SKILL.md', SHELL.skill);
  return root;
}
const shellErrors = (options: Parameters<typeof shellRoot>[0]): string[] => receptFouten(shellRoot(options));
const { dutch: DUTCH_SHELL, english: ENGLISH_SHELL } = SHELL.headings;

describe('check-schillen: the shell heading in English', () => {
  test('english-conversion-expand/AC-26: a complete recipe under the English heading gives []', () => {
    expect(shellErrors({ heading: DUTCH_SHELL })).toStrictEqual([]);
    expect(shellErrors({ heading: ENGLISH_SHELL })).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-26: a missing reference gives the same errors under the English heading', () => {
    const dutch = shellErrors({ heading: DUTCH_SHELL, weg: SHELL.missingRef });
    expect(dutch.join('\n')).toContain(SHELL.missingRef);
    expect(shellErrors({ heading: ENGLISH_SHELL, weg: SHELL.missingRef })).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-26: a path that does not exist gives the same error under the English heading', () => {
    const dutch = shellErrors({ heading: DUTCH_SHELL, extra: SHELL.missingPath });
    expect(dutch).toHaveLength(1);
    expect(shellErrors({ heading: ENGLISH_SHELL, extra: SHELL.missingPath })).toStrictEqual(dutch);
  });

  test.each(SHELL.nearMissHeadings)(
    'english-conversion-expand/AC-26: the heading "%s" is refused like an unknown Dutch one',
    (heading) => {
      const dutch = shellErrors({ heading: SHELL.dutchNearMissHeading });
      expect(dutch.length).toBeGreaterThan(0);
      expect(shellErrors({ heading })).toStrictEqual(dutch);
    },
  );

  // CHANGED (english-conversion-expand/AC-26): the assertion `length > 0` becomes the exact D23 message (Dutch heading
  // first, whichever comes first in the file), so a wrong or reordered message is red; the added test below covers the
  // English-first order.
  test('english-conversion-expand/AC-26: the Dutch and the English heading both present is an error, no heading wins', () => {
    const both = `${DUTCH_SHELL}\n\n{{lines}}\n\n${ENGLISH_SHELL}`;
    expect(shellErrors({ heading: both })).toStrictEqual([SHELL.bothMessage]);
  });

  test('english-conversion-expand/AC-26: the same message when the English heading comes first (D23)', () => {
    const both = `${ENGLISH_SHELL}\n\n{{lines}}\n\n${DUTCH_SHELL}`;
    expect(shellErrors({ heading: both })).toStrictEqual([SHELL.bothMessage]);
  });
});

// --- AC-26: template-status (first in its own PR, ### When updating) -------------------------------------------------------

interface StatusFixture {
  notes: {
    dutch: string;
    english: string;
    plain: string;
    wrappedEnglish: string;
    wrappedEnglishLine: string;
    nearMiss: string[];
  };
  headings: { before: string; after: string };
  fragment: string;
  update: string;
  updateHeadings: { dutch: string; english: string };
  nearMissUpdateHeadings: string[];
  countLine: string;
}
const STATUS = unsafeCast<StatusFixture>(
  json('template-status.json'),
  'fixture template-status.json has the shape of StatusFixture',
);
afterEach(ruimOp);

/** An app on 0.2.0 whose template/main changelog carries these notes per release (as template-status-vooraf.test.ts). */
function appWithNotes(notes: Record<string, string[]>): string {
  const base = tijdelijkeMap('expand-kit-status');
  const template = `${base}/template`;
  mkdirSync(template);
  const shas = bouwTemplate(template, { totEnMet: '0.4.0' });
  const app = bouwApp({ template, shas, root: `${base}/app`, versie: '0.2.0' });
  const releases = TEMPLATE_RELEASES.map((release) => ({ ...release, notities: notes[release.versie] ?? [] }));
  schrijf(template, { [CHANGELOG]: changelogTekst(releases.toReversed()) });
  git(template, 'commit', '-q', '-am', 'notities');
  git(app, 'fetch', '-q', '--no-tags', path.resolve(template), 'main:refs/remotes/template/main');
  return app;
}

/** A template on 0.3.0 with these fragments in the fragment folder. */
function templateWith(fragments: Record<string, string>): string {
  const base = tijdelijkeMap('expand-kit-status-template');
  const root = `${base}/template`;
  mkdirSync(root);
  bouwTemplate(root, { totEnMet: '0.3.0' });
  schrijf(root, {
    [`${FRAGMENTEN}/README.md`]: '# Fragments\n',
    ...Object.fromEntries(Object.entries(fragments).map(([name, text]) => [`${FRAGMENTEN}/${name}`, text])),
  });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fragmenten');
  return root;
}
const fragmentWith = (heading: string | null): string =>
  fill(STATUS.fragment, {
    kind: 'toegevoegd',
    update: heading === null ? '' : fill(STATUS.update, { heading }),
  });
const countLine = (total: number, withNote: number): string =>
  fill(STATUS.countLine, { total: String(total), withNote: String(withNote) });

describe('template-status: first in its own PR and the update heading in English', () => {
  test('english-conversion-expand/AC-26: the English marker splits the notes like the Dutch marker', () => {
    const { dutch, english, plain } = STATUS.notes;
    const expected = templateStand(appWithNotes({ '0.3.0': [plain, dutch] }));
    expect(expected).toContain(STATUS.headings.before);
    expect(expected).toContain(STATUS.headings.after);
    const actual = templateStand(appWithNotes({ '0.3.0': [plain, english] }));
    expect(actual.map((line) => (line === `- ${english}` ? `- ${dutch}` : line))).toStrictEqual(expected);
  });

  test('english-conversion-expand/AC-26: the English marker counts with a capital and over a wrapped line', () => {
    const lines = templateStand(appWithNotes({ '0.4.0': [STATUS.notes.wrappedEnglish] }));
    const before = lines.indexOf(STATUS.headings.before);
    const note = lines.indexOf(STATUS.notes.wrappedEnglishLine);
    expect(before).toBeGreaterThan(-1);
    expect(note).toBeGreaterThan(before);
    expect(lines.indexOf(STATUS.headings.after)).toBeGreaterThan(note);
  });

  test.each(STATUS.notes.nearMiss)('english-conversion-expand/AC-26: the near miss %j is not the marker', (note) => {
    const lines = templateStand(appWithNotes({ '0.3.0': [note] }));
    expect(lines).toContain(`- ${note}`);
    expect(lines).not.toContain(STATUS.headings.before);
    expect(lines).not.toContain(STATUS.headings.after);
  });

  test('english-conversion-expand/AC-26: ### When updating counts as an update heading in the fragment count', () => {
    const { dutch, english } = STATUS.updateHeadings;
    const dutchRoot = templateWith({ 'one.md': fragmentWith(dutch), 'two.md': fragmentWith(null) });
    const englishRoot = templateWith({ 'one.md': fragmentWith(english), 'two.md': fragmentWith(null) });
    expect(templateStand(dutchRoot)[2]).toBe(countLine(2, 1));
    expect(templateStand(englishRoot)[2]).toBe(countLine(2, 1));
  });

  test('english-conversion-expand/AC-26: Dutch, English and no update heading in three fragments count two', () => {
    const { dutch, english } = STATUS.updateHeadings;
    const root = templateWith({
      'one.md': fragmentWith(dutch),
      'two.md': fragmentWith(english),
      'three.md': fragmentWith(null),
    });
    expect(templateStand(root)[2]).toBe(countLine(3, 2));
  });

  test.each(STATUS.nearMissUpdateHeadings)(
    'english-conversion-expand/AC-26: the heading "%s" is not counted',
    (heading) => {
      const root = templateWith({ 'one.md': fragmentWith(heading) });
      expect(templateStand(root)[2]).toBe(countLine(1, 0));
    },
  );
});

// --- AC-26: app-init (README headings) -------------------------------------------------------------------------------------

interface AppInitFixture {
  files: Record<string, string>;
  options: { slug: string; name: string; sha: string; owner: string };
  readme: string;
  readmeLastSection: string;
  dutch: { foundation: string; start: string };
  english: { foundation: string; start: string };
  mixed: { foundation: string; start: string }[];
  nearMissFoundation: string[];
  nearMissStart: string[];
  bothStarts: string;
  bothStartsEnglishFirst: string;
  bothMessage: string;
  removedMarker: string;
}
const APP_INIT = unsafeCast<AppInitFixture>(
  json('app-init.json'),
  'fixture app-init.json has the shape of AppInitFixture',
);

function initPlan(readme: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'expand-kit-readme-'));
  dirs.push(root);
  for (const [file, content] of Object.entries({ ...APP_INIT.files, 'README.md': readme })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return planAppInit(root, APP_INIT.options);
}
const readmeOf = (plan: { pad: string; inhoud: string }[]): string =>
  plan.find(({ pad }) => pad === 'README.md')?.inhoud ?? '';
const DUTCH_PLAN = initPlan(fill(APP_INIT.readme, APP_INIT.dutch));

describe('app-init: the README headings in English', () => {
  test.each([
    ['English', APP_INIT.english],
    ['a Dutch paragraph and an English section', APP_INIT.mixed[0]],
    ['an English paragraph and a Dutch section', APP_INIT.mixed[1]],
  ])('english-conversion-expand/AC-26: %s README gives the same plan as the Dutch one', (_name, words) => {
    expect(readmeOf(DUTCH_PLAN)).not.toContain(APP_INIT.removedMarker);
    const english = initPlan(fill(APP_INIT.readme, unsafeCast<Record<string, string>>(words, 'a fixture word record')));
    expect(english).toStrictEqual(DUTCH_PLAN);
  });

  test('english-conversion-expand/AC-26: an English section that is the last heading is dropped to the end', () => {
    const dutch = initPlan(fill(APP_INIT.readmeLastSection, APP_INIT.dutch));
    expect(readmeOf(dutch)).not.toContain(APP_INIT.removedMarker);
    expect(initPlan(fill(APP_INIT.readmeLastSection, APP_INIT.english))).toStrictEqual(dutch);
  });

  test.each(APP_INIT.nearMissFoundation)(
    'english-conversion-expand/AC-26: the paragraph word "%s" is refused like a wrong Dutch word',
    (foundation) => {
      expect(() => initPlan(fill(APP_INIT.readme, { ...APP_INIT.dutch, foundation }))).toThrow(AppInitError);
    },
  );

  test.each(APP_INIT.nearMissStart)(
    'english-conversion-expand/AC-26: the heading "%s" is ignored like an unknown Dutch one',
    (start) => {
      const readme = readmeOf(initPlan(fill(APP_INIT.readme, { ...APP_INIT.dutch, start })));
      expect(readme).toContain(start);
      expect(readme).toContain(APP_INIT.removedMarker);
    },
  );

  test('english-conversion-expand/AC-26: the Dutch and the English section both present is an error', () => {
    const readme = fill(APP_INIT.readme, { ...APP_INIT.dutch, start: APP_INIT.bothStarts });
    expect(() => initPlan(readme)).toThrow(AppInitError);
  });

  test.each([
    ['Dutch first', APP_INIT.bothStarts],
    ['English first', APP_INIT.bothStartsEnglishFirst],
  ])('english-conversion-expand/AC-26: both sections present throw the exact D23 message (%s)', (_order, start) => {
    const readme = fill(APP_INIT.readme, { ...APP_INIT.dutch, start });
    expect(() => initPlan(readme)).toThrow(AppInitError);
    // The message is compared as an exact string, not a substring.
    expect(() => initPlan(readme)).toThrow(new RegExp(`^${escapeRegExp(APP_INIT.bothMessage)}$`));
  });
});

// --- Part L (gaps of the phase 2 audit): AC-43 the skill pointer of check-schillen, AC-44 the environment names, AC-45 the
// facts line of leespad-feiten. The test data lives in test/scripts/fixtures/english-conversion/expand/deel-l/.

const FIXTURES_L = path.resolve(import.meta.dirname, 'fixtures/english-conversion/expand/deel-l');
const jsonL = (name: string): unknown => JSON.parse(readFileSync(path.join(FIXTURES_L, name), 'utf8'));

// --- AC-43: the pointer of the new-screen skill (shellHeading) -------------------------------------------------------------

interface PointerFixture {
  skills: { dutch: string; english: string; both: string };
  neither: string[];
  withoutPath: string;
  sectionMessage: string;
  pathMessage: string;
}
const POINTER = unsafeCast<PointerFixture>(
  jsonL('shell-pointer.json'),
  'fixture shell-pointer.json has the shape of PointerFixture',
);

/** The recipe errors for a root whose gouden-pad heading is `heading` and whose skill reads `skill`. */
function pointerErrors(heading: string, skill: string): string[] {
  const root = shellRoot({ heading });
  writeFileSync(path.join(root, '.claude/skills/new-screen/SKILL.md'), skill);
  return receptFouten(root);
}

describe.each([
  ['Dutch', DUTCH_SHELL],
  ['English', ENGLISH_SHELL],
])('check-schillen: the skill pointer under the %s gouden-pad heading', (_language, heading) => {
  test.each(Object.entries(POINTER.skills))(
    'english-conversion-expand/AC-43: a skill that names the "%s" form passes',
    (_form, skill) => {
      expect(pointerErrors(heading, skill)).toStrictEqual([]);
    },
  );

  test.each(POINTER.neither.map((skill, index) => [index + 1, skill] as const))(
    'english-conversion-expand/AC-43: a skill that names neither form is red with the message of the Dutch form (case %i)',
    (_case, skill) => {
      expect(pointerErrors(heading, skill)).toStrictEqual([POINTER.sectionMessage]);
    },
  );

  test('english-conversion-expand/AC-43: a skill that names the English section but not the file is red on the file only', () => {
    expect(pointerErrors(heading, POINTER.withoutPath)).toStrictEqual([POINTER.pathMessage]);
  });
});

// --- AC-44: the environment names a person sets ------------------------------------------------------------------------------

interface EnvNamesFixture {
  pairs: { concept: string; dutch: string; english: string }[];
  bothValues: [string, string][];
  ciRuns: string[];
}
const ENV_NAMES = unsafeCast<EnvNamesFixture>(
  jsonL('env-names.json'),
  'fixture env-names.json has the shape of EnvNamesFixture',
);

function pairOf(dutch: string): { concept: string; dutch: string; english: string } {
  const pair = ENV_NAMES.pairs.find((candidate) => candidate.dutch === dutch);
  if (pair === undefined) throw new Error(`fixture env-names.json holds no pair for ${dutch}`);
  return pair;
}
const bothMessage = (dutch: string): string => {
  const { english } = pairOf(dutch);
  return `environment: "${dutch}" and "${english}" both set`;
};
const exactly = (message: string): RegExp => new RegExp(`^${escapeRegExp(message)}$`);

describe('environment names: the four pairs are in the rename map and the shared table', () => {
  interface MapEntry {
    kind: string;
    old: string;
    new: string;
    state: string;
  }
  const entries = unsafeCast<{ entries: MapEntry[] }>(
    JSON.parse(readFileSync(path.join(ROOT, '.kit/rename-map.json'), 'utf8')),
    '.kit/rename-map.json holds a list of entries',
  ).entries;

  test.each(ENV_NAMES.pairs)(
    'english-conversion-expand/AC-44: $dutch/$english is a config-key entry in state both in .kit/rename-map.json',
    ({ dutch, english }) => {
      expect(entries).toContainEqual({ kind: 'config-key', old: dutch, new: english, state: 'both' });
    },
  );

  test.each(ENV_NAMES.pairs)(
    'english-conversion-expand/AC-44: $dutch/$english is a pair of the concept $concept in the shared table',
    ({ concept, dutch, english }) => {
      const table = conceptOf(concept);
      expect(table.pairs).toContainEqual([dutch, english]);
      expect(table.kind).toBe('config-key');
      expect(envPairs()).toContainEqual([dutch, english]);
    },
  );
});

// scripts/kit/geheugen.mjs: `weinigGeheugen` and `krapEnBelast` read process.env when no override is injected.
const GIB = 1024 ** 3;
const AMPLE = { totaal: 64 * GIB, beschikbaar: 64 * GIB, platform: 'linux', last: 0, cpus: 8 };
const TIGHT = { ...AMPLE, beschikbaar: 1 * GIB };
const TIGHT_BUSY = { ...TIGHT, last: 8 };
const MEMORY = pairOf('GATE_WEINIG_GEHEUGEN');
const MEMORY_NAMES = [MEMORY.dutch, MEMORY.english];

/** Sets exactly these names of the memory pair in process.env (the others are removed); vi.unstubAllEnvs restores them. */
function memoryEnv(values: Record<string, string>): void {
  for (const name of MEMORY_NAMES) vi.stubEnv(name, values[name]);
}

describe('geheugen: GATE_LOW_MEMORY beside GATE_WEINIG_GEHEUGEN', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const readers = [
    ['weinigGeheugen', weinigGeheugen],
    ['krapEnBelast', krapEnBelast],
  ] as const;
  const situations = [
    ['ample memory', AMPLE],
    ['tight memory', TIGHT],
    ['tight memory and high load', TIGHT_BUSY],
  ] as const;

  test('english-conversion-expand/AC-44: GATE_LOW_MEMORY gives the same result as GATE_WEINIG_GEHEUGEN with the same value', () => {
    for (const [name, read] of readers)
      for (const [situation, meting] of situations)
        for (const value of ['1', '0', '', '2']) {
          memoryEnv({ [MEMORY.dutch]: value });
          const dutch = read(meting);
          memoryEnv({ [MEMORY.english]: value });
          expect(read(meting), `${name}, ${situation}, value "${value}"`).toBe(dutch);
        }
  });

  test('english-conversion-expand/AC-44: GATE_LOW_MEMORY=1 and =0 decide for the host, as the Dutch name does', () => {
    memoryEnv({ [MEMORY.english]: '1' });
    expect(weinigGeheugen(AMPLE)).toBe(true);
    memoryEnv({ [MEMORY.english]: '0' });
    expect(weinigGeheugen(TIGHT_BUSY)).toBe(false);
    expect(krapEnBelast(TIGHT_BUSY)).toBe(false);
    memoryEnv({});
    expect(krapEnBelast(TIGHT_BUSY), 'the negative control: with neither name set').toBe(true);
  });

  test('english-conversion-expand/AC-44: an empty name counts as unset, beside the other name and alone', () => {
    memoryEnv({ [MEMORY.dutch]: '1', [MEMORY.english]: '' });
    expect(weinigGeheugen(AMPLE)).toBe(true);
    memoryEnv({ [MEMORY.dutch]: '', [MEMORY.english]: '0' });
    expect(weinigGeheugen(TIGHT)).toBe(false);
    memoryEnv({ [MEMORY.dutch]: '', [MEMORY.english]: '' });
    expect(weinigGeheugen(TIGHT), 'both empty: the measurement decides').toBe(true);
    expect(weinigGeheugen(AMPLE), 'both empty: the measurement decides').toBe(false);
  });

  test.each(ENV_NAMES.bothValues)(
    'english-conversion-expand/AC-44: both names set (%s, %s) throw the exact D23 error in weinigGeheugen and krapEnBelast',
    (dutchValue, englishValue) => {
      memoryEnv({ [MEMORY.dutch]: dutchValue, [MEMORY.english]: englishValue });
      expect(() => weinigGeheugen(AMPLE)).toThrow(exactly(bothMessage(MEMORY.dutch)));
      expect(() => krapEnBelast(TIGHT_BUSY)).toThrow(exactly(bothMessage(MEMORY.dutch)));
    },
  );

  test('english-conversion-expand/AC-44: an injected override is not checked, whatever is in process.env', () => {
    memoryEnv({ [MEMORY.dutch]: '1', [MEMORY.english]: '0' });
    expect(weinigGeheugen({ ...AMPLE, override: '1' })).toBe(true);
    expect(weinigGeheugen({ ...TIGHT, override: '0' })).toBe(false);
    expect(krapEnBelast({ ...TIGHT_BUSY, override: '0' })).toBe(false);
    expect(krapEnBelast({ ...TIGHT_BUSY, override: '1' })).toBe(true);
  });
});

describe('geheugen: the configs stop on both names set', () => {
  const run = (config: string, env: Record<string, string>) => {
    const script = `import config from './${config}'; console.log(JSON.stringify(Object.keys(config)));`;
    const base = envWithout(process.env, MEMORY.dutch);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...base, ...env },
    });
    return { status: result.status, stderr: result.stderr };
  };

  test.each(['vitest.config.ts', 'playwright.config.ts'])(
    'english-conversion-expand/AC-44: %s stops with the D23 error and a non-zero exit',
    (config) => {
      const clash = run(config, { [MEMORY.dutch]: '1', [MEMORY.english]: '1' });
      expect(clash.stderr).toContain(bothMessage(MEMORY.dutch));
      expect(clash.status).not.toBe(0);
      expect(run(config, { [MEMORY.english]: '1' }).status, 'the English name alone loads the config').toBe(0);
    },
  );
});

// rails/hooks/lib/meting.mjs: `opslagmap`.
describe('opslagmap: METRICS_DIR beside METING_DIR', () => {
  const dutch = pairOf('METING_DIR').dutch;
  const english = pairOf('METING_DIR').english;
  const fallback = opslagmap(ROOT, {});

  test('english-conversion-expand/AC-44: METRICS_DIR gives the same folder as METING_DIR with the same value', () => {
    expect(opslagmap(ROOT, { [dutch]: '/some/store' })).toBe('/some/store');
    expect(opslagmap(ROOT, { [english]: '/some/store' })).toBe('/some/store');
  });

  test('english-conversion-expand/AC-44: an empty name counts as unset: the other name decides, and both empty fall back to the repo', () => {
    expect(opslagmap(ROOT, { [dutch]: '', [english]: '/e' })).toBe('/e');
    expect(opslagmap(ROOT, { [dutch]: '/d', [english]: '' })).toBe('/d');
    expect(fallback).toMatch(/agent-meting$/);
    expect(opslagmap(ROOT, { [dutch]: '', [english]: '' })).toBe(fallback);
  });

  test.each([
    ['equal values', '/same', '/same'],
    ['different values', '/a', '/b'],
  ])(
    'english-conversion-expand/AC-44: both names set with %s give null, so the meethook writes nothing',
    (_name, d, e) => {
      expect(opslagmap(ROOT, { [dutch]: d, [english]: e })).toBeNull();
    },
  );
});

// scripts/kit/bewaking.mjs: `bewakingMeldingIn`.
describe('bewakingMeldingIn: the clash of METING_DIR and METRICS_DIR', () => {
  const dutch = pairOf('METING_DIR').dutch;
  const english = pairOf('METING_DIR').english;
  const WARNING = 'project hooks from .claude/settings.json do not run';
  const session = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'expand-kit-l' };
  const emptyStore = (): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'expand-kit-store-'));
    dirs.push(dir);
    return dir;
  };

  test.each([
    ['equal values', 'same'],
    ['different values', 'other'],
  ])(
    'english-conversion-expand/AC-44: both names set with %s show the clash message instead of the missing-storage warning',
    (_name, second) => {
      const store = emptyStore();
      const message =
        bewakingMeldingIn(
          ROOT,
          { ...session, [dutch]: store, [english]: second === 'same' ? store : emptyStore() },
          Date.now(),
        ) ?? '';
      expect(message).toContain(bothMessage(dutch));
      expect(message).not.toContain(WARNING);
    },
  );

  test('english-conversion-expand/AC-44: METRICS_DIR alone gives the same message as METING_DIR with the same folder', () => {
    const store = emptyStore();
    const viaDutch = bewakingMeldingIn(ROOT, { ...session, [dutch]: store }, Date.now());
    const viaEnglish = bewakingMeldingIn(ROOT, { ...session, [english]: store }, Date.now());
    expect(viaDutch).toContain(WARNING);
    expect(viaDutch).toContain(store);
    expect(viaEnglish).toBe(viaDutch);
  });
});

// scripts/kit/meting.mjs as a child process, with a store of two pushes and a stub gh that returns three runs.
describe('meting.mjs: METRICS_DIR, METRICS_GH and METRICS_GH_TIMEOUT_MS beside the Dutch names', () => {
  const DIR = pairOf('METING_DIR');
  const GH = pairOf('METING_GH');
  const TIMEOUT = pairOf('METING_GH_TIMEOUT_MS');
  const NAMES = [DIR, GH, TIMEOUT].flatMap((pair) => [pair.dutch, pair.english]);

  function store(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'expand-kit-metrics-'));
    dirs.push(dir);
    const record = { t: '2026-10-15T10:00:00.000Z', a: 'hoofdsessie', e: 'PostToolUse', s: 'a', k: 'git push' };
    const lines = [
      { ...record, b: 'x', id: 'p1' },
      { ...record, b: 'y', id: 'p2' },
    ];
    writeFileSync(path.join(dir, 'a.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    return dir;
  }

  /** A stub gh (a node script) that waits `delayMs` and prints the three runs of the fixture. */
  function stubGh(delayMs: number): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'expand-kit-gh-'));
    dirs.push(dir);
    const file = path.join(dir, 'gh');
    const runs = ENV_NAMES.ciRuns.map((createdAt, databaseId) => ({ databaseId, createdAt }));
    // CHANGED (english-conversion-expand/AC-44): CodeQL js/bad-code-sanitization, no data inside generated code
    writeFileSync(path.join(dir, 'runs.json'), JSON.stringify(runs));
    const body = `const fs = require('node:fs'), p = require('node:path'); setTimeout(() => process.stdout.write(fs.readFileSync(p.join(p.dirname(process.argv[1]), 'runs.json'), 'utf8')), ${String(delayMs)});`;
    writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  }

  function run(env: Record<string, string>, ...args: string[]) {
    const base = envWithout(process.env, ...NAMES);
    const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/meting.mjs'), ...args], {
      cwd: mkdtempSync(path.join(tmpdir(), 'expand-kit-cwd-')),
      encoding: 'utf8',
      env: { ...base, ...env },
      timeout: 30_000,
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  const sessionA = (out: string): unknown =>
    unsafeCast<{ sessies: Record<string, unknown> }>(JSON.parse(out), 'meting --json has a sessies map').sessies['a'];

  test('english-conversion-expand/AC-44: METRICS_DIR and METRICS_GH give the same overview as METING_DIR and METING_GH', () => {
    const dir = store();
    const gh = stubGh(0);
    const dutch = run({ [DIR.dutch]: dir, [GH.dutch]: gh }, '--json');
    const english = run({ [DIR.english]: dir, [GH.english]: gh }, '--json');

    expect(dutch.status, dutch.stderr).toBe(0);
    expect(sessionA(dutch.stdout)).toMatchObject({ pushes: 2, ciRondes: 6 });
    expect(english.status, english.stderr).toBe(0);
    expect(english.stdout).toBe(dutch.stdout);
  });

  test('english-conversion-expand/AC-44: METRICS_GH_TIMEOUT_MS gives the same timeout as METING_GH_TIMEOUT_MS', () => {
    const dir = store();
    const gh = stubGh(1500);
    const dutch = run({ [DIR.dutch]: dir, [GH.dutch]: gh, [TIMEOUT.dutch]: '300' }, '--json');
    const english = run({ [DIR.dutch]: dir, [GH.dutch]: gh, [TIMEOUT.english]: '300' }, '--json');

    expect(sessionA(dutch.stdout)).toMatchObject({ pushes: 2, ciRondes: 'onbekend' });
    expect(english.stdout).toBe(dutch.stdout);
  });

  test('english-conversion-expand/AC-44: an empty name counts as unset, beside the other name', () => {
    const dir = store();
    const gh = stubGh(0);
    const expected = run({ [DIR.dutch]: dir, [GH.dutch]: gh }, '--json');
    const emptyEnglish = run({ [DIR.dutch]: dir, [DIR.english]: '', [GH.dutch]: gh, [GH.english]: '' }, '--json');
    const emptyDutch = run({ [DIR.dutch]: '', [DIR.english]: dir, [GH.dutch]: '', [GH.english]: gh }, '--json');

    expect(emptyEnglish.status, emptyEnglish.stderr).toBe(0);
    expect(emptyEnglish.stdout).toBe(expected.stdout);
    expect(emptyDutch.status, emptyDutch.stderr).toBe(0);
    expect(emptyDutch.stdout).toBe(expected.stdout);
  });

  test.each(ENV_NAMES.pairs.filter(({ concept }) => concept === 'metricsEnv'))(
    'english-conversion-expand/AC-44: $dutch and $english both set (equal or different) stop with the D23 error on stderr and exit code 1',
    ({ dutch, english }) => {
      const dir = store();
      for (const [dutchValue, englishValue] of [
        [dir, dir],
        [dir, `${dir}-other`],
      ] as const) {
        const result = run({ [DIR.dutch]: dir, [dutch]: dutchValue, [english]: englishValue }, '--json');
        expect(result.stderr, `${dutch}=${dutchValue} ${english}=${englishValue}`).toContain(bothMessage(dutch));
        expect(result.status).toBe(1);
        expect(result.stdout, 'nothing is read').toBe('');
      }
    },
  );
});

// --- AC-45: the facts line (factsStart) ---------------------------------------------------------------------------------------

interface FactsFixture {
  numbered: { dutch: string; english: string };
  bullet: { dutch: string; english: string };
  withoutCall: { numbered: { dutch: string; english: string }; bullet: { dutch: string; english: string } };
  neither: string[];
  concept: string;
}
const FACTS = unsafeCast<FactsFixture>(
  jsonL('facts-lines.json'),
  'fixture facts-lines.json has the shape of FactsFixture',
);

describe('leespad-feiten: the facts line in English', () => {
  const heading = '# Agent\n\n';

  test('english-conversion-expand/AC-45: the concept factsStart exists with form field and pairs both facts lines', () => {
    const concept = conceptOf(FACTS.concept);
    expect(concept.form).toBe('field');
    expect(concept.pairs).toStrictEqual([
      ['Begin met de feiten', 'Start with the facts'],
      ['Begin met taakrelevante feiten', 'Start with task-relevant facts'],
    ]);
  });

  test.each(['numbered', 'bullet'] as const)(
    'english-conversion-expand/AC-45: the %s English facts line counts its call like the Dutch line',
    (kind) => {
      const dutch = feitenAanroepen(`${heading}${FACTS[kind].dutch}\n`);
      expect(dutch.aanroepen.length, 'the Dutch line is a facts line').toBeGreaterThan(0);
      expect(dutch.zonder).toStrictEqual([]);
      expect(feitenAanroepen(`${heading}${FACTS[kind].english}\n`)).toStrictEqual(dutch);
    },
  );

  test('english-conversion-expand/AC-45: both English lines of one text count, in order, with --alle and the other calls', () => {
    const text = [FACTS.numbered.english, FACTS.bullet.english].join('\n');
    expect(feitenAanroepen(text)).toStrictEqual({
      aanroepen: [
        { secties: ['routes', 'permissies'], alle: false },
        { secties: ['gates', 'specs', 'fase'], alle: false },
      ],
      zonder: [],
    });
  });

  test.each(['numbered', 'bullet'] as const)(
    'english-conversion-expand/AC-45: an English %s facts line without a call between backticks is reported in zonder, like the Dutch line',
    (kind) => {
      const dutch = feitenAanroepen(`${heading}${FACTS.withoutCall[kind].dutch}\n`);
      expect(dutch).toStrictEqual({ aanroepen: [], zonder: [3] });
      expect(feitenAanroepen(`${heading}${FACTS.withoutCall[kind].english}\n`)).toStrictEqual(dutch);
    },
  );

  test.each(FACTS.neither.map((line, index) => [index + 1, line] as const))(
    'english-conversion-expand/AC-45: a line in neither form is no facts line, so it is neither a call nor a missing call (case %i)',
    (_case, line) => {
      expect(feitenAanroepen(`${heading}${line}\n`)).toStrictEqual({ aanroepen: [], zonder: [] });
    },
  );
});
