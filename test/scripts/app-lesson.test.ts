// Spec app-lessons: `pnpm issue:leerpunt` in an app, as a child process in a real repository with a recording `gh`.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { CLOSING_WORDS } from '../../scripts/kit/lesson-lint.mjs';
import {
  appName,
  cardOf,
  COMMENT,
  COMMENT_URL,
  COMMIT,
  copyApp,
  CREATE,
  ISSUE,
  issue,
  KIT,
  LIST,
  NEW_URL,
  onMain,
  PAGE,
  PATCH,
  prepareApp,
  routesFor,
  run,
  STARTER,
  systemPath,
  text,
  type App,
  type Ran,
  type RunOptions,
} from '../support/app-lesson-app.ts';
import { BODY, bodyOf, SECTIONS, TITLE, withValue } from '../support/app-lesson-form.ts';
import { git, removeFixtures, tempDir, write } from '../support/github-route-fixture.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let app: App;
beforeAll(() => {
  app = prepareApp();
});
afterAll(removeFixtures);

type Form = 'create' | 'comment' | 'update';
const FORMS: readonly Form[] = ['create', 'comment', 'update'];
const NO = '--opens-app=no';

/** The words of a form, with these texts in fresh files. */
function words(form: Form, { title = TITLE, body = BODY } = {}, at: App = app): string[] {
  const file = text(at, body);
  if (form === 'comment') return ['comment', '7', file, NO];
  const head = text(at, `${title}\n`);
  return form === 'create' ? ['create', head, file, NO] : ['update', '7', head, file, NO];
}

/** Runs with the answers under which every form holds. */
const sendIn = (at: App, args: readonly string[], options: RunOptions = {}) =>
  run(at, args, { routes: routesFor(TITLE), ...options });
const send = (args: readonly string[], options: RunOptions = {}) => sendIn(app, args, options);

const calls = (ran: Ran) => ran.calls.map((call) => `${call.method} ${call.endpoint}`);
const writes = (ran: Ran) => calls(ran).filter((call) => !call.startsWith('GET '));
const outcome = (ran: Ran) => ({ status: ran.status, stdout: ran.stdout, stderr: ran.stderr, calls: calls(ran) });
const line = (said: string) => `issue:leerpunt: ${said}\n`;
const stopped = (status: number, said: string, made: readonly string[] = []) => ({
  status,
  stdout: '',
  stderr: line(said),
  calls: made,
});
const printed = (said: string, made: readonly string[]) => ({
  status: 0,
  stdout: `${said}\n`,
  stderr: '',
  calls: made,
});

const LIST_CALL = `GET repos/${KIT}/issues`;
// CHANGED (english-conversion-names, rule 5 point 7): create lists the open lessons once per label name.
const BOTH_LISTS = [LIST_CALL, LIST_CALL];
const MADE: Record<Form, readonly string[]> = {
  create: [...BOTH_LISTS, CREATE],
  comment: [ISSUE, COMMENT],
  update: [ISSUE, PATCH],
};
const SENT: Record<Form, string> = {
  create: `lesson #12 ${NEW_URL}`,
  comment: `comment on #7 ${COMMENT_URL}`,
  update: 'lesson #7 updated',
};

const OWNER_LINE =
  'not sent. A weakness that opens a running app or its data goes only to the owner: tell the owner now, and put it in no issue, PR or comment.';
const QUESTION_LINE =
  'answer first, as the last word --opens-app=no or --opens-app=yes: does this open a running app or its data, this app or another one made from the kit? In doubt yes.';
const CARD_LINE = 'no readable birth card of the kit on origin/main; run git fetch origin main';
const CLOSING_LINE = 'not sent; an app never closes a lesson, and this comment starts with a closing word';
const FILE_LINE = 'Put the lesson in the PR of this app under "## Lesson (to file)".';
const refusedBy = (status: number | string, call: string) =>
  `GitHub ${String(status)} on ${call}; nothing was sent. ${FILE_LINE}`;
const arrivedMaybe = (status: number | string, call: string) =>
  `GitHub ${String(status)} on ${call}; it may have arrived. Look at the open lessons before you send it again.`;
const CALL = {
  list: 'GET repos/{kit}/issues',
  create: 'POST repos/{kit}/issues',
  comment: 'POST repos/{kit}/issues/{n}/comments',
  update: 'PATCH repos/{kit}/issues/{n}',
};

