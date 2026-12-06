import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsKrimp } from '../../scripts/kit/check-docs.mjs';
import { bucketCompare, structureCompare } from '../../scripts/kit/invariance-checks.mjs';
import { markdownUnits } from '../../scripts/kit/markdown-units.mjs';
import { isDutch, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';

// Leerpunt #837: een PR voegde een regel toe aan een al uitgebrachte sectie `## [x.y.z]` in docs/template-changelog.md in
// plaats van een fragment in docs/template-changelog.d/; `template:release` neemt alleen fragmenten mee, dus de wijziging
// kwam in geen enkele release. Een uitgebrachte sectie moet tegenover de merge-base met origin/main ongewijzigd blijven.
const BESTAND = 'docs/template-changelog.md';
const UITWEG = 'docs/template-changelog.d/';
const SLEUTEL = 'docs:changelog-behoud:';

const INLEIDING = '# Changelog\n\nAlle wijzigingen van de template.\n\n';
const UNRELEASED = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n\n';
const S010 = '## [0.1.0] - 2026-11-15\n\n### Toegevoegd\n\n- eerste feature\n\n';
const S001 = '## [0.0.1] - 2026-11-01\n\n### Toegevoegd\n\n- allereerste\n';
const changelog = (...delen: string[]) => delen.join('');
const BASIS = changelog(INLEIDING, UNRELEASED, S010, S001);

const mappen: string[] = [];
afterEach(() => {
  for (const map of mappen.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const uit = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
  });
  expect(uit.status, uit.stderr.toString()).toBe(0);
}

function schrijf(root: string, naam: string, inhoud: string): void {
  mkdirSync(path.dirname(path.join(root, naam)), { recursive: true });
  writeFileSync(path.join(root, naam), inhoud);
}

/** Fixture-repo met een basis-commit die origin/main is; daarna kan de test wijzigen. */
function repo(bestanden: Record<string, string>, metOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'changelog-behoud-'));
  mappen.push(root);
  git(root, 'init', '-q');
  for (const [naam, inhoud] of Object.entries(bestanden)) schrijf(root, naam, inhoud);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'basis');
  if (metOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'wijziging');
}

async function behoud(root: string) {
  const alle = await docsKrimp(root);
  return alle.filter(({ key }) => key.startsWith(SLEUTEL));
}

const sleutels = async (root: string) => (await behoud(root)).map(({ key }) => key);

describe('docs:changelog-behoud: een gewijzigde uitgebrachte sectie is een violation', () => {
  test('gecommitte wijziging in een regel van sectie 0.1.0: key met versie', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, BASIS.replace('- eerste feature', '- eerste feature, aangevuld'));
    commit(root);

    expect(await sleutels(root)).toStrictEqual([`${SLEUTEL}0.1.0`]);
  });

  test('ongecommitte wijziging in de werkmap telt ook', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, BASIS.replace('- eerste feature', '- eerste feature, aangevuld'));

    expect(await sleutels(root)).toStrictEqual([`${SLEUTEL}0.1.0`]);
  });

  test('een gewijzigde datum in de kopregel telt', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, BASIS.replace('## [0.1.0] - 2026-11-15', '## [0.1.0] - 2026-11-16'));

    expect(await sleutels(root)).toStrictEqual([`${SLEUTEL}0.1.0`]);
  });

  test('een verdwenen sectie telt', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, changelog(INLEIDING, UNRELEASED, S001));

    expect(await sleutels(root)).toStrictEqual([`${SLEUTEL}0.1.0`]);
  });

  test('twee gewijzigde secties geven elk een eigen key', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(
      root,
      BESTAND,
      BASIS.replace('- eerste feature', '- aangepast').replace('- allereerste', '- ook aangepast'),
    );

    expect((await sleutels(root)).sort()).toStrictEqual([`${SLEUTEL}0.0.1`, `${SLEUTEL}0.1.0`]);
  });

  test('een verwijderde changelog in de werkmap: elke uitgebrachte sectie van de basis is verdwenen', async () => {
    const root = repo({ [BESTAND]: BASIS });
    rmSync(path.join(root, BESTAND));

    expect((await sleutels(root)).sort()).toStrictEqual([`${SLEUTEL}0.0.1`, `${SLEUTEL}0.1.0`]);
  });

  test('de message noemt het pad, de versie en de uitweg: een fragment in docs/template-changelog.d/', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, BASIS.replace('- eerste feature', '- aangepast'));
    const melding = (await behoud(root)).map(({ message }) => message).join('\n');

    expect(melding).toContain(BESTAND);
    expect(melding).toContain('0.1.0');
    expect(melding).toContain(UITWEG);
  });
});

