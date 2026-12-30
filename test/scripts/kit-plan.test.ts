// Spec kit-update, "Which files": planUpdate() on trees in memory. Every case compares the whole plan.
import { describe, expect, test } from 'vitest';
import { planUpdate } from '../../scripts/kit/kit-plan.mjs';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import { base, generated, kit, seed, shared } from './kit-plan-fixture.ts';

const NOTE = 'docs/kit-note.md';
const ROLES = 'src/shared/roles.ts';
const with_ = (files: kp.Files): kp.Files => ({ ...base(), ...files });

function is(at: kp.Scene, expected: kp.Expected): void {
  expect(kp.seen(at)).toStrictEqual(kp.planned(at, expected));
}

describe('a file of the kit', () => {
  test('kit-update/AC-1: changed by the kit and not by the app, it is written with the mode and id of the new release', () => {
    const at = kp.scene({ next: with_({ [NOTE]: kit('second\n') }) });

    is(at, { writes: [[NOTE, 'replaced']] });
  });

  test('kit-update/AC-2: edited by the app and not changed by the kit, it is a block edited', () => {
    const at = kp.scene({ app: { [NOTE]: 'mine\n' } });

    is(at, { blocks: [kp.edited(NOTE)] });
  });

  test.each([
    ['changed', with_({ [NOTE]: kit('second\n') }), {}],
    ['dropped', fx.without(base(), NOTE), {}],
  ])('kit-update/AC-3: edited by the app and %s by the kit, it is a block edited', (_name, next) => {
    const at = kp.scene({ next, app: { [NOTE]: 'mine\n' } });

    is(at, { blocks: [kp.edited(NOTE)] });
  });

  test.each([
    ['left as it was', base()],
    ['changed', with_({ [NOTE]: kit('second\n') })],
  ])('kit-update/AC-4: removed by the app and %s by the kit, it is a block edited', (_name, next) => {
    const at = kp.scene({ next, app: { [NOTE]: undefined } });

    is(at, { blocks: [kp.edited(NOTE)] });
  });

  test('kit-update/AC-4: removed by the app and dropped by the kit, there is nothing to do', () => {
    const at = kp.scene({ next: fx.without(base(), NOTE), app: { [NOTE]: undefined } });

    is(at, {});
  });

  test.each(['src/core/web/thing.ts', '.github/workflows/old.yml'])(
    'kit-update/AC-5: the unchanged %s that the new release drops is deleted',
    (file) => {
      const old = with_({ '.github/workflows/old.yml': kit(kp.workflow('true')) });
      const at = kp.scene({ old, next: fx.without(old, file) });

      is(at, { deletes: [file] });
    },
  );

  test('kit-update/AC-6: under another name, the old one is deleted and the new one added', () => {
    const next = { ...fx.without(base(), NOTE), 'docs/kit-notes.md': kit('note of the kit\n') };
    const at = kp.scene({ next });

    is(at, { deletes: [NOTE], writes: [['docs/kit-notes.md', 'added']] });
  });

  const run = 'scripts/runner.sh';
  const plain = with_({ [run]: kit('#!/bin/sh\n') });
  const executable = with_({ [run]: { cls: 'kit', text: '#!/bin/sh\n', exec: true } });

  test.each(
    kp.titled([
      ['gets', plain, executable, '100755'],
      ['loses', executable, plain, '100644'],
    ]),
  )(
    'kit-update/AC-7: a file that %s its executable bit in the kit is written with that mode',
    (_name, [, old, next, mode]) => {
      const at = kp.scene({ old, next });

      is(at, { writes: [[run, 'replaced']] });
      expect(at.plan.actions.find((action) => action.path === run)).toMatchObject({ do: 'write', mode });
    },
  );

  test.each([
    ['gave', plain, { text: '#!/bin/sh\n', exec: true } as const],
    ['took', executable, '#!/bin/sh\n'],
  ])('kit-update/AC-7: an executable bit that the app %s is a block edited', (_name, both, entry) => {
    const at = kp.scene({ old: both, next: both, app: { [run]: entry } });

    is(at, { blocks: [kp.edited(run)] });
  });

  test.each(
    kp.titled([
      ['a changed kit file', base(), with_({ [NOTE]: kit('second\n') }), { [NOTE]: 'second\n' }],
      ['a new file', base(), with_({ 'docs/new.md': kit('new\n') }), { 'docs/new.md': 'new\n' }],
      [
        'a seed file that becomes kit',
        with_({ 'alpha.txt': seed('one\n') }),
        with_({ 'alpha.txt': kit('two\n') }),
        { 'alpha.txt': 'two\n' },
      ],
    ]),
  )('kit-update/AC-8: %s that the app already has as the new release is left alone', (_name, [, old, next, app]) => {
    const at = kp.scene({ old, next, app });

    is(at, {});
  });
});

