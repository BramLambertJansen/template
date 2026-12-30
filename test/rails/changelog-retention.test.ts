import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';
import { bucketCompare, structureCompare } from '../../scripts/kit/invariance-checks.mjs';
import { markdownUnits } from '../../scripts/kit/markdown-units.mjs';
import { isDutch, isEnglish, readParserKeywords } from '../../scripts/kit/language-detector.mjs';

// Lesson #837: a PR added a line to an already released section `## [x.y.z]` in docs/template-changelog.md instead of
// a fragment in docs/template-changelog.d/; `template:release` takes only fragments, so the change reached no release
// at all. A released section must stay unchanged against the merge base with origin/main.
const FILE = 'docs/template-changelog.md';
const WAY_OUT = 'docs/template-changelog.d/';
const KEY = 'docs:changelog-behoud:';

const INTRODUCTION = '# Changelog\n\nAlle wijzigingen van de template.\n\n';
const UNRELEASED = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n\n';
const S010 = '## [0.1.0] - 2026-11-15\n\n### Toegevoegd\n\n- eerste feature\n\n';
const S001 = '## [0.0.1] - 2026-11-01\n\n### Toegevoegd\n\n- allereerste\n';
const changelog = (...parts: string[]) => parts.join('');
const BASE = changelog(INTRODUCTION, UNRELEASED, S010, S001);

const dirs: string[] = [];
afterEach(() => {
  for (const map of dirs.splice(0)) rmSync(map, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const out = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
  });
  expect(out.status, out.stderr.toString()).toBe(0);
}

function write(root: string, name: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), content);
}

/** A fixture repo with a base commit that is origin/main; after that the test can make changes. */
function repo(files: Record<string, string>, withOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'changelog-behoud-'));
  dirs.push(root);
  git(root, 'init', '-q');
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  if (withOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
}

async function preservation(root: string) {
  const all = await docsShrink(root);
  return all.filter(({ key }) => key.startsWith(KEY));
}

const keys = async (root: string) => (await preservation(root)).map(({ key }) => key);

describe('docs:changelog-behoud: a changed released section is a violation', () => {
  test('committed change in a line of section 0.1.0: key with version', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- eerste feature, aangevuld'));
    commit(root);

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('an uncommitted change in the worktree counts too', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- eerste feature, aangevuld'));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('a changed date in the heading line counts', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('## [0.1.0] - 2026-11-15', '## [0.1.0] - 2026-11-16'));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('a vanished section counts', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, changelog(INTRODUCTION, UNRELEASED, S001));

    expect(await keys(root)).toStrictEqual([`${KEY}0.1.0`]);
  });

  test('two changed sections each give their own key', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast').replace('- allereerste', '- ook aangepast'));

    expect((await keys(root)).sort()).toStrictEqual([`${KEY}0.0.1`, `${KEY}0.1.0`]);
  });

  test('a removed changelog in the worktree: every released section of the base is gone', async () => {
    const root = repo({ [FILE]: BASE });
    rmSync(path.join(root, FILE));

    expect((await keys(root)).sort()).toStrictEqual([`${KEY}0.0.1`, `${KEY}0.1.0`]);
  });

  test('the message names the path, the version and the way out: a fragment in docs/template-changelog.d/', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast'));
    const notice = (await preservation(root)).map(({ message }) => message).join('\n');

    expect(notice).toContain(FILE);
    expect(notice).toContain('0.1.0');
    expect(notice).toContain(WAY_OUT);
  });
});

