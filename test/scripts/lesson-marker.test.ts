// Spec kit-lesson-marker: the reader `markersIn()`. The texts are typed from the tables of "The form".
import { describe, expect, test } from 'vitest';
import { markersIn } from '../../scripts/kit/lesson-marker.mjs';

const right = (lesson: number | 'to-file', line = 1) => ({ line, lesson, problem: null });
const second = (lesson: number | 'to-file') => ({ line: 1, lesson, problem: 'second' });
const WRONG = { line: 1, lesson: null, problem: 'form' };

const FORMS: ReadonlyArray<readonly [string, number | 'to-file']> = [
  ['kit-lesson: #12', 12],
  ['kit-lesson: #1', 1],
  ['kit-lesson: #1234567890', 1234567890],
  ['kit-lesson: to-file', 'to-file'],
];
const OPENERS = ['//', '/*', '#', '--', '<!--', '{/*', '('];
const BEHIND = ['', ' the reason follows', '\tthe reason', '*/', ' */}', '-->', '"', "'", '`', ')'];

describe('the right forms', () => {
  test.each(OPENERS)(
    'kit-lesson-marker/AC-1: behind %s, with and without a space, with each text behind it',
    (opener) => {
      for (const [form, lesson] of FORMS) {
        for (const text of BEHIND.flatMap((behind) => [`${opener}${form}${behind}`, `${opener} ${form}${behind}`])) {
          expect(markersIn(text), text).toStrictEqual([right(lesson)]);
        }
      }
    },
  );

  test.each([
    ['{ "keywords": ["kit-lesson: #12"] }', 12],
    ['{ "keywords": [" kit-lesson: #12", "agenda"] }', 12],
    ['{ "keywords": ["kit-lesson: to-file a reason"] }', 'to-file'],
  ] as const)('kit-lesson-marker/AC-1: in a JSON text: %s', (text, lesson) => {
    expect(markersIn(text)).toStrictEqual([right(lesson)]);
  });

  test('kit-lesson-marker/AC-1: each marker has the number of its own line', () => {
    const text = 'const a = 1;\n\n// kit-lesson: #12\nconst b = 2;\n// kit-lesson: to-file\n';

    expect(markersIn(text)).toStrictEqual([right(12, 3), right('to-file', 5)]);
  });
});

/** The column "Refused", row by row. */
const REFUSED = [
  ['Kit-Lesson: #12', 'kit-lesson: TO-FILE'],
  ['kit-lesson:#12', 'kit-lesson:  #12', 'kit-lesson : #12', 'kit-lesson:'],
  ['kit-lesson #12', 'kit-lesson#12', 'kit-lesson=#12', 'kit-lesson = #12', 'kit-lesson 12', 'kit-lesson=12'],
  ['kit-lesson to-file', 'kit-lesson to file', 'kit-lesson: to file', 'kit-lesson: to-files'],
  ['kit-lesson: 12', 'kit-lesson: #0', 'kit-lesson: #012', 'kit-lesson: #12345678901'],
  ['kit-lesson: https://github.com/o/r/issues/12', 'kit-lesson https://github.com/o/r/issues/12'],
  ['kit-lesson: o/r#12', 'kit-lesson o/r#12'],
  ['kit-lesson: #12a', 'kit-lesson: #12,'],
  ['kit lesson: #12', 'kit lesson = #12', 'kit_lesson: to-file', 'kit lesson: to_file', 'kitlesson:#3'],
  ['kit-lessons: #3', 'kit lesson: https://github.com/o/r/issues/12', 'kit lesson: o/r#12'],
  ['--kit-lesson: 12px', '#kit-lesson:hover {'],
].flat();

/** The other words and values of the table of the attempt. */
const REFUSED_BY_TABLE = [
  ...['kit lessons: #3', 'kit_lessons: #3', 'kitlessons: #3', 'kit_lesson=#3', 'kitlesson = tofile'],
  ...['kit lesson: tofile', 'kit lesson: to-file', 'kit lesson: http://example.test/12', 'KIT LESSON: #12'],
  ...['kit-lesson to_file', 'kit-lesson tofile', 'kit-lesson http://example.test/12', 'kit-lesson  =  to-file'],
  ...['// kit-lesson:#12', '#kit-lesson:#12', '/*kit-lesson:#12*/', '--kit-lesson:#12'],
];

describe('the wrong forms', () => {
  test.each(REFUSED)('kit-lesson-marker/AC-2: refused: %s', (text) => {
    expect(markersIn(text)).toStrictEqual([WRONG]);
  });

  test.each(REFUSED_BY_TABLE)('kit-lesson-marker/AC-2: refused by the table of the attempt: %s', (text) => {
    expect(markersIn(text)).toStrictEqual([WRONG]);
  });

  test.each(['\n', '\r\n'])('kit-lesson-marker/AC-2: a line end (%j) between the colon and the number', (end) => {
    expect(markersIn(`// kit-lesson:${end}#12`)).toStrictEqual([WRONG]);
  });
});

/** The column "Passes as ordinary text", row by row. */
const ORDINARY = [
  ['report it as a kit lesson.', 'see kit lesson #12'],
  ['the kit-lesson marker'],
  ['scripts/kit/kit-lesson.mjs', '/kit-lesson/12', 'kit-lesson-12', 'kit-lesson2.png'],
  ['a kit lesson: to file it, run'],
  ['const kitLesson: string', 'kitLesson: 5', 'a kit lesson: 3 parts'],
  ['.kit-lesson:hover {', '<div class="kit-lesson">'],
  ['my-kit-lesson: #12', 'toolkit lesson: #12'],
  ['"kit-lesson": "#12"'],
].flat();

