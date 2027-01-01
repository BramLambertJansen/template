import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseArgs } from '../../scripts/kit/measure-design.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence';
import { flat, read, section } from '../support/build-skill-checks';

// Spec design-directions, AC-1 to AC-17: text checks on the skill `design`, its sheet `direction.md` and the texts
// around it. A missing sheet reads as '', so each test fails on its own assertion.
const ROOT = path.join(import.meta.dirname, '../..');
const SHEET_FILE = '.claude/skills/design/direction.md';
const STYLE_BOOK = 'docs/design/style-book.md';
const RECIPES = 'docs/design/_style-recipes.md';
const GOLDEN_PATHS = ['docs/golden-path.md', 'starter/docs/golden-path.md'];
const MAX_BYTES = 6144;

const skill = read('.claude/skills/design/SKILL.md');
const sheet = read(SHEET_FILE);

const STEPS = [
  '1. Offer it',
  '2. Ask what you do not know',
  '3. Make the sketch page',
  '4. Look before you show',
  '5. Let the owner choose',
  '6. Write it down',
];
const step = (number: number) => section(sheet, STEPS[number - 1] ?? '');
const beforeStep1 = (text: string) => (/^## 1\. /m.test(text) ? (text.split(/^## 1\. /m)[0] ?? '') : '');

/** The sentences that `text` does not hold, whitespace folded. */
const missing = (text: string, sentences: readonly string[]) => sentences.filter((one) => !flat(text).includes(one));

/** The paragraph that begins with `start`; '' when there is none. */
const paragraph = (text: string, start: string) => text.split(/\n\s*\n/).find((one) => one.startsWith(start)) ?? '';

const headings = (text: string) => [...text.matchAll(/^## (.+)$/gm)].map((match) => (match[1] ?? '').trim());

test('design-directions: the check for literal sentences finds a turned around one, also over two lines', () => {
  expect(missing('The base comes\nfirst.', ['The base comes first.'])).toStrictEqual([]);
  expect(missing('The base comes last.', ['The base comes first.'])).toStrictEqual(['The base comes first.']);
  expect(beforeStep1('A\n\n## 1. Offer it\n\nB')).toBe('A\n\n');
  expect(beforeStep1('A without steps')).toBe('');
});

describe('design-directions/AC-1: the line in step 3 of the skill', () => {
  const LINE =
    /^"Character" says "until the owner chooses a direction", or the owner wants another look: first read \[[^\]]+\]\((?:\.\/)?direction\.md\), also unattended\.$/;
  function skillProblems(text: string): string[] {
    const paragraphs = section(text, '3. Look at the app')
      .split(/\n\s*\n/)
      .map((one) => one.trim())
      .filter((one) => one !== '');
    const links = text.match(/\]\((?:\.\/)?direction\.md(?:#[^)]*)?\)/g) ?? [];
    return [
      ...(LINE.test(paragraphs.at(-1) ?? '') ? [] : ['step 3 does not end with the line']),
      ...(links.length === 1 ? [] : [`${String(links.length)} links to the sheet`]),
    ];
  }
  const line =
    '"Character" says "until the owner chooses a direction", or the owner wants another look: first read [it](direction.md), also unattended.';
  const made = (three: string, four: string) => `## 3. Look at the app\n\n${three}\n\n## 4. Give\n\n${four}\n`;

  test('design-directions/AC-1: the check refuses a second link and the line in another step', () => {
    expect(skillProblems(made(`Read.\n\n${line}`, 'x'))).toStrictEqual([]);
    expect(skillProblems(made(`Read.\n\n${line}`, '[again](direction.md)'))).toStrictEqual(['2 links to the sheet']);
    expect(skillProblems(made('Read.', line))).toStrictEqual(['step 3 does not end with the line']);
  });

  test('design-directions/AC-1: the skill meets it', () => {
    expect(skillProblems(skill)).toStrictEqual([]);
  });
});

describe('design-directions/AC-2: the sentence of the style book', () => {
  function sentenceProblems(book: string, sheetText: string, skillText: string): string[] {
    const quoted = /under "Character": "([^"]+)"/.exec(flat(paragraph(sheetText, '**When:**')))?.[1];
    const words = /"Character" says "([^"]+)"/.exec(flat(skillText))?.[1];
    const first = section(book, 'Character')
      .split('\n')
      .find((one) => one.trim() !== '');
    return [
      ...(quoted === undefined ? ['the sheet quotes no sentence'] : []),
      ...(first === quoted ? [] : ['not the first line under "Character"']),
      ...(words !== undefined && quoted?.includes(words) ? [] : ['the sentence does not hold the words of the skill']),
    ];
  }

  test('design-directions/AC-2: the check refuses another first line and other words in the skill', () => {
    const book = '## Character\n\nBase, until chosen.\n';
    const from = '**When:** it says under "Character": "Base, until chosen."';
    const says = '"Character" says "until chosen"';
    expect(sentenceProblems(book, from, says)).toStrictEqual([]);
    expect(sentenceProblems(book.replace('Base', 'Calm'), from, says)).toStrictEqual([
      'not the first line under "Character"',
    ]);
    expect(sentenceProblems(book, from, '"Character" says "until asked"')).toStrictEqual([
      'the sentence does not hold the words of the skill',
    ]);
  });

  test('design-directions/AC-2: style book, sheet and skill agree', () => {
    expect(sentenceProblems(read(STYLE_BOOK), sheet, skill)).toStrictEqual([]);
  });
});

