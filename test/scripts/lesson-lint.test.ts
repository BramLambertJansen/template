// Spec app-lessons: the pure linter, scripts/kit/lesson-lint.mjs. The kit's paths are those of the real assembly.
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { leesSjabloon, toetsBody } from '../../scripts/kit/leerpunt.mjs';
import { formProblems, LESSON_FORM, leakLine, leaks, signalName } from '../../scripts/kit/lesson-lint.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import {
  bodyOf,
  RATIONALE,
  removal,
  SECTIONS,
  TITLE,
  withValue,
  BODY,
  type Section,
} from '../support/app-lesson-form.ts';
import { LEAKED, SAMPLES } from '../support/app-lesson-samples.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const KIT = 'acme/kit';
const STARTER = 'acme/app-starter';
const COMMIT = 'ab12'.repeat(10);
const NAMES = ['acme-studio', 'dental-planner', 'Dental Planner'];

/** Every file of the assembled app and every folder above one; none in an app, where the tests that need them return at once. */
const kitPaths = new Set(
  [...(inTemplate(ROOT) ? plan(ROOT).classes.keys() : [])].flatMap((file) => {
    const parts = file.split('/');
    return parts.map((_, at) => parts.slice(0, at + 1).join('/'));
  }),
);
const folders = new Set([
  ...[...kitPaths].filter((entry) => entry.includes('/')).map((e) => e.split('/')[0] ?? ''),
  'invoicing',
]);

const facts = (names: readonly string[] = NAMES) => ({
  kit: KIT,
  starter: STARTER,
  commit: COMMIT,
  names,
  kitPaths,
  folders,
});

/** The rules that one body line breaks. */
const rules = (body: string, names?: readonly string[]) => leaks({ body }, facts(names)).map((leak) => leak.rule);

/** Per value the value itself and the rules it breaks, so that a failure names the value. */
const verdicts = (values: readonly string[], names?: readonly string[]) =>
  values.map((value) => [value, rules(`It says ${value} here.`, names)]);
const passing = (values: readonly string[]) => values.map((value) => [value, []]);

function refusedBy(rule: string, values: readonly string[], names?: readonly string[]): void {
  for (const [value, found] of verdicts(values, names)) expect(found, String(value)).toContain(rule);
}

interface Field {
  name: string;
  required: boolean;
  options: string[];
}

/** The fields of the issue form, read line by line from the file itself. */
function issueForm(): Field[] {
  const text = readFileSync(path.join(ROOT, '.github/ISSUE_TEMPLATE/leerpunt.yml'), 'utf8');
  return text
    .split(/^ {2}- type: /m)
    .slice(1)
    .map((block) => ({
      name: /^ {6}label: (.+)$/m.exec(block)?.[1] ?? '',
      required: /^ {6}required: true$/m.test(block),
      options: [...block.matchAll(/^ {8}- (.+)$/gm)].map((match) => match[1] ?? ''),
    }));
}

describe('the lesson form', () => {
  test('app-lessons/AC-13: headings, kinds and places equal the labels and options of the issue form, in order', () => {
    const form = issueForm();
    // The reader of this test, counted a second time by hand.
    expect(form.map((field) => field.name)).toStrictEqual([
      'Kind',
      'Source',
      'Cost',
      'Generic reproduction',
      'Proposed place',
      'Rationale',
      'Template SHA of the app',
      'Earlier',
    ]);
    const options = (name: string) => form.find((field) => field.name === name)?.options ?? [];
    expect([options('Kind').length, options('Proposed place').length]).toStrictEqual([9, 7]);

    expect(LESSON_FORM.headings).toStrictEqual(form.map(({ name, required }) => ({ name, required })));
    expect(LESSON_FORM.kinds).toStrictEqual(options('Kind'));
    expect(LESSON_FORM.places).toStrictEqual(options('Proposed place'));
    const labels = conceptOf('rationalePart').pairs.map(([, english]) => english.replace(/:$/, ''));
    expect(LESSON_FORM.rationale).toStrictEqual(labels);
  });

  test('app-lessons/AC-13: each body that the app accepts gives no error in toetsBody()', () => {
    const fields = leesSjabloon(readFileSync(path.join(ROOT, '.github/ISSUE_TEMPLATE/leerpunt.yml'), 'utf8'));
    const bodies = [BODY, bodyOf(removal()), ...SAMPLES.map((entry) => entry.body)];
    for (const body of bodies) {
      expect(formProblems({ title: TITLE, body })).toStrictEqual([]);
      expect(toetsBody(body, fields)).toStrictEqual([]);
    }
  });
});