describe('docs:changelog-behoud: no violation', () => {
  test('a new section [0.2.0] inserted above, 0.1.0 byte-equal (what template:release does)', async () => {
    const root = repo({ [FILE]: BASE });
    const fresh = '## [0.2.0] - 2026-11-20\n\n### Toegevoegd\n\n- tweede feature\n\n';
    write(root, FILE, changelog(INTRODUCTION, UNRELEASED, fresh, S010, S001));
    commit(root);

    expect(await keys(root)).toStrictEqual([]);
  });

  test('a change only in the introduction and under [Unreleased]', async () => {
    const root = repo({ [FILE]: BASE });
    const introduction = '# Changelog\n\nAlle wijzigingen van de template, aangevuld.\n\n';
    const unreleased = '## [Unreleased]\n\n### Toegevoegd\n\n- nog niet uitgebracht\n- en nog iets\n\n';
    write(root, FILE, changelog(introduction, unreleased, S010, S001));

    expect(await keys(root)).toStrictEqual([]);
  });

  test('extra blank lines at the end of a section do not count', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, `${BASE}\n\n`);

    expect(await keys(root)).toStrictEqual([]);
  });

  test('no merge-base (no origin/main): nothing from this check', async () => {
    const root = repo({ [FILE]: BASE }, false);
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast'));

    expect(await keys(root)).toStrictEqual([]);
  });

  test('the file is missing on the base', async () => {
    const root = repo({ 'docs/ander.md': 'a\n' });
    write(root, FILE, BASE);
    commit(root);

    expect(await keys(root)).toStrictEqual([]);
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
const file = (released: string) => changelog(INTRODUCTION, UNRELEASED, released, S001);

const message = (version: string, rest: string) =>
  `${FILE}: the released section [${version}] ${rest}; restore it and put the change in a fragment in ${WAY_OUT}`;
const beyond = (reason: string) => message('0.1.0', `changed beyond a translation (${reason})`);
const notDutch = (unit: string) => beyond(`not a translation from Dutch: "${unit.slice(0, 60)}"`);

/** The messages of the check for a repo whose base holds `before` and whose working tree holds `after`. */
async function notice(before: string, after: string, extra: Record<string, string> = {}): Promise<string[]> {
  const root = repo({ [FILE]: before, ...extra });
  write(root, FILE, after);
  commit(root);
  return (await preservation(root)).map(({ message: text }) => text);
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
    expect(await notice(file(NL_SECTION), file(EN_SECTION))).toStrictEqual([]);
  });

  // english-conversion-docs/AC-1
  test('a changed code span is reported with the first bucket difference', async () => {
    const head = file(section(EN_A.replace('`docs/`', '`lib/`'), EN_B, EN_ITEMS));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([beyond('code spans: -docs/ +lib/')]);
  });

  // english-conversion-docs/AC-1
  test('a changed number is reported with the first bucket difference', async () => {
    const head = file(section(EN_A.replace('version 2', 'version 3'), EN_B, EN_ITEMS));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([beyond('numbers: -2 +3')]);
  });

  // english-conversion-docs/AC-1
  test('one list item more is reported with the structure difference', async () => {
    const head = file(section(EN_A, EN_B, [...EN_ITEMS, 'The log keeps every entry.']));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([beyond('structure: list items: 0,0,0 -> 0,0,0,0')]);
  });

  // english-conversion-docs/AC-1
  test('a changed date in the heading gets the heading message, even when the prose is translated', async () => {
    const head = file(section(EN_A, EN_B, EN_ITEMS).replace('2026-11-15', '2026-11-16'));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([
      `${FILE}: the heading of the released section [0.1.0] changed; restore it and put the change in a fragment in ${WAY_OUT}`,
    ]);
  });

  // english-conversion-docs/AC-1
  test('a vanished section gets the "is gone" message', async () => {
    expect(await notice(file(NL_SECTION), changelog(INTRODUCTION, UNRELEASED, S001))).toStrictEqual([
      message('0.1.0', 'is gone'),
    ]);
  });
});

describe('english-conversion-docs/AC-2: only a Dutch unit may become a non-Dutch unit', () => {
  // english-conversion-docs/AC-2
  test('a Dutch unit rewritten into another Dutch unit is reported with the offending unit', async () => {
    const rewritten = NL_A.replace('in de map', 'in de hele map');
    const head = file(section(rewritten, NL_B, NL_ITEMS));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([notDutch(rewritten)]);
  });

  // english-conversion-docs/AC-2
  test('a sentence added to an already English unit is reported', async () => {
    const head = file(section(`${EN_A} It also logs every change.`, EN_B, EN_ITEMS));

    expect(await notice(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_A)]);
  });

  // english-conversion-docs/AC-2
  test('an English unit rewritten into another English unit is reported', async () => {
    const head = file(section(EN_A, 'The path scripts/kit/x.mjs moved to another folder.', EN_ITEMS));

    expect(await notice(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_B)]);
  });

  // english-conversion-docs/AC-2
  test('an English unit translated back into Dutch is reported', async () => {
    const head = file(section(EN_A, NL_B, EN_ITEMS));

    expect(await notice(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_B)]);
  });

  const renameMap = (state: string) =>
    `${JSON.stringify({ version: 1, entries: [{ kind: 'rid-prefix', old: 'ZAAK', new: 'CASE', state }] })}\n`;

  // english-conversion-docs/AC-2
  test('an R-id renamed by a rename-map prefix in state both counts as unchanged', async () => {
    const before = file(section(NL_R, NL_B, NL_ITEMS));
    const after = file(section(EN_R, EN_B, EN_ITEMS));

    expect(await notice(before, after, { '.kit/rename-map.json': renameMap('both') })).toStrictEqual([]);
  });

  // english-conversion-docs/AC-2
  test('the same rename in state planned is a changed code span', async () => {
    const before = file(section(NL_R, NL_B, NL_ITEMS));
    const after = file(section(EN_R, EN_B, EN_ITEMS));

    expect(await notice(before, after, { '.kit/rename-map.json': renameMap('planned') })).toStrictEqual([
      beyond('code spans: -R-ZAAK-3 +R-CASE-3'),
    ]);
  });
});