/** What the prose of "The form" leaves as ordinary text. */
const ORDINARY_BY_PROSE = [
  ...['_kit-lesson: #12', 'xkit-lesson: #12', '1kit-lesson: #12', '.kit-lesson: #12', 'my--kit-lesson: #12'],
  ...['kit-lesson to-filed', 'kit-lesson to-file-list', 'kit-lesson to-file_2'],
  ...['kit lesson to-file', 'kit lesson: 12', 'kit lesson: "#12"', 'kit lesson: to file'],
  ...['kit-lesson\t#12', 'kit-lesson\t: #12'],
];

describe('ordinary text', () => {
  test.each(ORDINARY)('kit-lesson-marker/AC-3: ordinary text: %s', (text) => {
    expect(markersIn(text)).toStrictEqual([]);
  });

  test.each(ORDINARY_BY_PROSE)('kit-lesson-marker/AC-3: ordinary text by the rules of the attempt: %j', (text) => {
    expect(markersIn(text)).toStrictEqual([]);
  });
});

describe('more than one attempt on a line', () => {
  test.each([
    ['// kit-lesson: #12 kit-lesson: #13', [right(12), second(13)]],
    ['// kit-lesson: to-file kit-lesson: to-file', [right('to-file'), second('to-file')]],
    ['/* kit-lesson: #12 */ /* kit-lesson: to-file */', [right(12), second('to-file')]],
  ])('kit-lesson-marker/AC-4: the second right marker keeps its lesson: %s', (text, markers) => {
    expect(markersIn(text)).toStrictEqual(markers);
  });

  test.each(['// kit-lesson: #12 kit-lesson:#13', '// kit-lesson: #12 kit lesson: #13'])(
    'kit-lesson-marker/AC-4: a wrong one behind a right one has problem form: %s',
    (text) => {
      expect(markersIn(text)).toStrictEqual([right(12), WRONG]);
    },
  );

  test('kit-lesson-marker/AC-4: a right one behind a wrong one is a second one', () => {
    expect(markersIn('// kit-lesson:#12 kit-lesson: #13')).toStrictEqual([WRONG, second(13)]);
  });

  test('kit-lesson-marker/AC-4: two lines take two markers', () => {
    expect(markersIn('// kit-lesson: #12\n// kit-lesson: #13\n')).toStrictEqual([right(12), right(13, 2)]);
  });
});

describe('line numbers', () => {
  const LINES = ['const a = 1;', '// kit-lesson: #12', '', '// kit-lesson: to-file'];

  test.each([
    ['LF', `${LINES.join('\n')}\n`],
    ['CRLF', `${LINES.join('\r\n')}\r\n`],
    ['CR', `${LINES.join('\r')}\r`],
    ['a byte order mark', `\ufeff${LINES.join('\n')}\n`],
    ['no line end at the end', LINES.join('\n')],
  ])('kit-lesson-marker/AC-5: those of an editor with %s', (_what, text) => {
    expect(markersIn(text)).toStrictEqual([right(12, 2), right('to-file', 4)]);
  });

  test('kit-lesson-marker/AC-5: a marker on the first line behind a byte order mark', () => {
    expect(markersIn('\ufeffkit-lesson: #12\n')).toStrictEqual([right(12)]);
  });
});

describe('the edges of the attempt', () => {
  test.each(['kit-lesson my-org/kit#12', 'kit-lesson: #12*', 'kit-lesson: to-file*'])(
    'kit-lesson-marker/AC-2: refused: %s',
    (text) => {
      expect(markersIn(text)).toStrictEqual([WRONG]);
    },
  );

  test('kit-lesson-marker/AC-3: ordinary text: kit-lesson to filed', () => {
    expect(markersIn('kit-lesson to filed')).toStrictEqual([]);
  });

  test.each(['\u00e9kit-lesson: #1', '\u00e9-kit-lesson: #1', 'kit-lesson to-file\u00e9'])(
    'kit-lesson-marker/AC-3: ordinary text beside a letter outside ASCII: %s',
    (text) => {
      expect(markersIn(text)).toStrictEqual([]);
    },
  );
});

const MEGABYTE = 1024 * 1024;

/** The text of 1 MB that starts with `start` and goes on with `rest`. */
const filled = (start: string, rest: string): string =>
  start + rest.repeat(Math.ceil((MEGABYTE - start.length) / rest.length));

describe('a long line', () => {
  test.each([
    ['the word and only spaces', filled('kit-lesson', ' ')],
    ['the loose word and only spaces', filled('kit lesson', ' ')],
    ['the word repeated with spaces', filled('', 'kit-lesson ')],
    ['the word repeated without spaces', filled('', 'kit-lesson')],
    ['the loose word repeated', filled('', 'kit lesson ')],
  ])('kit-lesson-marker/AC-6: done within a second: %s', (_what, text) => {
    const start = performance.now();

    const markers = markersIn(text);

    expect(performance.now() - start).toBeLessThan(1000);
    expect(markers).toStrictEqual([]);
  });
});