const problems = (sections: readonly Section[], title = TITLE) => formProblems({ title, body: bodyOf(sections) });
const REQUIRED = ['Kind', 'Source', 'Cost', 'Generic reproduction', 'Proposed place', 'Template SHA of the app'];
const SIGNAL = '- signal: check+kit; the check; twice';
const ONE_SIGNAL = 'one signal line under Source';
const signalled = (name: string) => withValue('Source', `- signal: ${name}; the check; twice`);

describe('the problems of a form', () => {
  test('app-lessons/AC-16: a full lesson, also one with the place Remove or simplify, has no problem', () => {
    expect(problems(SECTIONS)).toStrictEqual([]);
    expect(problems(removal())).toStrictEqual([]);
  });

  test.each(REQUIRED)('app-lessons/AC-16: a body without %s is missing it', (heading) => {
    expect(problems(SECTIONS.filter(([name]) => name !== heading))).toContain(`missing: ${heading}`);
  });

  test.each(REQUIRED)('app-lessons/AC-16: an empty, a double and a misplaced %s are each named', (heading) => {
    const section = SECTIONS.find(([name]) => name === heading) ?? SECTIONS[0];
    if (section === undefined) throw new Error('no section');
    const rest = SECTIONS.filter(([name]) => name !== heading);
    // To the far end, so that only this heading stands out of order.
    const front = ['Proposed place', 'Template SHA of the app'].includes(heading);
    const moved = front ? [section, ...rest] : [...rest, section];
    // Without a value, Source has no signal line either; of two, the first one is read.
    const signal = heading === 'Source' ? [ONE_SIGNAL] : [];
    expect(problems(withValue(heading, ''))).toStrictEqual([`empty: ${heading}`, ...signal]);
    expect(
      problems([
        ...rest.slice(0, SECTIONS.indexOf(section)),
        section,
        section,
        ...rest.slice(SECTIONS.indexOf(section)),
      ]),
    ).toStrictEqual([`twice: ${heading}`]);
    expect(problems(moved)).toStrictEqual([`order: ${heading}`]);
  });

  test('app-lessons/AC-16: an unknown kind and place are named by their heading, not their value', () => {
    expect(problems(withValue('Kind', 'Wibble'))).toStrictEqual(['unknown value: Kind']);
    expect(problems(withValue('Proposed place', 'Wobble'))).toStrictEqual(['unknown value: Proposed place']);
    expect(problems(withValue('Kind', 'Missed error, mostly')).join('; ')).not.toContain('mostly');
  });

  test.each(['Metrics', 'Takeover', 'Fallback'])(
    'app-lessons/AC-16: Remove or simplify without the line %s is a problem of the rationale',
    (label) => {
      const lines = RATIONALE.split('\n').filter((line) => !line.startsWith(`${label}:`));
      const found = problems(removal(lines.join('\n')));
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/rationale/i);
      expect(found[0]).toContain(label);
    },
  );

  test('app-lessons/AC-16: no signal line, two, and one outside Source each want one signal line under Source', () => {
    const none = withValue('Source', 'A check stopped twice.');
    const two = withValue('Source', `${SIGNAL}\n- signal: typecheck; the check; once`);
    const outside = withValue('Cost', SIGNAL, none);
    for (const sections of [none, two, outside]) expect(problems(sections)).toStrictEqual([ONE_SIGNAL]);
  });

  test('app-lessons/AC-16: a name of 2 and of 80 characters holds, one of 1 or 81 is a problem of its own', () => {
    for (const name of ['ab', 'a'.repeat(80), 'a b . _ / @ # + -']) expect(problems(signalled(name))).toStrictEqual([]);
    for (const name of ['q', 'q'.repeat(81), 'check  kit', 'check(kit)']) {
      const found = problems(signalled(name));
      expect(found, name).toHaveLength(1);
      expect(found[0]).toMatch(/signal/i);
      expect(found[0]).not.toBe(ONE_SIGNAL);
      expect(found[0]).not.toContain(name);
    }
  });

  test('app-lessons/AC-16: a name with a colon gets a problem that names the +', () => {
    const found = problems(signalled('check:kit'));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('+');
    expect(found[0]).not.toContain('check:kit');
  });

  test('app-lessons/AC-16: a title without "Lesson: " or without text is a problem of the title', () => {
    for (const title of ['A check stops', 'lesson a check stops', 'Lesson: ']) {
      const found = problems(SECTIONS, title);
      expect(found, title).toHaveLength(1);
      expect(found[0]).toMatch(/title|Lesson:/i);
    }
  });

  test('app-lessons/AC-16: the signal name is that of the one line under Source, else null', () => {
    expect(signalName(BODY)).toBe('check+kit');
    expect(signalName(bodyOf(withValue('Source', 'No line.')))).toBeNull();
    expect(signalName(bodyOf(withValue('Source', `${SIGNAL}\n${SIGNAL}`)))).toBeNull();
  });
});