describe('a seed file', () => {
  const file = 'src/web/lib/helper.ts';
  const moved = 'src/web/lib/helper-two.ts';
  const old = with_({ [file]: seed('one\n') });
  type Added = [string, 'added'][];
  const changes: [string, kp.Files, Added][] = [
    ['changed', with_({ [file]: seed('two\n') }), []],
    ['deleted', base(), []],
    ['renamed', with_({ [moved]: seed('one\n') }), [[moved, 'added']]],
  ];
  const states: [string, kp.Changes][] = [
    ['left alone', {}],
    ['edited', { [file]: 'mine\n' }],
    ['removed', { [file]: undefined }],
  ];
  const cases = changes.flatMap(([did, next, writes]) =>
    states.map(([state, app]) => [did, state, { next, writes, app }] as const),
  );

  test.each(cases)(
    'kit-update/AC-9: %s by the kit and %s by the app, it stays and seeds names it',
    (_did, _state, { next, writes, app }) => {
      const at = kp.scene({ old, next, app });

      is(at, { seeds: [file], writes });
    },
  );
});

describe('a new file', () => {
  test.each([
    ['kit', 'docs/new.md', kit('new\n')],
    ['seed', 'src/shared/new.ts', seed('new\n')],
    ['shared', 'osv-scanner.toml', shared(kp.OSV)],
  ])('kit-update/AC-10: a %s file on a free path is added', (_name, file, added) => {
    const old = fx.without(base(), file);
    const at = kp.scene({ old, next: { ...old, [file]: added } });

    is(at, { writes: [[file, 'added']] });
  });

  test.each([
    ['kit', 'docs/new.md', kit('new\n')],
    ['seed', 'src/shared/new.ts', seed('new\n')],
  ])('kit-update/AC-11: a %s file where the app has other content is a block taken', (_name, file, added) => {
    const at = kp.scene({ next: with_({ [file]: added }), app: { [file]: 'mine\n' } });

    is(at, { blocks: [kp.taken(file)] });
  });

  test('kit-update/AC-11: a new generated file where the app has another entry is a block taken', () => {
    const file = 'src/web/routeTree.gen.ts';
    const of = 'src/web/RouteTree.gen.ts';
    const at = kp.scene({ old: fx.without(base(), file), app: { [of]: 'mine\n' } });

    is(at, { blocks: [kp.taken(file, of)] });
  });

  const date = 'src/web/lib/Date.ts';
  const sub = fx.fakeCommit('sub');

  test.each([
    ['another file in other capitals', 'src/web/lib/date.ts', 'mine\n'],
    ['the only entry of a folder in other capitals', 'src/web/Lib/other.ts', 'mine\n'],
    ['a file where the kit needs a folder', 'src/web/lib', 'mine\n'],
    ['a symlink where the kit needs a folder', 'src/web/lib', { link: 'elsewhere' }],
    ['a submodule where the kit needs a folder', 'src/web/lib', { gitlink: sub }],
    ['a folder where the kit needs a file', 'src/web/lib/Date.ts/inside.ts', 'mine\n'],
    ['a symlink on the path itself', date, { link: 'elsewhere' }],
  ])('kit-update/AC-12: %s makes the path taken', (_name, of, entry) => {
    const at = kp.scene({ next: with_({ [date]: kit('date\n') }), app: { [of]: entry } });

    is(at, { blocks: [kp.taken(date, of)] });
  });

  test('kit-update/AC-12: a name that differs only in its Unicode form makes the path taken', () => {
    const file = 'src/web/lib/caf\u00e9.ts';
    const at = kp.scene({
      next: with_({ [file]: kit('new\n') }),
      app: { 'src/web/lib/cafe\u0301.ts': 'mine\n' },
    });

    is(at, {
      blocks: [
        {
          path: file,
          why: 'taken',
          line: 'src/web/lib/caf\\u{e9}.ts: the kit adds this file, and this app has src/web/lib/cafe\\u{301}.ts there. Rename yours first.',
        },
      ],
    });
  });

  test('kit-update/AC-13: a kit file that becomes a folder is deleted and the new one added', () => {
    const old = with_({ 'rails/a': kit('a\n') });
    const at = kp.scene({ old, next: with_({ 'rails/a/b.mjs': kit('b\n') }) });

    is(at, { deletes: ['rails/a'], writes: [['rails/a/b.mjs', 'added']] });
  });
});