describe('english-conversion-docs/AC-1 and AC-2: units that came must be English; heading words are canonical', () => {
  const withHeadings = (added: string, update: string, prose: readonly [string, string]) =>
    `${HEADING_010}\n\n### ${added}\n\n${prose[0]}\n\n### ${update}\n\n${prose[1]}\n\n`;

  // english-conversion-docs/AC-2
  test('a Dutch unit replaced by a unit that is neither Dutch nor English is reported', async () => {
    const root = repo({ [FILE]: BASE });
    write(root, FILE, BASE.replace('- eerste feature', '- aangepast'));
    commit(root);
    const texts = (await preservation(root)).map(({ message: text }) => text);

    expect(texts).toStrictEqual([notDutch('- aangepast')]);
  });

  // english-conversion-docs/AC-1 (the heading words deel T needs for its update headings)
  test('translated sub-headings (Added, When updating) with translated prose: no violation', async () => {
    const before = file(withHeadings('Toegevoegd', 'Bij een update', [NL_A, NL_B]));
    const after = file(withHeadings('Added', 'When updating', [EN_A, EN_B]));

    expect(await notice(before, after)).toStrictEqual([]);
  });

  // english-conversion-docs/AC-1 (the heading words deel T needs for its update headings)
  test('a sub-heading changed to another concept word is reported', async () => {
    const before = file(withHeadings('Toegevoegd', 'Bij een update', [NL_A, NL_B]));
    const after = file(withHeadings('Removed', 'When updating', [EN_A, EN_B]));

    expect(await notice(before, after)).toStrictEqual([notDutch('### Toegevoegd')]);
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
    expect(await notice(file(NL_SECTION), file(head))).toStrictEqual([
      beyond(`structure: text units: ${String(n)} -> ${String(n + 1)}`),
    ]);
  });

  // english-conversion-docs/AC-2
  test('a whole Dutch paragraph that vanishes is reported with the unit counts', async () => {
    const before = three([NL_A, NL_B, NL_C], NL_ITEMS);
    const head = section(EN_A, EN_B, EN_ITEMS);
    const n = count(before);

    expect(await notice(file(before), file(head))).toStrictEqual([
      beyond(`structure: text units: ${String(n)} -> ${String(n - 1)}`),
    ]);
  });

  // english-conversion-docs/AC-2
  test('two Dutch paragraphs swapped: the head unit of the first unequal pair is the offender', async () => {
    const head = file(section(NL_B, NL_A, NL_ITEMS));

    expect(await notice(file(NL_SECTION), head)).toStrictEqual([notDutch(NL_B)]);
  });

  // english-conversion-docs/AC-2
  test('two English paragraphs swapped: the base unit of the first unequal pair is the offender', async () => {
    const head = file(section(EN_B, EN_A, EN_ITEMS));

    expect(await notice(file(EN_SECTION), head)).toStrictEqual([notDutch(EN_A)]);
  });
});

// Literals of its own: the translation cases above go with this spec.
const DUTCH_PROSE = 'De gate controleert nu elke wijziging in de map sinds versie 2.';
const DUTCH_ITEM = '- Een regel voor alle nieuwe bestanden in het project.';
const DUTCH_RELEASE = `## [0.1.0] - 2026-11-15\n\n### Toegevoegd\n\n${DUTCH_PROSE}\n\n${DUTCH_ITEM}\n\n`;
const released = (section: string) => changelog(INTRODUCTION, UNRELEASED, section, S001);

describe('english-conversion-contract/AC-14: a released section does not change at all', () => {
  test.each([
    [
      'a faithful translation of the Dutch prose',
      DUTCH_RELEASE.replace(DUTCH_PROSE, 'The gate now checks every change in the folder since version 2.'),
    ],
    ['one translated list item', DUTCH_RELEASE.replace(DUTCH_ITEM, '- A rule for all the new files in the project.')],
    ['a translated sub-heading', DUTCH_RELEASE.replace('### Toegevoegd', '### Added')],
  ])('english-conversion-contract/AC-14: %s in [0.1.0] is red', async (_case, section) => {
    const root = repo({ [FILE]: released(DUTCH_RELEASE) });
    write(root, FILE, released(section));
    commit(root);

    const messages = (await docsShrink(root)).map(({ message: text }) => text);

    expect(
      messages.filter((text) => text.includes('the released section [0.1.0]')),
      'translated released section [0.1.0] passes',
    ).toHaveLength(1);
  });
});