const SPELLINGS: readonly (readonly [source: string, name: string, spellings: readonly string[]])[] = [
  ['the repository', 'my-app', ['my-app', 'my app', 'MyApp', 'my_app', 'MYAPP', 'my.app', 'my/app', 'myapp']],
  ['the owner', 'studio-noord', ['studio noord', 'StudioNoord', 'studio_noord', 'STUDIONOORD', 'studio.noord']],
  ['the package name', 'bakeryTool', ['bakeryTool', 'bakery tool', 'Bakery-Tool', 'bakery_tool', 'BAKERYTOOL']],
  ['APP_NAME', 'Bakery24 Planner', ['bakery24planner', 'bakery 24 planner', 'Bakery-24-Planner', 'BAKERY_24_PLANNER']],
];

describe('the rule app name', () => {
  test.each(SPELLINGS)(
    'app-lessons/AC-17: every spelling of the name from %s is refused',
    (_source, name, spellings) => {
      refusedBy('app name', spellings, [name]);
    },
  );

  test('app-lessons/AC-17: an accent, an invisible character, wide letters and a longer word do not hide a name', () => {
    refusedBy(
      'app name',
      ['mýapp', 'MY\u00C0PP', 'my\u200Bapp', 'm\u00ADyapp', 'ｍｙａｐｐ', 'myapp_prod', 'themyapps', 'the-my-app-db'],
      ['my-app'],
    );
  });

  test('app-lessons/AC-17: five letters count inside a longer word, four only as a word of their own', () => {
    refusedBy('app name', ['wing', 'Wing', 'a wing-tip'], ['wing']);
    expect(verdicts(['swinging', 'wings', 'owing'], ['wing'])).toStrictEqual(passing(['swinging', 'wings', 'owing']));
    refusedBy('app name', ['swinger'], ['wings', 'winge']);
  });

  test('app-lessons/AC-17: a name over a line end is refused, on the line where it starts', () => {
    const gaps = ['\n', ' \n', '-\n', '\r\n', '\n\n', '**\n> ', '`\n~ ', ' '.repeat(10), '.'.repeat(9) + '\n'];
    for (const gap of gaps) {
      const found = leaks({ body: `Fine.\nIt says my${gap}app here.` }, facts(['my-app']));
      expect(found, JSON.stringify(gap)).toStrictEqual([{ rule: 'app name', title: false, lines: [2] }]);
    }
    const twice = leaks({ body: 'my\napp and my\napp\nmy app' }, facts(['my-app']));
    expect(twice).toStrictEqual([{ rule: 'app name', title: false, lines: [1, 2, 4] }]);
  });

  test('app-lessons/AC-17: more than ten characters, a word or a heading between the parts is no name', () => {
    const bodies = ['my' + ' '.repeat(11) + 'app', 'my\n' + '*'.repeat(10) + 'app', 'my own app', 'my\n### Cost\napp'];
    for (const body of bodies) expect(rules(body, ['my-app']), JSON.stringify(body)).toStrictEqual([]);
    expect(rules('swinging\nswing', ['wing'])).toStrictEqual([]);
  });

  test('app-lessons/AC-17: a body of 65,536 bytes of separators and marks is judged quickly', () => {
    const awkward = ['my' + ' '.repeat(12), 'a1' + '*'.repeat(12), 'my\n', '~', '> ', 'a:'];
    for (const unit of awkward) {
      const body = unit.repeat(Math.ceil(65_536 / unit.length)).slice(0, 65_536);
      const start = performance.now();
      leaks({ body }, facts(['my-app', 'a1b2c3', 'my my my']));
      expect(performance.now() - start, JSON.stringify(unit)).toBeLessThan(2000);
    }
  });

  test('app-lessons/AC-17: any signs that are no letter or digit may stand between the parts', () => {
    const gaps = ['\\_', '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', ', ', '\\', ' | ', '+', ') (', '\uE000'];
    refusedBy(
      'app name',
      gaps.map((gap) => `my${gap}app`),
      ['my-app'],
    );
  });

  test('app-lessons/AC-17: a name in the title is found too', () => {
    expect(leaks({ title: 'Lesson: MyApp stops', body: 'Fine.' }, facts(['my-app']))).toStrictEqual([
      { rule: 'app name', title: true, lines: [] },
    ]);
  });
});