describe('docs:changelog-behoud: geen violation', () => {
  test('een nieuwe sectie [0.2.0] erboven ingevoegd, 0.1.0 byte-gelijk (wat template:release doet)', async () => {
    const root = repo({ [BESTAND]: BASIS });
    const nieuw = '## [0.2.0] - 2026-11-20\n\n### Toegevoegd\n\n- tweede feature\n\n';
    schrijf(root, BESTAND, changelog(INLEIDING, UNRELEASED, nieuw, S010, S001));
    commit(root);

    expect(await sleutels(root)).toStrictEqual([]);
  });

  test('een wijziging alleen in de inleiding en onder [Unreleased]', async () => {
    const root = repo({ [BESTAND]: BASIS });
    const inleiding = '# Changelog\n\nAlle wijzigingen van de template, aangevuld.\n\n';
    const unreleased = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n- en nog iets\n\n';
    schrijf(root, BESTAND, changelog(inleiding, unreleased, S010, S001));

    expect(await sleutels(root)).toStrictEqual([]);
  });

  test('extra witregels aan het eind van een sectie tellen niet', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, `${BASIS}\n\n`);

    expect(await sleutels(root)).toStrictEqual([]);
  });

  test('geen merge-base (geen origin/main): niets van deze check', async () => {
    const root = repo({ [BESTAND]: BASIS }, false);
    schrijf(root, BESTAND, BASIS.replace('- eerste feature', '- aangepast'));

    expect(await sleutels(root)).toStrictEqual([]);
  });

  test('het bestand ontbreekt op de basis', async () => {
    const root = repo({ 'docs/ander.md': 'a\n' });
    schrijf(root, BESTAND, BASIS);
    commit(root);

    expect(await sleutels(root)).toStrictEqual([]);
  });
});

// --- Part A of english-conversion-docs (D1): a released section may be translated from Dutch, nothing else. ---------

const ROOT = path.resolve(import.meta.dirname, '../..');
const KEYWORDS = readParserKeywords(ROOT);

const NL_A = 'De gate controleert nu elke wijziging in de map `docs/` sinds versie 2.';
const EN_A = 'The gate now checks every change in the `docs/` folder since version 2.';
const NL_B = 'Het pad scripts/kit/x.mjs is verplaatst naar een andere map.';
const EN_B = 'The path scripts/kit/x.mjs has moved to another folder.';
const NL_ITEMS = [
  'De gate controleert nu elke wijziging in de map.',
  'Een regel voor alle nieuwe bestanden in het project.',
  'Het rapport toont nu de naam van elke regel.',
];
const EN_ITEMS = [
  'The gate now checks every change in the folder.',
  'A rule for all the new files in the project.',
  'The report now shows the name of each rule.',
];
const NL_R = 'Het pad `R-ZAAK-3` is nu bijgewerkt in de map.';
const EN_R = 'The path `R-CASE-3` is now updated in the folder.';

const HEADING_010 = '## [0.1.0] - 2026-11-15';
// The sub-heading stays as it is: a heading unit that changes language is not what these cases test.
const section = (a: string, b: string, items: readonly string[]) =>
  `${HEADING_010}\n\n### Toegevoegd\n\n${a}\n\n${b}\n\n${items.map((item) => `- ${item}`).join('\n')}\n\n`;
const NL_SECTION = section(NL_A, NL_B, NL_ITEMS);
const EN_SECTION = section(EN_A, EN_B, EN_ITEMS);
const file = (released: string) => changelog(INLEIDING, UNRELEASED, released, S001);

const message = (version: string, rest: string) =>
  `${BESTAND}: the released section [${version}] ${rest}; restore it and put the change in a fragment in ${UITWEG}`;
const beyond = (reason: string) => message('0.1.0', `changed beyond a translation (${reason})`);
const notDutch = (unit: string) => beyond(`not a translation from Dutch: "${unit.slice(0, 60)}"`);

/** The messages of the check for a repo whose base holds `before` and whose working tree holds `after`. */
async function melding(before: string, after: string, extra: Record<string, string> = {}): Promise<string[]> {
  const root = repo({ [BESTAND]: before, ...extra });
  schrijf(root, BESTAND, after);
  commit(root);
  return (await behoud(root)).map(({ message: text }) => text);
}