describe('a migration of the kit', () => {
  const file = 'db/migrations/20260101_kit.sql';
  const renamed = 'db/migrations/20260101_kit_renamed.sql';
  const old = with_({ [file]: kit('select 1;\n') });
  const changed = with_({ [file]: kit('select 2;\n') });
  const gone = base();
  const moved = with_({ [renamed]: kit('select 1;\n') });
  const added: [string, 'added'][] = [[renamed, 'added']];
  const edit = { [file]: 'select 3;\n' };
  const cases: [string, string, kp.Files, kp.Changes, [string, 'added'][]][] = [
    ['changed', 'unchanged', changed, {}, []],
    ['changed', 'edited', changed, edit, []],
    ['changed', 'already as the new release', changed, { [file]: 'select 2;\n' }, []],
    ['deleted', 'unchanged', gone, {}, []],
    ['deleted', 'edited', gone, edit, []],
    ['deleted', 'already as the new release', gone, { [file]: undefined }, []],
    ['renamed', 'unchanged', moved, {}, added],
    ['renamed', 'edited', moved, edit, added],
    ['renamed', 'already as the new release', moved, { [file]: undefined, [renamed]: 'select 1;\n' }, []],
  ];

  test.each(kp.titled2(cases))(
    'kit-update/AC-14: %s by the new release and %s in the app, it is a block migration',
    (_did, _state, [, , next, app, writes]) => {
      const at = kp.scene({ old, next, app });
      // The migration folder is an input of the schema: only an action there asks for the two schema files.
      const schema = writes.length > 0;

      is(at, { blocks: [kp.migration(file)], writes, schema });
    },
  );

  test('kit-update/AC-15: a new one that is older than one of the app is added', () => {
    const early = 'db/migrations/20260102_kit.sql';
    const at = kp.scene({
      next: with_({ [early]: kit('select 1;\n') }),
      app: { 'db/migrations/20260301_app.sql': 'select 2;\n' },
    });

    is(at, { writes: [[early, 'added']], schema: true });
  });
});

describe('a file that changes class', () => {
  const file = 'alpha.txt';
  const seeded = with_({ [file]: seed('one\n') });
  const ofKit = with_({ [file]: kit('two\n') });

  test.each([
    ['has its birth hash of an earlier release', { [file]: 'birth\n' }, { [file]: kp.valueOf('birth\n') }],
    ['is as the old release, with another birth hash', {}, { [file]: kp.valueOf('birth\n') }],
    ['was removed by the app', { [file]: undefined }, {}],
  ])('kit-update/AC-16: a seed file that becomes kit and %s is taken over', (_name, app, born) => {
    const at = kp.scene({ old: seeded, next: ofKit, app, born });

    is(at, { writes: [[file, 'taken over']] });
  });

  test.each([
    ['its content', 'mine\n'],
    ['only its executable bit', { text: 'one\n', exec: true } as const],
  ])('kit-update/AC-17: a seed file that becomes kit, with %s changed, is a block taken over', (_name, entry) => {
    const at = kp.scene({ old: seeded, next: ofKit, app: { [file]: entry } });

    is(at, { blocks: [kp.takenOver(file)] });
  });

  const freed = with_({ [file]: kit('one\n') });

  test('kit-update/AC-18: an unchanged kit file that becomes seed is written, with its new birth hash on the card', () => {
    const at = kp.scene({ old: freed, next: with_({ [file]: seed('two\n') }) });

    is(at, { writes: [[file, 'now yours']] });
    const card = at.plan.actions.find((action) => action.path === fx.CARD);
    const text = card?.do === 'text' ? card.text : '{}';
    expect(fx.parseCard(text).seedFiles).toStrictEqual({
      [file]: kp.valueOf('two\n'),
      [ROLES]: kp.valueOf('roles\n'),
    });
    expect(Object.keys(fx.parseCard(text).kitFiles)).not.toContain(file);
  });

  test('kit-update/AC-19: an edited kit file that becomes seed is a block edited', () => {
    const at = kp.scene({ old: freed, next: with_({ [file]: seed('two\n') }), app: { [file]: 'mine\n' } });

    is(at, { blocks: [kp.edited(file)] });
  });

  const osv = 'osv-scanner.toml';
  const second = kp.OSV.replace('A reason of the kit.', 'A second reason.');
  const classes = [
    ['kit', 'shared', kit(kp.OSV), shared(second)],
    ['shared', 'kit', shared(kp.OSV), kit(second)],
    ['seed', 'shared', seed(kp.OSV), shared(second)],
    ['shared', 'seed', shared(kp.OSV), seed(second)],
  ] as const;

  test.each(kp.titled2(classes))(
    'kit-update/AC-20: a file that goes from %s to %s and is as given is written',
    (_from, _to, [, , was, becomes]) => {
      const at = kp.scene({ old: with_({ [osv]: was }), next: with_({ [osv]: becomes }) });

      is(at, { writes: [[osv, 'replaced']] });
    },
  );

  const own = `${kp.OSV}\n# ours\n`;

  test.each(kp.titled2(classes))(
    'kit-update/AC-21: from %s to %s with an own change, it is a block',
    (from, to, row) => {
      const [, , was, becomes] = row;
      const at = kp.scene({ old: with_({ [osv]: was }), next: with_({ [osv]: becomes }), app: { [osv]: own } });

      is(at, { blocks: [from === 'kit' ? kp.edited(osv) : kp.otherClass(osv, from, to)] });
    },
  );

  test('kit-update/AC-21: a shared file that the new release drops, with an own change, is a block other class', () => {
    const at = kp.scene({ next: fx.without(base(), osv), app: { [osv]: own } });

    is(at, { blocks: [kp.otherClass(osv, 'shared', 'gone')] });
  });
});