const TLDS = ['nl', 'be', 'de', 'fr', 'uk', 'eu', 'com', 'org', 'net', 'info', 'cloud', 'online', 'site', 'shop'];

describe('the rules foreign link and email address', () => {
  test('app-lessons/AC-19: every refused form of a foreign link is refused by that rule', () => {
    refusedBy('foreign link', [
      'https://example.com/x',
      'http://intranet',
      'ftp://files.example.test',
      'www.example',
      ...TLDS.map((tld) => `acme.${tld}`),
      ...['app', 'dev', 'io', 'co'].map((tld) => `my.acme.${tld}`),
      '10.0.0.5',
      '192.168.1.20',
      'other/shop#12',
      'https://github.com/other/repo',
      'https://github.com/acme/kit-private/issues/1',
      'github.com/other/repo',
      'https://api.github.com/repos/other/repo',
    ]);
  });

  test('app-lessons/AC-19: every passing form of a link passes the whole linter', () => {
    const values = [
      `https://github.com/${KIT}/issues/12`,
      `https://github.com/${KIT}/pull/3`,
      `https://github.com/${STARTER}/blob/main/README.md`,
      'github.com',
      'api.github.com',
      'registry.npmjs.org',
      '127.0.0.1',
      '0.0.0.0',
      'ctx.app',
      'import.meta.env',
    ];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });

  test('app-lessons/AC-19: every email address is refused, an example and git@ too', () => {
    refusedBy('email address', ['jan@acme.test', 'user@example.com', 'git@github.com:acme/kit.git']);
  });

  test('app-lessons/AC-19: a version or a package with @ passes the whole linter', () => {
    const values = ['pnpm@12.30.1', 'actions/checkout@v7.0.1', '@hono/node-server'];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });
});

// Built from parts: no token stands in this file.
const low = (count: number) => 'z'.repeat(count);
const FAKE = 'abcd' + '1234';

describe('the rule secret', () => {
  test('app-lessons/AC-20: the known beginnings of a key or token and a private key block are refused', () => {
    refusedBy('secret', [
      'gh' + `p_${low(36)}`,
      'github' + `_pat_${low(40)}`,
      's' + `k-${low(40)}`,
      's' + `k-ant-api03-${low(40)}`,
      'AK' + `IA${'Z'.repeat(16)}`,
      'AI' + `za${low(35)}`,
      'xo' + `xb-${'1'.repeat(10)}-${low(24)}`,
      's' + `k_live_${low(24)}`,
      `${'ey' + 'J'}${low(20)}.${'ey' + 'J'}${low(20)}.${low(20)}`,
      '-----BEGIN ' + 'PRIVATE KEY-----',
    ]);
  });

  test('app-lessons/AC-20: a value behind password, secret, token or key is refused from eight characters', () => {
    refusedBy(
      'secret',
      ['password', 'secret', 'token', 'key'].flatMap((word) => [`${word}=${FAKE}`, `${word}: ${FAKE}`]),
    );
    const values = ['token=abc' + '1234', 'token: a string', 'password: abcdefgh'];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });

  test('app-lessons/AC-20: 32 hexadecimal characters and a mixed word of 24 are refused, one less passes', () => {
    refusedBy('secret', ['ab12'.repeat(8), 'Ab1x'.repeat(6), 'Ab1+/='.repeat(4)]);
    const values = ['ab1'.repeat(10) + 'c', 'Ab1x'.repeat(5) + 'Ab1', 'ab1x'.repeat(6), 'AB1X'.repeat(6)];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });

  test('app-lessons/AC-20: the commit of the card passes, another commit of 40 characters does not', () => {
    const values = [COMMIT, 'ab12' + 'cd3', 'check-migrations', 'starter-hollow-scripts/AC-5'];
    expect(verdicts(values)).toStrictEqual(passing(values));
    refusedBy('secret', ['cd34'.repeat(10)]);
  });
});