describe('english-conversion-docs/AC-1 and AC-2: fixture samples are judged as the cases assume', () => {
  test('the Dutch samples are Dutch and not English, the English samples are English and not Dutch', () => {
    for (const text of [NL_A, NL_B, NL_ITEMS.map((i) => `- ${i}`).join(' '), NL_R])
      expect(isDutch(text, KEYWORDS)).toBe(true);
    for (const text of [NL_A, NL_B, NL_ITEMS.map((i) => `- ${i}`).join(' '), NL_R])
      expect(isEnglish(text, KEYWORDS)).toBe(false);
    for (const text of [EN_A, EN_B, EN_ITEMS.map((i) => `- ${i}`).join(' '), EN_R])
      expect(isEnglish(text, KEYWORDS)).toBe(true);
    for (const text of [EN_A, EN_B, EN_ITEMS.map((i) => `- ${i}`).join(' '), EN_R])
      expect(isDutch(text, KEYWORDS)).toBe(false);
  });

  test('the reasons the messages quote are what the comparators say', () => {
    const changedCode = section(EN_A.replace('`docs/`', '`lib/`'), EN_B, EN_ITEMS);
    expect(bucketCompare(NL_SECTION, changedCode)[0]).toBe('code spans: -docs/ +lib/');
    const changedNumber = section(EN_A.replace('version 2', 'version 3'), EN_B, EN_ITEMS);
    expect(bucketCompare(NL_SECTION, changedNumber)[0]).toBe('numbers: -2 +3');
    const moreItems = section(EN_A, EN_B, [...EN_ITEMS, 'The log keeps every entry.']);
    expect(bucketCompare(NL_SECTION, moreItems)).toStrictEqual([]);
    expect(structureCompare(NL_SECTION, moreItems)).toStrictEqual(['structure: list items: 0,0,0 -> 0,0,0,0']);
    expect(bucketCompare(NL_SECTION, EN_SECTION)).toStrictEqual([]);
    expect(structureCompare(NL_SECTION, EN_SECTION)).toStrictEqual([]);
  });
});

describe('english-conversion-docs/AC-1: a released section may only be translated', () => {
  // english-conversion-docs/AC-1
  test('prose translated from Dutch, code span, path, number and list structure equal: no violation', async () => {
    expect(await melding(file(NL_SECTION), file(EN_SECTION))).toStrictEqual([]);
  });

  // english-conversion-docs/AC-1
  test('a changed code span is reported with the first bucket difference', async () => {
    const head = file(section(EN_A.replace('`docs/`', '`lib/`'), EN_B, EN_ITEMS));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([beyond('code spans: -docs/ +lib/')]);
  });

  // english-conversion-docs/AC-1
  test('a changed number is reported with the first bucket difference', async () => {
    const head = file(section(EN_A.replace('version 2', 'version 3'), EN_B, EN_ITEMS));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([beyond('numbers: -2 +3')]);
  });

  // english-conversion-docs/AC-1
  test('one list item more is reported with the structure difference', async () => {
    const head = file(section(EN_A, EN_B, [...EN_ITEMS, 'The log keeps every entry.']));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([beyond('structure: list items: 0,0,0 -> 0,0,0,0')]);
  });

  // english-conversion-docs/AC-1
  test('a changed date in the heading gets the heading message, even when the prose is translated', async () => {
    const head = file(section(EN_A, EN_B, EN_ITEMS).replace('2026-11-15', '2026-11-16'));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([
      `${BESTAND}: the heading of the released section [0.1.0] changed; restore it and put the change in a fragment in ${UITWEG}`,
    ]);
  });

  // english-conversion-docs/AC-1
  test('a vanished section gets the "is gone" message', async () => {
    expect(await melding(file(NL_SECTION), changelog(INLEIDING, UNRELEASED, S001))).toStrictEqual([
      message('0.1.0', 'is gone'),
    ]);
  });
});

describe('english-conversion-docs/AC-2: only a Dutch unit may become a non-Dutch unit', () => {
  // english-conversion-docs/AC-2
  test('a Dutch unit rewritten into another Dutch unit is reported with the offending unit', async () => {
    const rewritten = NL_A.replace('in de map', 'in de hele map');
    const head = file(section(rewritten, NL_B, NL_ITEMS));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([notDutch(rewritten)]);
  });

  // english-conversion-docs/AC-2
  test('a sentence added to an already English unit is reported', async () => {
    const head = file(section(`${EN_A} It also logs every change.`, EN_B, EN_ITEMS));

    expect(await melding(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_A)]);
  });

  // english-conversion-docs/AC-2
  test('an English unit rewritten into another English unit is reported', async () => {
    const head = file(section(EN_A, 'The path scripts/kit/x.mjs moved to another folder.', EN_ITEMS));

    expect(await melding(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_B)]);
  });

  // english-conversion-docs/AC-2
  test('an English unit translated back into Dutch is reported', async () => {
    const head = file(section(EN_A, NL_B, EN_ITEMS));

    expect(await melding(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_B)]);
  });

  const renameMap = (state: string) =>
    `${JSON.stringify({ version: 1, entries: [{ kind: 'rid-prefix', old: 'ZAAK', new: 'CASE', state }] })}\n`;

  // english-conversion-docs/AC-2
  test('an R-id renamed by a rename-map prefix in state both counts as unchanged', async () => {
    const before = file(section(NL_R, NL_B, NL_ITEMS));
    const after = file(section(EN_R, EN_B, EN_ITEMS));

    expect(await melding(before, after, { '.kit/rename-map.json': renameMap('both') })).toStrictEqual([]);
  });

  // english-conversion-docs/AC-2
  test('the same rename in state planned is a changed code span', async () => {
    const before = file(section(NL_R, NL_B, NL_ITEMS));
    const after = file(section(EN_R, EN_B, EN_ITEMS));

    expect(await melding(before, after, { '.kit/rename-map.json': renameMap('planned') })).toStrictEqual([
      beyond('code spans: -R-ZAAK-3 +R-CASE-3'),
    ]);
  });
});