describe('generated files', () => {
  const file = 'db/schema.snapshot.sql';
  const app = { [file]: '-- of the app\n' };

  test.each([
    ['stays generated', with_({ [file]: generated('-- second\n') }), {}],
    ['becomes seed', with_({ [file]: seed('-- second\n') }), {}],
    ['becomes kit', with_({ [file]: kit('-- second\n') }), { writes: [[file, 'replaced'] as const] }],
    ['is dropped', fx.without(base(), file), { deletes: [file] }],
  ])('kit-update/AC-22: one that differs in all three trees and %s', (_name, next, expected) => {
    const at = kp.scene({ next, app });

    is(at, expected);
  });

  test('kit-update/AC-22: one that becomes seed and that the app no longer has is written', () => {
    const at = kp.scene({ next: with_({ [file]: seed('-- second\n') }), app: { [file]: undefined } });

    is(at, { writes: [[file, 'replaced']] });
  });

  const core = fx.CORE_SCHEMA;
  const next = with_({ [core]: generated('core schema, second\n') });

  test('kit-update/AC-23: the core schema that the app left alone is replaced', () => {
    is(kp.scene({ next }), { writes: [[core, 'replaced']] });
  });

  test.each([
    ['changed', next],
    ['left alone', base()],
  ])('kit-update/AC-23: the core schema that the app edited and the kit %s is a block edited', (_name, to) => {
    is(kp.scene({ next: to, app: { [core]: 'mine\n' } }), { blocks: [kp.edited(core)] });
  });
});

describe('own files that check:kit of the new release refuses', () => {
  const hides = (file: string, tool: string) =>
    kp.checkKit(
      file,
      `hides a setting of the kit from ${tool}. Take it out; does the kit lack something, report it as a kit lesson.`,
    );

  test.each([
    ['src/web/eslint.config.js', hides('src/web/eslint.config.js', 'ESLint')],
    ['src/core/own.ts', kp.checkKit('src/core/own.ts', 'is not from the kit, and src/core/ holds only kit files')],
  ])('kit-update/AC-24: an own %s is a block with its line', (file, block) => {
    is(kp.scene({ app: { [file]: 'export default [];\n' } }), { blocks: [block] });
  });

  test('kit-update/AC-24: a seed tsconfig.json that the new release no longer has is a block with its line', () => {
    const file = 'src/web/tsconfig.json';
    const at = kp.scene({ old: with_({ [file]: seed('{}\n') }) });

    is(at, { blocks: [hides(file, 'the lint rules that need types')], seeds: [file] });
  });
});