describe('the rule path not in the kit', () => {
  test('app-lessons/AC-21: a path of the app is refused in each of the four forms', () => {
    if (!inTemplate(ROOT)) return;
    refusedBy('path not in the kit', [
      // (a) a top-level folder of the kit or of the worktree, an import alias, a relative or drive prefix
      'src/web/routes/_app/invoices.tsx',
      'src/shared/contracts/invoices',
      'invoicing/drafts',
      '#web/features/invoices/list',
      './lib/invoices',
      '../agenda/invoices',
      '~/work/agenda',
      'C:/work/agenda',
      // (b) from the root, two or more parts
      '/home/<user>/agenda',
      '/api/<resource>/1',
      '/api/invoices/1',
      // (c) a file ending
      'handbook/pricing.md',
      'docs/dod.md',
      // (d) a bare file name, each ending
      ...'ts tsx mts js jsx mjs cjs json md sql sh css html yml yaml toml'.split(' ').map((end) => `invoices.${end}`),
    ]);
  });

  test('app-lessons/AC-21: marks, a position and an anchor do not hide a path', () => {
    if (!inTemplate(ROOT)) return;
    const file = 'src/web/routes/_app/invoices.tsx';
    refusedBy('path not in the kit', [`(${file})`, `\`${file}:18\``, `"${file}:18-20",`, `${file}#totals.`]);
    const kit = ['(scripts/kit/check-kit.mjs)', '`src/api/server.ts:18-20`', 'docs/gouden-pad.md#merge-conflicts.'];
    expect(verdicts(kit)).toStrictEqual(passing(kit));
  });

  test('app-lessons/AC-21: a path of the kit, its placeholders and the named exceptions pass', () => {
    if (!inTemplate(ROOT)) return;
    const values = [
      'src/core/api/db/schema.ts',
      'scripts/kit/check-kit.mjs:18',
      'src/web/ui',
      'scripts/kit/',
      '#shared/permissions.ts',
      '.kit/owned.json',
      'owned.json',
      'check-kit.mjs',
      'Node.js',
      '/dev/null',
      'src/api/routes/<name>.ts',
      'test/scripts/*',
      'docs/app-skills/<name>.md',
      'docs/app-skills/plan.md',
      'docs/app-skills/tester.md',
    ];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });

  test('app-lessons/AC-21: a placeholder does not open another folder or another extension file', () => {
    refusedBy('path not in the kit', ['src/web/invoices/<name>.ts', 'docs/app-skills/invoices.md']);
  });

  test('app-lessons/AC-21: a label with : or = before a path does not hide it', () => {
    if (!inTemplate(ROOT)) return;
    refusedBy('path not in the kit', [
      'cwd:/home/<user>/agenda',
      'cwd=/home/<user>/agenda',
      'file:invoicing/drafts',
      'path:/api/invoices/1',
      'at:file:~/work/agenda',
      'dir:./invoices',
      '**cwd**:/home/<user>/agenda',
    ]);
    const kit = [
      'file:src/api/server.ts',
      'file=src/api/server.ts',
      'see:src/api/server.ts:18',
      'docs/gouden-pad.md:18',
      'src/api/server.ts:18',
      'node:fs/promises',
    ];
    expect(verdicts(kit)).toStrictEqual(passing(kit));
  });

  test('app-lessons/AC-21: a home folder behind another character is a path', () => {
    refusedBy('path not in the kit', [
      '2>/home/ann/x',
      '-C/home/ann/x',
      'error.log:/home/ann/x',
      '2>/Users/ann/x',
      'out>\\Users\\ann\\x',
      '!/home/<user>/agenda',
      'a.b+/home/ann/x',
    ]);
    const other = ['the/home/ann/x', 'at-home/ann'];
    expect(verdicts(other)).toStrictEqual(passing(other));
  });

  test('app-lessons/AC-21: a folder of the kit counts when only the card names it', () => {
    if (!inTemplate(ROOT)) return;
    const found = leaks({ body: 'It reads src/invoices here.' }, { ...facts(), folders: new Set<string>() });
    expect(found.map((leak) => leak.rule)).toStrictEqual(['path not in the kit']);
  });

  test('app-lessons/AC-21: what is no path passes', () => {
    const values = ['origin/main', 'CI/CD', 'deliver/AC-14', 'R-WORK-13', 'actions/checkout', '/compact'];
    expect(verdicts(values)).toStrictEqual(passing(values));
  });
});