describe('english-conversion-docs/AC-1 and AC-2: units that came must be English; heading words are canonical', () => {
  const withHeadings = (added: string, update: string, prose: readonly [string, string]) =>
    `${HEADING_010}\n\n### ${added}\n\n${prose[0]}\n\n### ${update}\n\n${prose[1]}\n\n`;

  // english-conversion-docs/AC-2
  test('a Dutch unit replaced by a unit that is neither Dutch nor English is reported', async () => {
    const root = repo({ [BESTAND]: BASIS });
    schrijf(root, BESTAND, BASIS.replace('- eerste feature', '- aangepast'));
    commit(root);
    const texts = (await behoud(root)).map(({ message: text }) => text);

    expect(texts).toStrictEqual([notDutch('- aangepast')]);
  });

  // english-conversion-docs/AC-1 (the heading words deel T needs for its update headings)
  test('translated sub-headings (Added, When updating) with translated prose: no violation', async () => {
    const before = file(withHeadings('Toegevoegd', 'Bij een update', [NL_A, NL_B]));
    const after = file(withHeadings('Added', 'When updating', [EN_A, EN_B]));

    expect(await melding(before, after)).toStrictEqual([]);
  });

  // english-conversion-docs/AC-1 (the heading words deel T needs for its update headings)
  test('a sub-heading changed to another concept word is reported', async () => {
    const before = file(withHeadings('Toegevoegd', 'Bij een update', [NL_A, NL_B]));
    const after = file(withHeadings('Removed', 'When updating', [EN_A, EN_B]));

    expect(await melding(before, after)).toStrictEqual([notDutch('### Toegevoegd')]);
  });
});

describe('english-conversion-docs/AC-2: text units are paired by position', () => {
  const NL_C = 'De regel geldt voor alle nieuwe bestanden in het project.';
  const list = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n');
  const three = (paragraphs: readonly string[], items: readonly string[]) =>
    `${HEADING_010}\n\n### Toegevoegd\n\n${paragraphs.join('\n\n')}\n\n${list(items)}\n\n`;
  const count = (text: string) => markdownUnits(text).length;

  // english-conversion-docs/AC-2
  test('a purely added English paragraph is reported with the unit counts', async () => {
    const head = `${EN_SECTION}The gate now checks every change in the folder.\n\n`;
    const n = count(NL_SECTION);

    expect(count(head)).toBe(n + 1);
    expect(await melding(file(NL_SECTION), file(head))).toStrictEqual([
      beyond(`structure: text units: ${String(n)} -> ${String(n + 1)}`),
    ]);
  });

  // english-conversion-docs/AC-2
  test('a whole Dutch paragraph that vanishes is reported with the unit counts', async () => {
    const before = three([NL_A, NL_B, NL_C], NL_ITEMS);
    const head = section(EN_A, EN_B, EN_ITEMS);
    const n = count(before);

    expect(await melding(file(before), file(head))).toStrictEqual([
      beyond(`structure: text units: ${String(n)} -> ${String(n - 1)}`),
    ]);
  });

  // english-conversion-docs/AC-2
  test('two Dutch paragraphs swapped: the head unit of the first unequal pair is the offender', async () => {
    const head = file(section(NL_B, NL_A, NL_ITEMS));

    expect(await melding(file(NL_SECTION), head)).toStrictEqual([notDutch(NL_B)]);
  });

  // english-conversion-docs/AC-2
  test('two English paragraphs swapped: the base unit of the first unequal pair is the offender', async () => {
    const head = file(section(EN_B, EN_A, EN_ITEMS));

    expect(await melding(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_A)]);
  });
});