/** One case of every `why` of a block, beside files that the update does change. */
function everyBlock(): kp.Scene {
  const migration = 'db/migrations/20260101_kit.sql';
  const old = with_({
    [migration]: kit('select 1;\n'),
    'alpha.txt': seed('one\n'),
    'osv-scanner.toml': shared(kp.OSV),
    'docs/dropped.md': kit('dropped\n'),
    'docs/changed.md': kit('one\n'),
  });
  const next = {
    ...fx.without(old, 'docs/dropped.md'),
    [migration]: kit('select 2;\n'),
    'alpha.txt': kit('two\n'),
    'docs/added.md': kit('added\n'),
    'docs/changed.md': kit('two\n'),
    'docs/new.md': kit('new\n'),
    'osv-scanner.toml': seed(kp.OSV.replace('A reason of the kit.', 'A second reason.')),
    'package.json': shared(fx.plain({ ...kp.PACKAGE, description: 'The kit.' })),
  };
  const app = {
    [NOTE]: 'mine\n',
    'docs/new.md': 'mine\n',
    'alpha.txt': 'mine\n',
    'osv-scanner.toml': `${kp.OSV}\n# ours\n`,
    'package.json': fx.plain({ ...kp.PACKAGE, description: 'Mine.' }),
    'src/core/own.ts': 'mine\n',
    '.claude/hooks/own.mjs': 'mine\n',
  };
  return kp.scene({ old, next, app });
}

describe('a plan with blocks', () => {
  test('kit-update/AC-25: every block once and in order, and still every action on the other files', () => {
    is(everyBlock(), {
      blocks: [
        kp.checkKit('.claude/hooks/own.mjs', 'is not from the kit, and .claude/hooks/ holds only kit files'),
        kp.takenOver('alpha.txt'),
        kp.migration('db/migrations/20260101_kit.sql'),
        kp.edited(NOTE),
        kp.taken('docs/new.md'),
        kp.otherClass('osv-scanner.toml', 'shared', 'seed'),
        kp.both('description'),
        kp.checkKit('src/core/own.ts', 'is not from the kit, and src/core/ holds only kit files'),
      ],
      writes: [
        ['docs/added.md', 'added'],
        ['docs/changed.md', 'replaced'],
      ],
      deletes: ['docs/dropped.md'],
    });
  });

  test('kit-update/AC-25: the notes are in the order of their paths, whatever they are about', () => {
    const rows = [...kp.KIT_ROWS, kp.checkRow('own:check')];
    const ruleset = kp.ruleset([...rows, kp.checkRow('check:new')]);
    const dependencies = fx.without<string>(kp.PACKAGE.dependencies, 'kit-ten');
    const merged = fx.plain({ ...kp.PACKAGE, dependencies });
    const adoption = '.kit/adopted-extensions.json';
    const at = kp.scene({
      next: with_({
        '.github/ruleset.json': shared(ruleset),
        'package.json': shared(merged),
        [adoption]: kit(kp.adopted('reviewer')),
      }),
      app: { '.github/ruleset.json': kp.ruleset(rows), 'docs/app-skills/reviewer.md': 'mine\n' },
    });

    is(at, {
      writes: [[adoption, 'replaced']],
      texts: [
        ['.github/ruleset.json', ruleset],
        ['package.json', merged],
      ],
      notes: [
        kp.note('.github/ruleset.json', 'your own own:check goes: the kit has it now.'),
        kp.note('docs/app-skills/reviewer.md', 'the kit took over an addition to reviewer. Look whether yours can go.'),
        kp.note(
          'package.json',
          'kit-ten 0.1.0 goes: the kit no longer has it. Add it again when your own code uses it.',
        ),
      ],
    });
  });

  test('kit-update/AC-26: deeply frozen trees give the same plan twice, with its action, block and note', () => {
    const old = kp.release(kp.OLD, base());
    const next = kp.release(
      kp.NEW,
      with_({ [NOTE]: kit('second\n'), '.kit/adopted-extensions.json': kit(kp.adopted('reviewer')) }),
    );
    const app = kp.appTree(
      old,
      { 'src/core/web/thing.ts': 'mine\n', 'docs/app-skills/reviewer.md': 'mine\n' },
      old.card,
    );
    const input = frozen({ old, next, app, mainCard: old.card });

    const first = planUpdate(input);
    const second = planUpdate(input);

    expect(second).toStrictEqual(first);
    for (const plan of [first, second]) {
      is(
        { plan, old, next, mainCard: old.card },
        {
          writes: [
            ['.kit/adopted-extensions.json', 'replaced'],
            [NOTE, 'replaced'],
          ],
          blocks: [kp.edited('src/core/web/thing.ts')],
          notes: [
            kp.note(
              'docs/app-skills/reviewer.md',
              'the kit took over an addition to reviewer. Look whether yours can go.',
            ),
          ],
        },
      );
    }
  });
});