describe('the rule stack trace', () => {
  test.each([
    'at run (<anonymous>:12:5)',
    'at <anonymous>:1:2',
    '    at async run (<anonymous>:3:14)',
    'Traceback (most recent call last)',
    'Traceback (most recent call last):',
    'File "<stdin>", line 3',
    '  File "<string>", line 12, in <module>',
    'It points at node:internal/modules/run_main first.',
    'at src/api/server.ts:12:5',
  ])('app-lessons/AC-22: %j is refused as a stack trace', (line) => {
    expect(rules(line)).toContain('stack trace');
  });

  test.each(['TypeError: it is not a function', 'See src/api/server.ts:18', 'at 10:30:15'])(
    'app-lessons/AC-22: %j passes',
    (line) => {
      if (!inTemplate(ROOT)) return;
      expect(rules(line)).toStrictEqual([]);
    },
  );
});

const BROKEN: readonly (readonly [rule: string, match: string])[] = [
  ['app name', 'Dental Planner'],
  ['foreign link', 'https://dental.example.test/agenda'],
  ['email address', 'jan@host.test'],
  ['secret', `password=${FAKE}`],
  ['path not in the kit', 'src/web/routes/_app/invoices.tsx'],
  ['stack trace', 'at run (<anonymous>:1:2)'],
];

describe('the line ends', () => {
  const ENDS = ['\r', '\u2028', '\u2029', '\r\n'];

  test.each(ENDS)('app-lessons/AC-23: %j ends a line, for the leak rules', (end) => {
    const body = ['Fine.', 'at run (<anonymous>:1:2)', 'my', 'app'].join(end);
    expect(leaks({ body }, facts(['my-app']))).toStrictEqual([
      { rule: 'app name', title: false, lines: [3] },
      { rule: 'stack trace', title: false, lines: [2] },
    ]);
  });

  test.each(ENDS)('app-lessons/AC-16: %j ends a line, for the form and the signal name', (end) => {
    const body = bodyOf(removal()).replaceAll('\n', end);
    expect(formProblems({ title: TITLE, body })).toStrictEqual([]);
    expect(signalName(body)).toBe('check+kit');
  });
});

describe('the line of the leaks', () => {
  test('app-lessons/AC-23: all six rules in the order of the table, three places each, without a matched text', () => {
    // Five lines per rule: rule n on the lines 5n+1 to 5n+5.
    const body = BROKEN.flatMap(([, match]) => Array.from({ length: 5 }, () => match)).join('\n');
    const found = leaks({ body }, facts());
    expect(found).toStrictEqual(
      BROKEN.map(([rule], at) => ({ rule, title: false, lines: [1, 2, 3, 4, 5].map((line) => at * 5 + line) })),
    );

    const line = leakLine(found);
    const places = BROKEN.map(([rule], at) => {
      const numbers = [1, 2, 3].map((n) => at * 5 + n).join(', ');
      return `${rule} (body line ${numbers})`;
    });
    expect(line).toContain(`not sent; ${places.join(', ')}. Write it without them.`);
    expect(Buffer.byteLength(`issue:leerpunt: ${line}\n`)).toBeLessThanOrEqual(512);
    for (const [, match] of BROKEN) expect(line).not.toContain(match);
  });

  test.each(['Traceback (most recent call last)', 'it points at node:internal/modules/run_main'])(
    'app-lessons/AC-23: a title with %j is named as a stack trace in the title',
    (words) => {
      expect(leakLine(leaks({ title: `Lesson: ${words}`, body: 'Fine.' }, facts()))).toBe(
        'not sent; stack trace (title). Write it without them.',
      );
    },
  );

  test('app-lessons/AC-23: the title is named first, and the line stays short with a thousand lines', () => {
    // The frame of BROKEN is a whole line, so in the title the other five stand; the test above has a stack trace there.
    const inTitle = BROKEN.slice(0, 5);
    const every = inTitle.map(([, match]) => match).join(' , ');
    const body = Array.from({ length: 1000 }, () => BROKEN.map(([, match]) => match).join('\n')).join('\n');
    const line = leakLine(leaks({ title: `Lesson: ${every}`, body }, facts()));
    for (const [rule] of inTitle) expect(line).toContain(`${rule} (title, body line `);
    expect(line).toContain('stack trace (body line 6, ');
    // At most three places per rule.
    const listed = Array.from(line.matchAll(/body line ([\d, ]+)/g), (match) => (match[1] ?? '').split(', ').length);
    expect(listed).toHaveLength(BROKEN.length);
    expect(Math.max(...listed)).toBeLessThanOrEqual(3);
    expect(Buffer.byteLength(`issue:leerpunt: ${line}\n`)).toBeLessThanOrEqual(512);
  });
});