describe.concurrent('the answer on a weakness', () => {
  test.each([
    ['create', '.pr-text/none', '.pr-text/none', '--opens-app=yes'],
    ['--opens-app=yes', 'create', '.pr-text/none', '.pr-text/none', NO],
    ['comment', '7', '--opens-app=yes', '.pr-text/none'],
    ['--opens-app=yes'],
    ['close', '5', '--opens-app=yes'],
  ])('app-lessons/AC-1: yes among the words ends with the owner line: %s %s %s %s %s', async (...args) => {
    expect(outcome(await send(args))).toStrictEqual(stopped(1, OWNER_LINE));
  });

  test('app-lessons/AC-1: yes ends the command before anything is read, also outside a repository', async () => {
    const cwd = tempDir();
    expect(outcome(await send(['create', 'a', 'b', '--opens-app=yes'], { cwd }))).toStrictEqual(stopped(1, OWNER_LINE));
  });

  test.each([
    ['no words', []],
    ['no answer', ['comment', '7', '.pr-text/none']],
    ['another value', ['comment', '7', '.pr-text/none', '--opens-app=maybe']],
    ['an empty value', ['comment', '7', '.pr-text/none', '--opens-app=']],
    ['no value', ['comment', '7', '.pr-text/none', '--opens-app']],
    ['two words', ['comment', '7', '.pr-text/none', '--opens-app', 'no']],
    ['not the last word', ['comment', '7', NO, '.pr-text/none']],
    ['first', [NO, 'comment', '7', '.pr-text/none']],
  ])('app-lessons/AC-2: with %s the question line comes', async (_case, args) => {
    expect(outcome(await send(args))).toStrictEqual(stopped(1, QUESTION_LINE));
  });
});

describe.concurrent('the form of the command', () => {
  test.each(
    [
      ['close-duplicate', '5', '3'],
      ['close-resolved', '5', '#12'],
      ['close', '5'],
      ['reopen', '5'],
      ['label', '5', 'x'],
      ['Create', '.pr-text/t', '.pr-text/b'],
      ['create', '.pr-text/b'],
      ['create', '.pr-text/t', '.pr-text/b', '.pr-text/b'],
      ['comment', '5'],
      ['comment', '5', '.pr-text/t', '.pr-text/b'],
      ['update', '5', '.pr-text/b'],
      ['update', '.pr-text/t', '.pr-text/b'],
      [],
      ...['0', '01', '1/2', '12345678901', '-1', '1e3'].flatMap((nr) => [
        ['comment', nr, '.pr-text/b'],
        ['update', nr, '.pr-text/t', '.pr-text/b'],
      ]),
    ].map((args) => ({ name: args.join(' '), args })),
  )('app-lessons/AC-4: "$name" gets the usage line without a call', async ({ args }) => {
    const ran = await send([...args, NO]);
    expect([ran.status, ran.stdout, calls(ran)]).toStrictEqual([1, '', []]);
    expect(ran.stderr).toMatch(/^issue:leerpunt: usage: .*\n$/);
    for (const part of ['create', 'comment', 'update', '--opens-app=']) expect(ran.stderr).toContain(part);
  });
});

describe('the largest number', () => {
  test('app-lessons/AC-4: a number of 10 digits is looked up', async () => {
    const said = '#1234567890 is not an open lesson of the kit, or this session cannot reach the kit';
    const ran = await send(['comment', '1234567890', text(app, BODY), NO]);
    expect(outcome(ran)).toStrictEqual(stopped(1, said, [`GET repos/${KIT}/issues/1234567890`]));
  });
});