/** Freezes every object; a frozen Map still takes `set`, so its mutators throw. */
function frozen<T>(value: T): T {
  if (value instanceof Map) {
    const refuse = () => {
      throw new Error('the input of the plan is changed');
    };
    for (const entry of value.values()) frozen(entry);
    Object.assign(value, { set: refuse, delete: refuse, clear: refuse });
  } else if (typeof value === 'object' && value !== null) {
    for (const entry of Object.values(value)) frozen(entry);
  }
  return typeof value === 'object' && value !== null ? Object.freeze(value) : value;
}

describe('an addition that the kit took over', () => {
  const file = '.kit/adopted-extensions.json';
  const skill = (name: string) => `docs/app-skills/${name}.md`;
  const told = (name: string) =>
    kp.note(skill(name), `the kit took over an addition to ${name}. Look whether yours can go.`);

  /** `developer` is always newly adopted and in the app: the note that must be there beside the case. */
  function adoption(before: readonly string[], after: readonly string[], app: readonly string[]) {
    return kp.scene({
      old: with_({ [file]: kit(kp.adopted(...before)) }),
      next: with_({ [file]: kit(kp.adopted(...after, 'developer')) }),
      app: Object.fromEntries([...app, 'developer'].map((name) => [skill(name), 'mine\n'])),
    });
  }

  test.each(
    kp.titled([
      [
        'only the new release has it and the app has the file',
        [],
        ['reviewer'],
        ['reviewer'],
        ['developer', 'reviewer'],
      ],
      ['the app has no such file', [], ['reviewer'], [], ['developer']],
      ['the old release had it too', ['reviewer'], ['reviewer'], ['reviewer'], ['developer']],
    ]),
  )('kit-update/AC-27: %s', (_name, [, before, after, app, names]) => {
    const at = adoption(before, after, app);

    is(at, { writes: [[file, 'replaced']], notes: names.map(told) });
  });
});

describe('an addition that the kit took over again', () => {
  test('kit-update/AC-27: the same name with another hash is a new adoption', () => {
    const file = '.kit/adopted-extensions.json';
    const list = (hash: string) => kit(fx.cardJson({ adopted: [{ name: 'reviewer', sha256: kp.valueOf(hash) }] }));
    const at = kp.scene({
      old: with_({ [file]: list('first') }),
      next: with_({ [file]: list('second') }),
      app: { 'docs/app-skills/reviewer.md': 'mine\n' },
    });
    const line = 'the kit took over an addition to reviewer. Look whether yours can go.';

    is(at, { writes: [[file, 'replaced']], notes: [kp.note('docs/app-skills/reviewer.md', line)] });
  });
});

const skillFile = (name: string) => `.claude/skills/${name}/SKILL.md`;
const agentFile = (name: string) => `.claude/agents/${name}.md`;
const extension = (name: string) => `docs/app-skills/${name}.md`;
const gone = (name: string) =>
  kp.note(
    extension(name),
    `the kit no longer has ${name}, so nothing reads this file any more. "When updating" says what took its place; move what still counts to it.`,
  );

/** A release with these kit files before and after, and an app with an extension per name. */
function renamed(before: readonly string[], after: readonly string[], names: readonly string[]): kp.Scene {
  const files = (paths: readonly string[]) => with_(Object.fromEntries(paths.map((file) => [file, kit('text\n')])));
  return kp.scene({
    old: files(before),
    next: files(after),
    app: {
      ...Object.fromEntries(before.map((file) => [file, 'text\n'])),
      ...Object.fromEntries(names.map((name) => [extension(name), 'mine\n'])),
    },
  });
}