describe('real lessons', () => {
  const allOf = (title: string, body: string) => leaks({ title, body }, facts());

  test('app-lessons/AC-24: the linter refuses none of the ten lessons about the kit', () => {
    if (!inTemplate(ROOT)) return;
    expect(SAMPLES.length).toBeGreaterThanOrEqual(10);
    expect(SAMPLES.map((entry) => [entry.title, allOf(entry.title, entry.body)])).toStrictEqual(
      SAMPLES.map((entry) => [entry.title, []]),
    );
  });

  test('app-lessons/AC-24: each of the ten with one path or address of an app is refused', () => {
    expect(LEAKED).toHaveLength(SAMPLES.length);
    for (const [at, entry] of SAMPLES.entries()) {
      const added = LEAKED[at] ?? '';
      const body = entry.body.replace('### Proposed place', `It also reads ${added} then.\n\n### Proposed place`);
      expect(body).toContain(added);
      expect(allOf(entry.title, body), added).not.toStrictEqual([]);
    }
  });
});

describe('a plain word as the name of the app', () => {
  test('app-lessons/AC-17: the name counts in the part of an accepted path or link that is not of the kit', () => {
    if (!inTemplate(ROOT)) return;
    const values = [
      'src/api/routes/<dental-planner>.ts',
      '`test/scripts/<Dental_Planner>.test.ts`',
      `https://github.com/${KIT}/compare/main...acme-studio:fix`,
      `[the diff](https://github.com/${STARTER}/tree/dental-planner)`,
      `https://github.com/${KIT}/blob/main/.claude/review/README.md#dental-planner`,
    ];
    expect(verdicts(values)).toStrictEqual(values.map((value) => [value, ['app name']]));
    const kit = [
      `https://github.com/${KIT}/commit/${'12cd'.repeat(10)}`,
      `https://github.com/${KIT}/blob/main/.claude/review/README.md#sources`,
      `https://github.com/${KIT}/issues/5`,
    ];
    expect(verdicts(kit, ['review'])).toStrictEqual(passing(kit));
  });

  test('app-lessons/AC-25: an app named review can name the folder of the kit, not the bare word', () => {
    if (!inTemplate(ROOT)) return;
    expect(rules('Read .claude/review/README.md first.', ['review'])).toStrictEqual([]);
    expect(rules('The review was late.', ['review'])).toStrictEqual(['app name']);
  });

  const full = { title: TITLE, body: bodyOf(removal()) };

  // `signal`, `metrics`, `error` and `simplify` stand in a label, a kind or a place.
  test.each(['app', 'source', 'lesson', 'template', 'ratio', 'signal', 'metrics', 'error', 'simplify'])(
    'app-lessons/AC-25: a full lesson with %s only in the fixed text of the form passes',
    (name) => {
      expect(leaks(full, facts([name]))).toStrictEqual([]);
    },
  );

  test.each(['source', 'lesson', 'template', 'ratio', 'signal', 'metrics', 'error', 'simplify'])(
    'app-lessons/AC-25: %s in the own text of a lesson is refused for an app of that name',
    (name) => {
      const own = bodyOf(withValue('Cost', `The ${name} was slow.`, removal()));
      expect(leaks({ title: TITLE, body: own }, facts([name])).map((leak) => leak.rule)).toStrictEqual(['app name']);
      const titled = { title: `${TITLE} in the ${name}`, body: full.body };
      expect(leaks(titled, facts([name])).map((leak) => leak.rule)).toStrictEqual(['app name']);
    },
  );

  test('app-lessons/AC-25: the fixed text counts only in its own place', () => {
    for (const line of ['Source', 'Metrics: unknown of the source', 'The signal comes from the source.'])
      expect(rules(line, ['source']), line).toStrictEqual(['app name']);
    expect(rules('In practice: a lesson came back.', ['lesson'])).toStrictEqual(['app name']);
  });
});