describe('design-directions/AC-3: size and steps of the sheet', () => {
  const shapeProblems = (text: string) => [
    ...(Buffer.byteLength(text) <= MAX_BYTES ? [] : [`more than ${String(MAX_BYTES)} bytes`]),
    ...(JSON.stringify(headings(text)) === JSON.stringify(STEPS) ? [] : ['steps']),
  ];
  const valid = STEPS.map((one) => `## ${one}\n`).join('\n');

  test('design-directions/AC-3: the check refuses one byte more and another order', () => {
    const full = valid + 'x'.repeat(MAX_BYTES - Buffer.byteLength(valid));
    expect(shapeProblems(full)).toStrictEqual([]);
    expect(shapeProblems(`${full}x`)).toStrictEqual(['more than 6144 bytes']);
    expect(shapeProblems(valid.replace('## 1. Offer it\n', '') + '## 1. Offer it\n')).toStrictEqual(['steps']);
  });

  test('design-directions/AC-3: the sheet meets it', () => {
    expect(shapeProblems(sheet)).toStrictEqual([]);
  });
});

test('design-directions/AC-4: the three cases under "Not" and the one thing written before the yes', () => {
  expect(
    missing(beforeStep1(sheet), [
      '**Not:** - In the repository of the template itself; `docs/app.md` says so. - With a real design, house style or theme: that is `adopt.md`. - When nobody can answer: an unattended run, "ask nothing", a subagent. The base holds for now, the sentence stays, and the report says that the choice is open. Before the yes on the plan card you write only the sketch page.',
    ]),
  ).toStrictEqual([]);
});