describe('an extension of a skill or agent that the kit no longer has', () => {
  test('design-skill/AC-11: one note per file for a skill and an agent that are gone, and nothing else for it', () => {
    const before = [skillFile('old-skill'), agentFile('old-agent')];
    const at = renamed(before, [skillFile('new-skill')], ['old-skill', 'old-agent']);

    is(at, {
      deletes: before,
      writes: [[skillFile('new-skill'), 'added']],
      notes: [gone('old-agent'), gone('old-skill')],
    });
  });

  // Beside each case the skill `dropped`, gone and with an extension: the same plan does give that note.
  test.each(
    kp.titled([
      ['the app has no extension', [skillFile('quiet')], [], []],
      ['the skill is still in the new release', [skillFile('quiet')], [skillFile('quiet')], ['quiet']],
      ['the skill became an agent of that name', [skillFile('quiet')], [agentFile('quiet')], ['quiet']],
      ['the agent became a skill of that name', [agentFile('quiet')], [skillFile('quiet')], ['quiet']],
      ['neither release has the name', [], [], ['quiet']],
      [
        'only a sheet of a skill is gone',
        [skillFile('quiet'), '.claude/skills/quiet/sheet.md'],
        [skillFile('quiet')],
        ['quiet'],
      ],
    ]),
  )('design-skill/AC-12: no note when %s', (_name, [, before, after, names]) => {
    const old = [skillFile('dropped'), ...before];
    const at = renamed(old, after, ['dropped', ...names]);

    expect(kp.grouped(at.plan.notes)).toStrictEqual([gone('dropped')]);
    expect(at.plan.blocks).toStrictEqual([]);
  });
});

describe('what has to be made again', () => {
  test.each(['docs/kit-note.md', 'scripts/database.mjs', 'scripts/db-introspect.md', 'db/tests/kit.sql'])(
    'kit-update/AC-28: with only %s changed, the lockfile and the route tree are named',
    (file) => {
      const old = with_({ [file]: kit('one\n') });
      const at = kp.scene({ old, next: { ...old, [file]: kit('two\n') } });

      is(at, { writes: [[file, 'replaced']] });
    },
  );

  test('kit-update/AC-28: a new migration also names the two schema files', () => {
    const file = 'db/migrations/20260101_kit.sql';
    const at = kp.scene({ next: with_({ [file]: kit('select 1;\n') }) });

    is(at, { writes: [[file, 'added']], schema: true });
  });

  test.each(['db/init/roles.sql', 'scripts/db/migrate.mjs', 'scripts/db-introspect.mjs'])(
    'kit-update/AC-28: a changed %s also names the two schema files',
    (file) => {
      const old = with_({ [file]: kit('one\n') });
      const at = kp.scene({ old, next: { ...old, [file]: kit('two\n') } });

      is(at, { writes: [[file, 'replaced']], schema: true });
    },
  );

  test.each(['db/schema.snapshot.sql', 'src/api/db/schema.ts'])(
    'kit-update/AC-28: a new %s also names the two schema files',
    (file) => {
      const at = kp.scene({ old: fx.without(base(), file) });

      is(at, { schema: true });
    },
  );

  test.each(['db/schema.snapshot.sql', 'src/api/db/schema.ts'])(
    'kit-update/AC-28: a %s that becomes generated also names the two schema files',
    (file) => {
      const at = kp.scene({ old: with_({ [file]: seed('one\n') }) });

      is(at, { schema: true });
    },
  );
});

describe('a path that is not free for a file that the app no longer has', () => {
  const kitTarget = 'src/web/lib/Date.ts';
  // A shared file is one of the four: kit-merged.mjs has no rule for another one. The workflow leaves `.github/`.
  const sharedTarget = '.github/ruleset.json';
  const bare = () => fx.without(base(), '.github/workflows/kit.yml');

  const rows = [
    ['kit', 'src/web/lib/date.ts in other capitals', kitTarget, kit('two\n'), 'src/web/lib/date.ts', 'mine\n'],
    ['kit', 'a file src/web/lib', kitTarget, kit('two\n'), 'src/web/lib', 'mine\n'],
    ['kit', 'a symlink src/web/lib', kitTarget, kit('two\n'), 'src/web/lib', { link: 'elsewhere' }],
    [
      'shared',
      '.github/Ruleset.json in other capitals',
      sharedTarget,
      shared(kp.RULESET),
      '.github/Ruleset.json',
      'm\n',
    ],
    ['shared', 'a file .github', sharedTarget, shared(kp.RULESET), '.github', 'mine\n'],
    ['shared', 'a symlink .github', sharedTarget, shared(kp.RULESET), '.github', { link: 'elsewhere' }],
  ] as const;

  test.each(kp.titled2(rows))(
    'kit-update/AC-76: a removed seed file that becomes %s, with %s, is a block taken',
    (_cls, _has, [, , file, becomes, of, entry]) => {
      const old = { ...bare(), [file]: seed('one\n') };
      const at = kp.scene({ old, next: { ...bare(), [file]: becomes }, app: { [file]: undefined, [of]: entry } });

      is(at, { blocks: [kp.taken(file, of)] });
    },
  );
});