describe.concurrent('what a sent lesson does', () => {
  test('app-lessons/AC-3: create lists the open lessons and posts title, body and the label only', async () => {
    const ran = await send(words('create'));
    expect(outcome(ran)).toStrictEqual(printed(SENT.create, MADE.create));
    expect(ran.calls.slice(0, 2).map((call) => call.query)).toStrictEqual(
      ['leerpunt', 'lesson'].map((labels) => ({ labels, state: 'open', per_page: '100', page: '1' })),
    );
    expect(JSON.parse(ran.calls[2]?.input ?? 'null')).toStrictEqual({ title: TITLE, body: BODY, labels: ['leerpunt'] });
  });

  test('app-lessons/AC-3: comment reads the lesson and posts the body only', async () => {
    const ran = await send(words('comment'));
    expect(outcome(ran)).toStrictEqual(printed(SENT.comment, MADE.comment));
    expect(JSON.parse(ran.calls[1]?.input ?? 'null')).toStrictEqual({ body: BODY });
  });

  test('app-lessons/AC-3: update reads the lesson and patches title and body, nothing else', async () => {
    const ran = await send(words('update'));
    expect(outcome(ran)).toStrictEqual(printed(SENT.update, MADE.update));
    expect(JSON.parse(ran.calls[1]?.input ?? 'null')).toStrictEqual({ title: TITLE, body: BODY });
  });

  test('app-lessons/AC-3: an answer on create without the label gets the label line', async () => {
    const routes = { ...routesFor(TITLE), [CREATE]: { body: { number: 12, html_url: NEW_URL, labels: [] } } };
    const said = 'lesson #12 has no label, so the kit does not see it: tell the owner to add leerpunt';
    expect(outcome(await send(words('create'), { routes }))).toStrictEqual(stopped(2, said, MADE.create));
  });

  test('app-lessons/AC-21: a path of the card, of the class file or a folder above one is a path of the kit', async () => {
    const body = 'Read scripts/kit/check-kit.mjs, src/shared/app.ts, src/api/server.ts and src/api/ first.\n';
    expect(outcome(await send(words('comment', { body })))).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  test('app-lessons/AC-20: the commit of the birth card passes', async () => {
    const ran = await send(words('comment', { body: `Seen at ${COMMIT}.\n` }));
    expect(outcome(ran)).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  test('app-lessons/AC-16: a text in another form gets the form line without a call', async () => {
    const body = bodyOf(SECTIONS.filter(([heading]) => heading !== 'Cost'));
    for (const form of ['create', 'update'] as const)
      expect(outcome(await send(words(form, { body })))).toStrictEqual(
        stopped(1, 'not the lesson form: missing: Cost'),
      );
  });
});

describe('the birth card on origin/main', () => {
  test('app-lessons/AC-5: a card in the worktree that names another kit changes nothing', async () => {
    const other = copyApp(app);
    write(other.root, '.kit/owned.json', cardOf({ kit: 'evil/kit' }));
    const ran = await sendIn(other, words('comment', {}, other));
    expect(outcome(ran)).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  test.each([
    ['no card', { '.kit/owned.json': null }],
    ['a card that is no JSON', { '.kit/owned.json': 'not json' }],
    ['a card that is no object', { '.kit/owned.json': '[]' }],
    ['no class file', { '.kit/classes.json': null }],
    ['a class file that is no JSON', { '.kit/classes.json': '{' }],
    ['a class file that is no object', { '.kit/classes.json': '"x"' }],
    ['a kit without owner', { '.kit/owned.json': cardOf({ kit: 'kit' }) }],
    ['a kit of three parts', { '.kit/owned.json': cardOf({ kit: 'acme/kit/x' }) }],
    ['a kit with a query', { '.kit/owned.json': cardOf({ kit: 'acme/kit?x=1' }) }],
    ['a kit that is no text', { '.kit/owned.json': cardOf({ kit: 7 }) }],
  ])('app-lessons/AC-5: %s on origin/main gives the card line', async (_case, files) => {
    const broken = copyApp(app);
    onMain(broken, files);
    // The worktree keeps a good card: only origin/main counts.
    write(broken.root, '.kit/owned.json', cardOf());
    const ran = await sendIn(broken, words('comment', {}, broken));
    expect(outcome(ran)).toStrictEqual(stopped(1, CARD_LINE));
  });

  test('app-lessons/AC-5: without origin/main the card line comes', async () => {
    const lost = copyApp(app);
    git(lost.root, ['update-ref', '-d', 'refs/remotes/origin/main']);
    expect(outcome(await sendIn(lost, words('comment', {}, lost)))).toStrictEqual(stopped(1, CARD_LINE));
  });
});

const LARGEST = 'a '.repeat(32_768);
const LONGEST = `Lesson: ${'ab '.repeat(82)}ab`;

const NAME_RULE = 'not a plain name directly in .pr-text/';
const LINK_RULE = 'cannot be read, or a link';
/** One wrong thing at a place in .pr-text/, with the rule that the line names. */
const BAD_FILES: readonly (readonly [string, string, (at: App) => string])[] = [
  ['outside .pr-text/', NAME_RULE, (at) => put(at, 'notes/body.md', BODY)],
  ['in a subfolder', NAME_RULE, (at) => put(at, '.pr-text/sub/body.md', BODY)],
  ['a name that starts with a dot', NAME_RULE, (at) => put(at, '.pr-text/.body', BODY)],
  ['a name that starts with a dash', NAME_RULE, (at) => put(at, '.pr-text/-body', BODY)],
  ['a name with a space', NAME_RULE, (at) => put(at, '.pr-text/a body', BODY)],
  ['a symbolic link', LINK_RULE, (at) => link(at, '.pr-text/link.md', symlinkSync)],
  ['a second hard link', 'a second hard link', (at) => link(at, '.pr-text/hard.md', linkSync)],
  ['a named pipe', 'not a regular file', (at) => pipe(at, '.pr-text/pipe.md')],
  ['more than 65,536 bytes', 'over 65536 bytes', (at) => put(at, '.pr-text/big.md', `${LARGEST}a`)],
  ['no UTF-8', 'not UTF-8', (at) => put(at, '.pr-text/latin.md', new Uint8Array([0x61, 0xff, 0x0a]))],
];
const BAD_TITLES: readonly (readonly [string, string, string])[] = [
  ['an empty title', 'an empty title', '\n'],
  ['a title of two lines', 'a title of more than one line or with control characters', `${TITLE}\nmore\n`],
  ['a title of 257 characters', 'a title over 256 characters', `${LONGEST}c\n`],
];

function put(at: App, file: string, content: string | Uint8Array): string {
  write(at.root, file, content);
  return file;
}

function link(at: App, file: string, make: (from: string, to: string) => void): string {
  make(path.join(at.root, put(at, `${file}.target`, BODY)), path.join(at.root, file));
  return file;
}

function pipe(at: App, file: string): string {
  execFileSync('mkfifo', [path.join(at.root, file)]);
  return file;
}

/** The words of `form` with `file` as its body. */
const withBody = (form: Form, file: string, at: App): string[] => {
  const args = words(form, {}, at);
  args[args.length - 2] = file;
  return args;
};

function expectFileLine(ran: Ran, file: string, rule: string): void {
  expect(outcome(ran)).toStrictEqual(stopped(1, `${file} is not allowed (${rule})`));
}

/** The words of `create` or `update` with `file` as its title. */
const withTitle = (form: Form, file: string, at: App): string[] => {
  const args = words(form, {}, at);
  args[args.length - 3] = file;
  return args;
};
const TITLED = ['create', 'update'] as const;

describe('the files', () => {
  let files: App;
  const made = new Map<string, string>();
  beforeAll(() => {
    files = copyApp(app);
    for (const [name, , make] of BAD_FILES) made.set(name, make(files));
  });

  describe.concurrent('per form', () => {
    test.each(BAD_FILES.flatMap(([name, rule]) => FORMS.map((form) => ({ name, rule, form }))))(
      'app-lessons/AC-6: $form with a body file that is $name is refused',
      async ({ name, rule, form }) => {
        const file = made.get(name) ?? '';
        expectFileLine(await sendIn(files, withBody(form, file, files)), file, rule);
      },
    );

    test.each(BAD_FILES.flatMap(([name, rule]) => TITLED.map((form) => ({ name, rule, form }))))(
      'app-lessons/AC-6: $form with a title file that is $name is refused',
      async ({ name, rule, form }) => {
        const file = made.get(name) ?? '';
        expectFileLine(await sendIn(files, withTitle(form, file, files)), file, rule);
      },
    );

    test.each(BAD_TITLES.flatMap(([name, rule, title]) => TITLED.map((form) => ({ name, rule, title, form }))))(
      'app-lessons/AC-6: $form with $name is refused',
      async ({ rule, title, form }) => {
        const args = words(form, {}, files);
        const file = args.at(-3) ?? '';
        write(files.root, file, title);
        expectFileLine(await sendIn(files, args), file, rule);
      },
    );
  });

  test('app-lessons/AC-6: a body of 65,536 bytes and a title of 256 characters are accepted', async () => {
    const comment = await sendIn(files, words('comment', { body: LARGEST }, files));
    expect(outcome(comment)).toStrictEqual(printed(SENT.comment, MADE.comment));
    expect(Array.from(LONGEST)).toHaveLength(256);
    const created = await sendIn(files, words('create', { title: LONGEST }, files));
    expect(outcome(created)).toStrictEqual(printed(SENT.create, MADE.create));
  });

  test.each(FORMS)('app-lessons/AC-6: %s with a .pr-text that is a link is refused', async (form) => {
    const linked = copyApp(app);
    const args = words(form, {}, linked);
    renameSync(path.join(linked.root, '.pr-text'), path.join(linked.root, 'real-text'));
    symlinkSync('real-text', path.join(linked.root, '.pr-text'));
    const ran = await sendIn(linked, args);
    expect([ran.status, calls(ran)]).toStrictEqual([1, []]);
    expect(ran.stderr).toMatch(/^issue:leerpunt: \.pr-text\/f\d+\.md is not allowed \(.+\)\n$/);
  });
});

const LEAKS: readonly (readonly [rule: string, broken: string])[] = [
  ['app name', 'seen in Dental Agenda'],
  ['foreign link', 'see https://dental.example.test/a'],
  ['email address', 'ask jan@host.test'],
  ['secret', `password=${'abcd' + '1234'}`],
  ['path not in the kit', 'see src/web/routes/invoices.tsx'],
  ['stack trace', 'at run (<anonymous>:1:2)'],
];

describe.concurrent('the leak rules in the command', () => {
  test.each(LEAKS)('app-lessons/AC-7: %s in the body stops create, comment and update', async (rule, broken) => {
    for (const form of FORMS) {
      const ran = await send(words(form, { body: `${broken}\n\n${BODY}` }));
      const said = `not sent; ${rule} (body line 1). Write it without them.`;
      expect(outcome(ran), form).toStrictEqual(stopped(1, said));
    }
  });

  // A stack trace is a whole line, which a title with `Lesson: ` in front is not.
  const IN_TITLE: typeof LEAKS = [
    ...LEAKS.slice(0, 5),
    ['stack trace', 'Traceback (most recent call last)'],
    ['stack trace', 'it points at node:internal/modules/run_main'],
  ];
  test.each(IN_TITLE)('app-lessons/AC-7: %s in the title stops create and update: %s', async (rule, broken) => {
    for (const form of ['create', 'update'] as const) {
      const ran = await send(words(form, { title: `Lesson: ${broken}` }));
      expect(outcome(ran), form).toStrictEqual(stopped(1, `not sent; ${rule} (title). Write it without them.`));
    }
  });
});

const signalBody = (name: string) => bodyOf(withValue('Source', `- signal: ${name}; the check; once`));
const other = (number: number) => ({ number, body: signalBody('another one') });
const same = (number: number) => ({ number, body: signalBody('Check+Kit') });
const hundred = Array.from({ length: 100 }, (_, at) => other(at + 1000));
const openLine = (n: number) => `#${String(n)} is open for this signal; add this occurrence with comment ${String(n)}`;

describe.concurrent('a lesson that is open already', () => {
  test('app-lessons/AC-8: the lowest number with the same signal, also from the second page', async () => {
    const routes = {
      ...routesFor(TITLE),
      [LIST]: { body: [same(150), ...hundred.slice(1)] },
      [PAGE(2)]: { body: [same(90), same(40)] },
    };
    const ran = await send(words('create'), { routes });
    expect(outcome(ran)).toStrictEqual(stopped(1, openLine(40), [...BOTH_LISTS, ...BOTH_LISTS]));
    expect(ran.calls.map((call) => call.query['page'])).toStrictEqual(['1', '2', '1', '2']);
  });

  test('app-lessons/AC-8: a match on the second page only is found', async () => {
    const routes = { ...routesFor(TITLE), [LIST]: { body: hundred }, [PAGE(2)]: { body: [same(8)] } };
    const ran = await send(words('create'), { routes });
    expect(outcome(ran)).toStrictEqual(stopped(1, openLine(8), [...BOTH_LISTS, ...BOTH_LISTS]));
  });

  test('app-lessons/AC-8: a pull request and a name in a sentence do not count', async () => {
    const mention = { number: 4, body: '### Source\n\nThe signal check+kit came back.\n' };
    const routes = { ...routesFor(TITLE), [LIST]: { body: [{ ...same(3), pull_request: { url: 'u' } }, mention] } };
    expect(outcome(await send(words('create'), { routes }))).toStrictEqual(printed(SENT.create, MADE.create));
  });

  const dutch = (number: number) => ({
    number,
    body: '### Soort\n\nGemiste fout\n\n### Bron\n\n- signal: typecheck; de check; eens\n- signal: check+kit; de check; eens\n',
  });

  test.each([
    ['Dutch headings and two signal lines', dutch(5).body],
    ['the signal line outside Source', '### Cost\n\n- signal: check+kit; the check; once\n'],
    ['lines that end in a lone return', '### Source\r\r- signal: check+kit; the check; once\r'],
  ])('app-lessons/AC-8: a lesson with %s counts', async (_case, body) => {
    const routes = { ...routesFor(TITLE), [LIST]: { body: [{ number: 5, body }] } };
    const ran = await send(words('create'), { routes });
    expect(outcome(ran)).toStrictEqual(stopped(1, openLine(5), BOTH_LISTS));
  });

  test('app-lessons/AC-11: update goes out on a lesson with this signal as one of two lines', async () => {
    const routes = { ...routesFor(TITLE), [ISSUE]: issue({ body: dutch(7).body }) };
    expect(outcome(await send(words('update'), { routes }))).toStrictEqual(printed(SENT.update, MADE.update));
  });

  test('app-lessons/AC-9: a list that fails gives exit 2 and no write', async () => {
    const routes = { ...routesFor(TITLE), [LIST]: { status: 500, body: { message: 'SECRET-BODY' } } };
    const ran = await send(words('create'), { routes });
    expect(outcome(ran)).toStrictEqual(stopped(2, refusedBy(500, CALL.list), [LIST_CALL]));
  });

  test.each([
    ['an object', { body: { message: 'SECRET-BODY' } }],
    ['no JSON', { raw: 'SECRET-BODY' }],
  ])('app-lessons/AC-9: a list that is %s gives exit 2 and no write', async (_case, route) => {
    const ran = await send(words('create'), { routes: { ...routesFor(TITLE), [LIST]: route } });
    expect([ran.status, ran.stdout, writes(ran), calls(ran).length]).toStrictEqual([2, '', [], 1]);
    expect(ran.stderr).toMatch(/^issue:leerpunt: GitHub .+ on GET repos\/\{kit\}\/issues; nothing was sent\..*\n$/);
    expect(ran.stderr).not.toContain('SECRET-BODY');
  });

  const full = (last: number) => ({
    ...routesFor(TITLE),
    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, at) => [PAGE(at + 1), { body: at === 9 ? hundred.slice(0, last) : hundred }]),
    ),
  });
  const TEN = Array.from({ length: 10 }, () => LIST_CALL);

  test('app-lessons/AC-9: 100 on page 10 is too many, and no page 11 is read', async () => {
    const said = `too many open lessons to compare; nothing was sent. ${FILE_LINE}`;
    expect(outcome(await send(words('create'), { routes: full(100) }))).toStrictEqual(stopped(2, said, TEN));
  });

  test('app-lessons/AC-9: 99 on page 10 is compared and the lesson goes out', async () => {
    const ran = await send(words('create'), { routes: full(99) });
    expect(outcome(ran)).toStrictEqual(printed(SENT.create, [...TEN, ...TEN, CREATE]));
  });
});

const targetLine = '#7 is not an open lesson of the kit, or this session cannot reach the kit';

describe.concurrent('the target of comment and update', () => {
  test.each(
    [
      { name: 'gives 404', route: { status: 404, body: { message: 'SECRET-BODY' } } },
      { name: 'is closed', route: issue({ state: 'closed' }) },
      { name: 'is a pull request', route: issue({ pull_request: { url: 'u' } }) },
      { name: 'has no label leerpunt', route: issue({ labels: [{ name: 'bug' }] }) },
      { name: 'is of another repository', route: issue({ repository_url: 'https://api.github.com/repos/other/kit' }) },
    ].flatMap((row) => (['comment', 'update'] as const).map((form) => ({ ...row, form }))),
  )('app-lessons/AC-10: $form on a number that $name writes nothing', async ({ route, form }) => {
    const ran = await send(words(form), { routes: { ...routesFor(TITLE), [ISSUE]: route } });
    expect(outcome(ran)).toStrictEqual(stopped(1, targetLine, [ISSUE]));
  });

  test.each([
    ['another signal name', '### Source\n\n- signal: typecheck; the check; SECRET-BODY\n'],
    ['no signal line', '### Source\n\ncheck+kit SECRET-BODY\n'],
  ])('app-lessons/AC-11: update on a lesson with %s writes nothing; comment does', async (_case, body) => {
    const routes = { ...routesFor(TITLE), [ISSUE]: issue({ body }) };
    const updated = await send(words('update'), { routes });
    expect(outcome(updated)).toStrictEqual(stopped(1, '#7 is about another signal; use comment', [ISSUE]));
    expect(outcome(await send(words('comment'), { routes }))).toStrictEqual(printed(SENT.comment, MADE.comment));
  });
});

const KEY: Record<'list' | Form, string> = { list: LIST, create: CREATE, comment: COMMENT, update: PATCH };
const failing = (on: 'list' | Form, status: number) => ({
  ...routesFor(TITLE),
  [KEY[on]]: { status, body: { message: 'SECRET-BODY' } },
});
const made = (on: 'list' | Form) => (on === 'list' ? [LIST_CALL] : MADE[on]);
const formOf = (on: 'list' | Form): Form => (on === 'list' ? 'create' : on);

describe.concurrent('GitHub refuses', () => {
  test.each(
    (['list', 'create', 'comment'] as const).flatMap((on) => [401, 403, 404].map((status) => ({ on, status }))),
  )('app-lessons/AC-12: $status on $on gives the refused line, once', async ({ on, status }) => {
    const ran = await send(words(formOf(on)), { routes: failing(on, status) });
    expect(outcome(ran)).toStrictEqual(stopped(2, refusedBy(status, CALL[on]), made(on)));
  });

  test.each(FORMS.flatMap((on) => [422, 429].map((status) => ({ on, status }))))(
    'app-lessons/AC-12: $status on the write of $on gives the refused line',
    async ({ on, status }) => {
      const ran = await send(words(on), { routes: failing(on, status) });
      expect(outcome(ran)).toStrictEqual(stopped(2, refusedBy(status, CALL[on]), MADE[on]));
    },
  );

  const READ = 'GET repos/{kit}/issues/{n}';
  test.each(
    [
      { name: '401', route: { status: 401, body: { message: 'SECRET-BODY' } }, status: 401 },
      { name: '403', route: { status: 403, body: { message: 'SECRET-BODY' } }, status: 403 },
      { name: '500', route: { status: 500, body: { message: 'SECRET-BODY' } }, status: 500 },
      { name: 'an unreadable answer', route: { raw: 'SECRET-BODY' }, status: 'no answer' },
    ].flatMap((row) => (['comment', 'update'] as const).map((form) => ({ ...row, form }))),
  )('app-lessons/AC-12: $name on the read of issue {n} in $form gives the refused line', async (row) => {
    const ran = await send(words(row.form), { routes: { ...routesFor(TITLE), [ISSUE]: row.route } });
    expect(outcome(ran)).toStrictEqual(stopped(2, refusedBy(row.status, READ), [ISSUE]));
  });

  test.each(FORMS)('app-lessons/AC-12: 500 on the write of %s gives the may-have-arrived line', async (on) => {
    const ran = await send(words(on), { routes: failing(on, 500) });
    expect(outcome(ran)).toStrictEqual(stopped(2, arrivedMaybe(500, CALL[on]), MADE[on]));
  });

  const uncertain = (on: Form, ran: Ran) => {
    expect([ran.status, ran.stdout, calls(ran)]).toStrictEqual([2, '', MADE[on]]);
    expect(ran.stderr.startsWith(`issue:leerpunt: GitHub `)).toBe(true);
    const end = ` on ${CALL[on]}; it may have arrived. Look at the open lessons before you send it again.\n`;
    expect(ran.stderr.endsWith(end), ran.stderr).toBe(true);
    expect(ran.stderr).not.toContain('SECRET-BODY');
  };

  test.each(FORMS)('app-lessons/AC-12: an unreadable answer on the write of %s may have arrived', async (on) => {
    const routes = { ...routesFor(TITLE), [KEY[on]]: { raw: 'SECRET-BODY' } };
    uncertain(on, await send(words(on), { routes }));
  });

  test('app-lessons/AC-12: a PATCH answer that does not show the title may have arrived', async () => {
    const routes = { ...routesFor(TITLE), [PATCH]: { body: { title: 'Lesson: SECRET-BODY' } } };
    uncertain('update', await send(words('update'), { routes }));
  });

  test('app-lessons/AC-12: no answer within 30 seconds on a write may have arrived, without a second try', async () => {
    const routes = { ...routesFor(TITLE), [COMMENT]: { sleepMs: 40_000 } };
    const ran = await send(words('comment'), { routes });
    expect(outcome(ran)).toStrictEqual(stopped(2, arrivedMaybe('no answer', CALL.comment), MADE.comment));
  });

  test('app-lessons/AC-12: without gh the refused line comes with "no answer"', async () => {
    const bin = tempDir();
    const git = systemPath()
      .map((dir) => path.join(dir, 'git'))
      .find((file) => existsSync(file));
    symlinkSync(git ?? '/usr/bin/git', path.join(bin, 'git'));
    symlinkSync(process.execPath, path.join(bin, 'node'));
    const ran = await send(words('create'), { path: bin });
    expect(outcome(ran)).toStrictEqual(stopped(2, refusedBy('no answer', CALL.list)));
  });
});

/** A `gh` and a `git` that leave a mark when they are started. */
function traps(dir: string, mark: string): void {
  for (const program of ['gh', 'git']) {
    write(dir, program, `#!/bin/sh\necho ${program} >> '${mark}'\nexit 1\n`);
    chmodSync(path.join(dir, program), 0o755);
  }
}

describe('the programs that the command starts', () => {
  test.each([
    ['node_modules/.bin first', (root: string) => [path.join(root, 'node_modules/.bin')]],
    ['an empty part', () => ['']],
    ['a dot', () => ['.']],
    ['a relative part', () => ['rel']],
    ['a relative node_modules/.bin', () => ['node_modules/.bin']],
  ])('app-lessons/AC-14: with %s in PATH neither gh nor git from there starts', async (_case, first) => {
    const trapped = copyApp(app);
    const mark = path.join(trapped.base, 'started');
    for (const dir of ['node_modules/.bin', 'rel', '.']) traps(path.join(trapped.root, dir), mark);
    const PATH = [...first(trapped.root), path.join(trapped.base, 'bin'), ...systemPath()].join(':');
    const ran = await sendIn(trapped, words('comment', {}, trapped), { path: PATH });
    const started = existsSync(mark);
    expect({ ...outcome(ran), started }).toStrictEqual({ ...printed(SENT.comment, MADE.comment), started: false });
  });
});

describe.concurrent('a comment that reads as a closing', () => {
  const closing = conceptOf('ownerComment').pairs.flat();

  test('app-lessons/AC-15: the words equal those of ownerComment in both languages', () => {
    expect(closing).toHaveLength(6);
    expect([...CLOSING_WORDS].sort()).toStrictEqual([...closing].sort());
  });

  test.each(closing.flatMap((word) => [word, word.toUpperCase(), `   ${word}`]))(
    'app-lessons/AC-15: a comment that starts with %j is refused without a call',
    async (start) => {
      const ran = await send(words('comment', { body: `${start} the check works now\n` }));
      expect(outcome(ran)).toStrictEqual(stopped(1, CLOSING_LINE));
    },
  );

  test('app-lessons/AC-15: a closing word further on goes out', async () => {
    const ran = await send(words('comment', { body: 'Not outdated: it happened again.\n' }));
    expect(outcome(ran)).toStrictEqual(printed(SENT.comment, MADE.comment));
  });
});

describe('the programs that the command starts, without a folder in PATH', () => {
  test('app-lessons/AC-14: with no folder left PATH is left out, so the folder it runs in is not searched', async () => {
    const trapped = copyApp(app);
    const mark = path.join(trapped.base, 'started');
    for (const dir of ['rel', '.']) traps(path.join(trapped.root, dir), mark);
    // A text that the linter refuses: the command starts `git` and ends before `gh`.
    const args = words('comment', { body: 'See https://example.com/x\n' }, trapped);
    const ran = await sendIn(trapped, args, { path: 'rel:.' });
    const refused = stopped(1, 'not sent; foreign link (body line 1). Write it without them.');
    expect({ ...outcome(ran), started: existsSync(mark) }).toStrictEqual({ ...refused, started: false });
  });

  test.each([{}, { GH_HOST: 'github.example' }])(
    'app-lessons/AC-14: gh gets GH_HOST=github.com, with %o in the session',
    async (env) => {
      const ran = await send(words('comment'), { env });
      expect(ran.hosts).toStrictEqual(['github.com', 'github.com']);
    },
  );
});

interface Sources {
  readonly remote?: string | null;
  readonly pkg?: string;
  readonly app?: string | null;
}

/** A copy of the app with other sources of its name; the defaults are sources that are left out. */
function named({ remote = `https://github.com/${STARTER}.git`, pkg, app: source }: Sources): App {
  const copy = copyApp(app);
  if (remote === null) git(copy.root, ['config', '--unset', 'remote.origin.url']);
  else git(copy.root, ['config', 'remote.origin.url', remote]);
  write(copy.root, 'package.json', pkg ?? JSON.stringify({ name: 'app' }));
  if (source === null) write(copy.root, 'src/shared/app.ts', 'export const APP_NAME = makeName();\n');
  else write(copy.root, 'src/shared/app.ts', appName(source ?? 'App-template'));
  return copy;
}

const say = async (at: App, said: string) => outcome(await sendIn(at, words('comment', { body: `${said}\n` }, at)));
const nameRefused = stopped(1, 'not sent; app name (body line 1). Write it without them.');

describe('the name of the app', () => {
  test.each([
    [
      'the starter and the default values',
      `https://github.com/${STARTER}.git`,
      'The app, app starter, App-template and acme.',
    ],
    ['the kit by name', `https://github.com/${KIT}.git`, 'The app, the kit, App-template and acme.'],
    ['a repository named app', 'https://github.com/acme/app.git', 'The app and App-template of acme.'],
  ])('app-lessons/AC-18: with %s there is no app name', async (_case, remote, said) => {
    expect(await say(named({ remote }), said)).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  test.each([
    ['the repository', { remote: 'https://github.com/acme/night-bakery.git' }, 'NightBakery'],
    ['the owner', { remote: 'git@github.com:studio-noord/app.git' }, 'Studio Noord'],
    ['package.json', { pkg: JSON.stringify({ name: 'bread-oven' }) }, 'BreadOven'],
    ['APP_NAME', { app: 'Bakery Planner' }, 'bakery_planner'],
  ])('app-lessons/AC-17: the name from %s is refused', async (_case, sources: Sources, spelling) => {
    expect(await say(named(sources), `Seen in ${spelling}.`)).toStrictEqual(nameRefused);
  });

  test('app-lessons/AC-18: a remote through a local proxy gives the same names', async () => {
    const proxied = named({ remote: 'http://127.0.0.1:41234/git/studio-noord/night-bakery' });
    expect(await say(proxied, 'Seen in night bakery.')).toStrictEqual(nameRefused);
    expect(await say(proxied, 'Seen at studio noord.')).toStrictEqual(nameRefused);
    expect(await say(proxied, 'Seen on a fresh starter.')).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  test('app-lessons/AC-25: the word app is free for a package named app', async () => {
    expect(await say(named({}), 'The app stops.')).toStrictEqual(printed(SENT.comment, MADE.comment));
  });

  const nameLine = (source: string) =>
    stopped(1, `the name of this app cannot be read from ${source}, so the text cannot be checked`);
  const APP = 'src/shared/app.ts';

  test.each([
    ['no origin', { remote: null }, 'remote.origin.url'],
    ['a package.json that cannot be read', { pkg: '{ not json' }, 'package.json'],
    ['an app.ts without a readable APP_NAME', { app: null }, APP],
    ['an empty APP_NAME', { app: '' }, APP],
    ['an APP_NAME of signs', { app: '-- !!' }, APP],
    ['an APP_NAME of emoji', { app: '\u{1F389}\u{1F680}' }, APP],
    ['an empty package name', { pkg: JSON.stringify({ name: '' }) }, 'package.json'],
    ['a package name of signs behind its scope', { pkg: JSON.stringify({ name: '@acme/---' }) }, 'package.json'],
  ])('app-lessons/AC-18: with %s the name line comes, without a call', async (_case, sources: Sources, source) => {
    expect(await say(named(sources), 'Seen on a fresh starter.')).toStrictEqual(nameLine(source));
  });

  test.each([
    { name: 'a broken link as app.ts', at: APP, source: APP, target: 'nowhere' },
    { name: 'a broken link as package.json', at: 'package.json', source: 'package.json', target: 'nowhere' },
    { name: 'a broken link as the folder of app.ts', at: 'src/shared', source: APP, target: 'nowhere' },
    { name: 'a folder of app.ts that cannot be read', at: 'src/shared', source: APP, target: 'shared' },
    { name: 'a file as the folder of app.ts', at: 'src/shared', source: APP, target: '../package.json' },
  ])('app-lessons/AC-18: with $name the name line comes, without a call', async ({ at, source, target }) => {
    const copy = named({});
    rmSync(path.join(copy.root, at), { recursive: true });
    symlinkSync(target, path.join(copy.root, at));
    expect(await say(copy, 'Seen on a fresh starter.')).toStrictEqual(nameLine(source));
  });

  test('app-lessons/AC-18: a source that is not there names nothing', async () => {
    const copy = named({});
    for (const file of ['src/shared', 'package.json']) rmSync(path.join(copy.root, file), { recursive: true });
    expect(await say(copy, 'Seen on a fresh starter.')).toStrictEqual(printed(SENT.comment, MADE.comment));
  });
});