describe('design-directions/AC-5: the offer, the base and later', () => {
  /** What is wrong with the line that takes the place of the opening sentence. */
  function baseProblems(text: string, words: string): string[] {
    const line = /\*\*The base:\*\*[^`]*`([^`]+)`/.exec(flat(text))?.[1];
    if (line === undefined) return ['no line for the base'];
    return [
      ...(line === 'The owner chose the base of the framework on <date>.' ? [] : ['another line for the base']),
      ...(line.includes(words) ? ['the line brings the offer back'] : []),
    ];
  }
  const WORDS = 'until the owner chooses a direction';

  test('design-directions/AC-5: the check refuses a line that keeps the words of the skill', () => {
    const good = '- **The base:** this line: `The owner chose the base of the framework on <date>.`';
    expect(baseProblems(good, WORDS)).toStrictEqual([]);
    expect(baseProblems(good.replace('on <date>', WORDS), WORDS)).toStrictEqual([
      'another line for the base',
      'the line brings the offer back',
    ]);
    expect(baseProblems('- **The base:** nothing', WORDS)).toStrictEqual(['no line for the base']);
  });

  test('design-directions/AC-5: step 1 names the cost, the base and later', () => {
    expect(
      missing(step(1), [
        'Name the cost: a round of questions, sketches to look at, and a small change to land before the first screen.',
        '- **The base:** the brief of the screen says that this line takes the place of the opening sentence:',
        '- **Later:** the sentence stays, and the next new screen offers it again.',
      ]),
    ).toStrictEqual([]);
    expect(baseProblems(step(1), WORDS)).toStrictEqual([]);
  });
});

test('design-directions/AC-6: step 3 on scripts, fonts and the base as comparison', () => {
  expect(
    missing(step(3), [
      'No script, nothing from outside, invented data.',
      'A font, also that of the app, only as `data:`.',
      'A new one needs a licence and an origin that step 5 of `adopt.md` allows; otherwise the fonts of the system.',
      'The base comes first, to compare; it does not count as a direction.',
    ]),
  ).toStrictEqual([]);
});

test('design-directions/AC-7: what makes a direction, and the look without words, colours and fonts', () => {
  expect(
    missing(step(3), [
      'not only in colour, font or radius',
      'Two that differ only there are one direction.',
      'A picture from that world is decoration, no idea: take it away, and if the base is left, it is no direction.',
      'Cover the name of the app: if it could be any other app, the idea is too weak.',
      'Two strong ones are better than a weak third.',
    ]),
  ).toStrictEqual([]);
  expect(
    missing(step(4), [
      'Without the words, the colours and the fonts: can you still tell them apart, by what comes first and how it is arranged?',
    ]),
  ).toStrictEqual([]);
});

describe('design-directions/AC-8: the five points with each direction', () => {
  const POINTS = [
    'the idea in one sentence',
    'where you see it',
    'what stays quiet',
    'what you give up',
    'what it takes',
  ];
  function pointProblems(text: string): string[] {
    const part = flat(paragraph(text, '**With each**'));
    const at = POINTS.map((point) => part.indexOf(point));
    const absent = POINTS.filter((_, index) => at[index] === -1);
    if (absent.length > 0) return absent.map((point) => `no "${point}"`);
    return at.every((place, index) => index === 0 || place > (at[index - 1] ?? 0)) ? [] : ['order'];
  }
  const made = (points: string[]) => `**With each**, in plain words: ${points.join('; ')}.`;

  test('design-directions/AC-8: the check refuses a missing point and another order', () => {
    expect(pointProblems(made(POINTS))).toStrictEqual([]);
    expect(pointProblems(made(POINTS.slice(0, 4)))).toStrictEqual(['no "what it takes"']);
    expect(pointProblems(made([...POINTS].reverse()))).toStrictEqual(['order']);
  });

  test('design-directions/AC-8: step 3 has them', () => {
    expect(pointProblems(step(3))).toStrictEqual([]);
  });
});

describe('design-directions/AC-9: the floor', () => {
  const FLOOR = [
    '4.5:1',
    '3:1',
    '44 px',
    'focus',
    '200 %',
    'first view of the phone',
    'without an extra tap',
    'at most one heavy element',
  ];
  const floorProblems = (text: string) => missing(paragraph(text, '**The floor**'), FLOOR);

  test('design-directions/AC-9: the check refuses a floor without any one of them', () => {
    expect(floorProblems(`**The floor**: ${FLOOR.join(', ')}.`)).toStrictEqual([]);
    for (const gone of FLOOR) {
      const rest = FLOOR.filter((one) => one !== gone);
      expect(floorProblems(`**The floor**: ${rest.join(', ')}.`)).toStrictEqual([gone]);
    }
  });

  test('design-directions/AC-9: step 3 names all of it', () => {
    expect(floorProblems(step(3))).toStrictEqual([]);
  });
});

test('design-directions/AC-10: the menu stands apart, with the heading of both golden paths, never at the bottom', () => {
  const HEADING = 'The main menu: on top or on the side';
  expect(
    missing(step(3), ['**The menu** stands apart from the direction and is the same in each.', `"${HEADING}"`]),
  ).toStrictEqual([]);
  for (const file of GOLDEN_PATHS) expect(headings(read(file)), file).toContain(HEADING);
  expectAbsent(flat(sheet), /\bbottom\b/i, {
    recognizes: ['a menu at the bottom', 'the bottom menu', 'The menu stands apart. At the bottom on a phone.'],
    allows: ['The main menu: on top or on the side'],
  });
});

describe('design-directions/AC-11: the command of step 4', () => {
  /** What is wrong with the command of step 4 against the folder that step 3 names. */
  function commandProblems(three: string, four: string): string[] {
    const folder = /`(\.runner-output\/[^`]*<name>[^`]*)`/.exec(three)?.[1];
    const command = /`node scripts\/kit\/measure-design\.mjs ([^`]+)`/.exec(four)?.[1];
    if (folder === undefined || command === undefined) return ['no folder or no command'];
    const argv = command.replace('<page.html>', 'page.html').replace('<name>', 'marina').split(' ');
    const parsed = parseArgs(argv);
    if (!parsed.ok) return [`refused: ${parsed.message}`];
    const wanted = path.join(folder.replace('<name>', 'marina'), '.');
    return path.join(parsed.options.out, '.') === wanted ? [] : [`output in ${parsed.options.out}`];
  }

  test('design-directions/AC-11: the check refuses an unknown flag and another folder', () => {
    const three = '`.runner-output/design/<name>/`';
    const run = (rest: string) => `\`node scripts/kit/measure-design.mjs <page.html> --name <name>${rest}\``;
    expect(commandProblems(three, run(''))).toStrictEqual([]);
    expect(commandProblems(three, run(' --wide'))).toStrictEqual(['refused: measure-design.mjs: unknown flag --wide']);
    expect(commandProblems(three, run(' --out elsewhere'))).toStrictEqual(['output in elsewhere']);
  });

  test('design-directions/AC-11: the script accepts it and writes where step 3 says', () => {
    expect(commandProblems(step(3), step(4))).toStrictEqual([]);
  });
});