describe('a file that becomes generated', () => {
  const tree = 'src/web/routeTree.gen.ts';
  const forms = [
    ['kit', kit('one\n')],
    ['seed', seed('one\n')],
    ['shared', shared('one\n')],
  ] as const;

  test.each(forms)(
    'kit-update/AC-77: the route tree that was %s is not written and is named with its command',
    (_c, was) => {
      const at = kp.scene({ old: with_({ [tree]: was }) });

      is(at, {});
    },
  );

  test.each(forms)('kit-update/AC-77: the route tree that was %s, with an own change, is a block', (from, was) => {
    const at = kp.scene({ old: with_({ [tree]: was }), app: { [tree]: 'mine\n' } });

    is(at, { blocks: [from === 'kit' ? kp.edited(tree) : kp.otherClass(tree, from, 'generated')] });
  });

  const schema = 'src/api/db/schema.ts';

  test.each([
    ['is new', fx.without(base(), schema)],
    ['was a seed file', with_({ [schema]: seed('one\n') })],
  ])('kit-update/AC-77: the schema of the app that %s is not written and is named with its command', (_name, old) => {
    const at = kp.scene({ old });

    is(at, { schema: true });
  });
});

describe('the order of the actions', () => {
  test('kit-update/AC-78: a folder that becomes a file and a changed capital give every delete before every write', () => {
    const old = with_({ 'rails/a/b.mjs': kit('b\n'), 'rails/Rule.mjs': kit('rule\n') });
    const at = kp.scene({ old, next: with_({ 'rails/a': kit('a\n'), 'rails/rule.mjs': kit('rule\n') }) });

    expect(at.plan.blocks).toStrictEqual([]);
    expect(at.plan.actions.map((action) => [action.do, action.path])).toStrictEqual([
      ['delete', 'rails/Rule.mjs'],
      ['delete', 'rails/a/b.mjs'],
      ['write', '.kit/classes.json'],
      ['text', '.kit/owned.json'],
      ['write', 'rails/a'],
      ['write', 'rails/rule.mjs'],
    ]);
  });
});

describe('a delete that a Mac reads as more', () => {
  const dropped = 'docs/dropped.md';
  const old = with_({ [dropped]: kit('dropped\n') });
  const drops = (file: string, of: string, line = `${file}: the kit drops this file, and this app also has ${of}`) => ({
    path: file,
    why: 'taken' as const,
    line: `${line}, which a Mac reads as the same file. Rename yours first.`,
  });

  test.each([
    { where: 'in the file name', of: 'docs/Dropped.md' },
    { where: 'in a folder', of: 'Docs/dropped.md' },
  ])('kit-update-apply/AC-20: a file of the app that differs in capitals $where is a block taken', ({ of }) => {
    const at = kp.scene({ old, next: base(), app: { [of]: 'mine\n' } });

    is(at, { blocks: [drops(dropped, of)] });
  });

  test('kit-update-apply/AC-20: a name that differs in its Unicode form is read as the same file too', () => {
    const file = 'docs/caf\u00e9.md';
    const at = kp.scene({
      old: with_({ [file]: kit('dropped\n') }),
      next: base(),
      app: { 'docs/cafe\u0301.md': 'mine\n' },
    });
    const line = 'docs/caf\\u{e9}.md: the kit drops this file, and this app also has docs/cafe\\u{301}.md';

    is(at, { blocks: [drops(file, '', line)] });
  });

  test('kit-update-apply/AC-20: a changed capital of a file of the kit itself (kit-update/AC-78) is a delete, no block', () => {
    const both = with_({ 'rails/Rule.mjs': kit('rule\n'), 'rails/rule.mjs': kit('rule\n') });
    const at = kp.scene({ old: both, next: with_({ 'rails/rule.mjs': kit('rule\n') }) });

    is(at, { deletes: ['rails/Rule.mjs'] });
  });

  test('kit-update-apply/AC-20: without such a file the delete is an action', () => {
    const at = kp.scene({ old, next: base(), app: { 'docs/own.md': 'mine\n' } });

    is(at, { deletes: [dropped] });
  });
});

test('kit-update-apply/AC-21: new schema files are named behind the lock file and the route tree', () => {
  const at = kp.scene({ old: fx.without(base(), 'db/schema.snapshot.sql') });

  expect(at.plan.generated.map((one) => one.files)).toStrictEqual([
    ['pnpm-lock.yaml'],
    ['src/web/routeTree.gen.ts'],
    ['db/schema.snapshot.sql', 'src/api/db/schema.ts'],
  ]);
});