describe('design-directions/AC-12: step 6 writes the choice down', () => {
  const quoted = (text: string) => [...new Set([...text.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? ''))];
  const unknown = (text: string, known: string[]) => quoted(text).filter((name) => !known.includes(name));

  test('design-directions/AC-12: the check finds a heading that does not exist', () => {
    expect(unknown('"Character" and "Adjust"', ['Character', 'Adjust'])).toStrictEqual([]);
    expect(unknown('"Character" and "Mood"', ['Character'])).toStrictEqual(['Mood']);
  });

  test('design-directions/AC-12: each heading exists, and the two sentences stand', () => {
    const six = step(6);
    expect(quoted(six).sort()).toStrictEqual(['Adjust', 'Character', "Do and don't", 'Other mood', 'Own idea']);
    expect(unknown(six, [...headings(read(STYLE_BOOK)), ...headings(read(RECIPES))])).toStrictEqual([]);
    expect(
      missing(six, [
        'so exact that someone who never saw the sketch can build it.',
        'Your own words, no sentence from an example.',
        '**Not in this change:** the sketch page, and what values cannot do. That becomes a component when a screen needs it, through step 4 of the skill.',
      ]),
    ).toStrictEqual([]);
  });
});

test('design-directions/AC-13: the starter copies the sheet with class kit', () => {
  if (!inTemplate(ROOT)) return;

  const { copy, classes } = plan(ROOT);

  expect(copy).toContain('.claude/skills/design/adopt.md');
  expect(copy).toContain(SHEET_FILE);
  expect(classes.get(SHEET_FILE)).toBe('kit');
});

test('design-directions/AC-14: the recipe "Other mood" and step 6 of adopt.md name the sheet and the sentence', () => {
  expect(section(read(RECIPES), 'Other mood').split('\n')).toContain(
    '1. Skill `design`: with a reference (page, file, image) its sheet `adopt.md`, without one `direction.md`. "Character", "Own idea" and "Do and don\'t" come first.',
  );
  const six = read('.claude/skills/design/adopt.md')
    .split('\n')
    .find((one) => one.startsWith('6. **Mapping document**'));
  expect(six).toContain(
    'Once you write the look of the app under "Character", its opening sentence goes, so that nobody offers a direction after this. In an app, character',
  );
});

test('design-directions/AC-15: a choice already made goes to step 6, and the first piece holds it', () => {
  expect(
    missing(paragraph(sheet, '**When:**'), ['Chosen already, in the piece you build: go to step 6.']),
  ).toStrictEqual([]);
  expect(
    missing(step(6), [
      'The sketch does not stay, so the first piece holds the idea, the menu with its reason and the light values: colours with their contrast, font, radius, space.',
    ]),
  ).toStrictEqual([]);
  expect(
    missing(beforeStep1(sheet), [
      'After the answer, go on with step 3 of the skill; a direction: first the opening paragraph of step 6, whose rest is for whoever builds the look.',
    ]),
  ).toStrictEqual([]);
});

test('design-directions/AC-16: an app that has a direction, and a piece per screen', () => {
  expect(
    missing(beforeStep1(sheet), [
      '**An app that has a direction** and wants another: the look of now takes the place of the base in steps 3 and 5, and "none" changes nothing.',
    ]),
  ).toStrictEqual([]);
  expect(missing(step(6), ['Another look: each screen that has to change is a piece of its own.'])).toStrictEqual([]);
});

test('design-directions/AC-17: no old picture, nothing from outside, nobody has looked, and never a public address', () => {
  expect(
    missing(step(4), [
      'Open `1280.png` only after exit code 0 and with nothing under `blocked` in styles.json: a failed run leaves the old picture.',
      'search the page for outside addresses',
      'say that nobody has looked at it',
    ]),
  ).toStrictEqual([]);
  expect(missing(step(5), ['never at a public address'])).toStrictEqual([]);
});
