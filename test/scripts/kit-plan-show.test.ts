// Spec kit-update, "What is printed": kit-plan-show.mjs as a launcher starts it, on a repository of an app and one with
// both releases. The expected texts are typed from the spec, "The messages".
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

const PACKAGE_FILE = 'package.json';
const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const OSV_FILE = 'osv-scanner.toml';
const withPackage = (changes: Partial<typeof kp.PACKAGE> & Record<string, unknown>): string =>
  fx.plain({ ...kp.PACKAGE, ...changes });

interface Scene {
  dir: string;
  app: string;
  releases: string;
  from: string;
  to: string;
  main: string;
}

interface Setup {
  old?: kp.Files;
  releases?: Readonly<Record<string, ku.Published>>;
  next?: ku.Published;
  /** What `origin/main` has over the release it was born from. */
  main?: kp.Entries;
  /** Branches from `origin/main`, or from the birth commit for the one named `behind`. */
  heads?: Readonly<Record<string, kp.Entries>>;
}

/** The app as a bare repository, the releases as another, and the update code on disk. */
function scene({ old = ku.files(), next, releases = {}, main = {}, heads = {} }: Setup): Scene {
  const dir = fx.temporary();
  const born = ku.published(kp.OLD, old);
  const app = ku.bare(path.join(dir, 'app.git'));
  const ofMain = { ...born.entries, ...main };
  ku.importCommits(app, [
    { ref: 'refs/heads/birth', entries: born.entries },
    { ref: fx.MAIN, from: 'refs/heads/birth', entries: ofMain },
    ...Object.entries(heads).map(([name, changes]) => ({
      ref: `refs/heads/${name}`,
      from: name === 'behind' ? 'refs/heads/birth' : fx.MAIN,
      entries: { ...(name === 'behind' ? born.entries : ofMain), ...changes },
    })),
  ]);
  const released = ku.bare(path.join(dir, 'releases.git'));
  const others = Object.entries({ new: next ?? ku.published(kp.NEW), ...releases });
  ku.importCommits(released, [
    { ref: 'refs/releases/old', entries: born.entries },
    ...others.map(([name, one]) => ({
      ref: `refs/releases/${name}`,
      from: 'refs/releases/old',
      entries: one.entries,
    })),
  ]);
  cpSync(ku.SCRIPTS, path.join(dir, 'scripts/kit'), { recursive: true });
  return {
    dir,
    app,
    releases: released,
    from: ku.revision(released, 'refs/releases/old'),
    to: ku.revision(released, 'refs/releases/new'),
    main: ku.revision(app, fx.MAIN),
  };
}

/** The call of the contract between releases. */
function call(at: Scene, args: readonly string[], folders = '/usr/bin:/bin') {
  const run = spawnSync(process.execPath, [path.join(at.dir, 'scripts/kit/kit-plan-show.mjs'), ...args], {
    cwd: at.dir,
    env: { PATH: folders, TMPDIR: at.dir },
    encoding: 'utf8',
  });
  return { status: run.status, stdout: run.stdout };
}

const argumentsOf = (at: Scene, head: string, to = at.to): string[] => [
  '--app',
  at.app,
  '--main',
  at.main,
  '--head',
  head,
  '--releases',
  at.releases,
  '--from',
  at.from,
  '--to',
  to,
];

const show = (at: Scene, head = 'head') => call(at, argumentsOf(at, ku.revision(at.app, `refs/heads/${head}`)));

const printed = (status: number, lines: readonly string[]) => ({ status, stdout: `${lines.join('\n')}\n` });

const once = <T>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

const everySection = once(() =>
  scene({
    old: ku.files({
      'docs/dropped.md': kp.kit('dropped\n'),
      'src/shared/taken-over.ts': kp.seed('taken\n'),
      'docs/handed.md': kp.kit('handed\n'),
    }),
    next: ku.published(
      kp.NEW,
      ku.files({
        'docs/kit-note.md': kp.kit('note of the kit, second\n'),
        'docs/added.md': kp.kit('added\n'),
        'db/migrations/002_more.sql': kp.kit('select 2;\n'),
        'src/shared/taken-over.ts': kp.kit('taken, second\n'),
        'docs/handed.md': kp.seed('handed, second\n'),
        'src/shared/roles.ts': kp.seed('roles, second\n'),
        '.kit/adopted-extensions.json': kp.kit(kp.adopted('review')),
        [PACKAGE_FILE]: kp.shared(
          withPackage({ dependencies: { 'better-auth': '1.7.31', 'kit-ten': '0.1.0', zod: '4.7.0' } }),
        ),
      }),
    ),
    main: {
      'src/shared/roles.ts': 'own roles\n',
      'docs/app-skills/review.md': 'own\n',
      [PACKAGE_FILE]: withPackage({ dependencies: { 'better-auth': '1.7.30', 'kit-ten': '0.1.0', zod: '4.8.0' } }),
    },
    heads: { head: { 'docs/own-note.md': 'own\n' } },
  }),
);

const everyBlock = once(() =>
  scene({
    old: ku.files({
      'db/migrations/001_kit.sql': kp.kit('select 1;\n'),
      'src/shared/taken-over.ts': kp.seed('taken\n'),
    }),
    next: ku.published(
      kp.NEW,
      fx.without<kp.File>(
        ku.files({
          'db/migrations/001_kit.sql': kp.kit('select 2;\n'),
          'src/shared/taken-over.ts': kp.kit('taken, second\n'),
          'docs/added.md': kp.kit('added\n'),
          'docs/more.md': kp.kit('more\n'),
          [PACKAGE_FILE]: kp.shared(
            withPackage({
              description: 'The app, again.',
              dependencies: { 'better-auth': '1.7.30', 'kit-ten': '0.1.0', zod: '4.7.0' },
            }),
          ),
        }),
        OSV_FILE,
      ),
    ),
    main: {
      'docs/kit-note.md': 'mine\n',
      'docs/Added.md': 'own\n',
      'src/shared/taken-over.ts': 'own taken\n',
      [OSV_FILE]: `${kp.OSV}\n[[IgnoredVulns]]\nid = "GHSA-dddd-eeee-ffff"\nignoreUntil = 2027-01-31T00:00:00Z\nreason = "Own."\n`,
      [PACKAGE_FILE]: withPackage({ description: 'Mine.' }),
      'scripts/kit/own.mjs': 'export const own = 1;\n',
    },
    heads: { head: { 'docs/own-note.md': 'own\n' } },
  }),
);

describe('the text of a plan', () => {
  test('kit-update/AC-51 an update with a line in every section is shown whole and ends with 0', () => {
    const at = everySection();

    expect(show(at)).toEqual(
      printed(0, [
        'kit:update: template-v1.0.0 to template-v1.1.0 fits this app. Nothing was written.',
        ku.compared(ku.revision(at.app, 'refs/heads/head'), at.main),
        '',
        'Replaced (3):',
        '- .kit/adopted-extensions.json',
        '- .kit/classes.json',
        '- docs/kit-note.md',
        'Added (2):',
        '- db/migrations/002_more.sql',
        '- docs/added.md',
        'Deleted (1):',
        '- docs/dropped.md',
        "Was yours, becomes the kit's (1):",
        '- src/shared/taken-over.ts',
        'Becomes yours (1):',
        '- docs/handed.md',
        'Shared files that change (1):',
        '- package.json',
        'To know (2):',
        '- docs/app-skills/review.md: the kit took over an addition to review. Look whether yours can go.',
        '- package.json: zod becomes 4.8.0, the higher one. You had 4.8.0, the kit has 4.7.0.',
        'Yours, and changed in the kit; they stay as they are (1):',
        '- src/shared/roles.ts',
        'Make again after the update:',
        ...ku.ALWAYS,
        '- db/schema.snapshot.sql, src/api/db/schema.ts: pnpm db:generate; without docker: commit, push, open the PR, and run pnpm schema:from-ci after a red check:snapshot',
        '',
        ku.ONLY_SHOWS,
      ]),
    );
  });

  test('kit-update/AC-52 an update with every kind of block is shown whole and ends with 1', () => {
    const at = everyBlock();

    expect(show(at)).toEqual(
      printed(1, [
        'kit:update: template-v1.0.0 to template-v1.1.0 does not fit this app yet (blocks: 7). Nothing was written.',
        ku.compared(ku.revision(at.app, 'refs/heads/head'), at.main),
        '',
        'Blocks (7):',
        '- db/migrations/001_kit.sql: template-v1.1.0 changes or drops a migration that may have run in this app. Wait for a newer kit release and report it as a kit lesson.',
        '- docs/added.md: the kit adds this file, and this app has docs/Added.md there. Rename yours first.',
        '- docs/kit-note.md: a file of the kit, and not as template-v1.0.0 has it. Put it back, and your own change in a file of your own. Does the kit lack something: report it as a kit lesson and wait for a release that has it.',
        '- osv-scanner.toml: goes from shared to gone in this update, and yours is not as template-v1.0.0 has it. Report it as a kit lesson and wait for a newer release.',
        '- package.json: you and the kit both changed description. Put back what template-v1.0.0 has there, or take it out when that has nothing. Make your change again after the update.',
        '- scripts/kit/own.mjs: is not from the kit, and scripts/kit/ holds only kit files',
        "- src/shared/taken-over.ts: was yours and becomes the kit's, and you changed it. Move your change to a file of your own and put this one back as template-v1.0.0 has it.",
        'Replaced (1):',
        '- .kit/classes.json',
        'Added (1):',
        '- docs/more.md',
        'Shared files that change (1):',
        '- package.json',
        'Make again after the update:',
        ...ku.ALWAYS,
        '',
        ku.WHAT_TO_DO,
      ]),
    );
  });
});

// Hostile names: a newline, two workflow commands, an escape character and 300 characters. A comment line cannot hold a
// newline, and check:kit refuses an escape character in a shared file before its comment is named: that one has neither.
const hostile = (letter: string): string => `${letter}\n::error::x##[error]\u001b${'z'.repeat(300)}`;
const COMMENT = `C::error::x##[error]${'z'.repeat(300)}`;
// The same as shown() gives them, typed out: 200 characters of the value, then `…`.
const safe = (letter: string, rest = 178): string =>
  `${letter}\\u{a}::error::x#\\u{23}[error]\\u{1b}${'z'.repeat(rest)}…`;

const hostileNames = once(() => {
  const dependencies = { ...kp.PACKAGE.dependencies, [hostile('N')]: '1.0.0', 'left-pad': hostile('V') };
  const scripts = { ...kp.PACKAGE.scripts, [hostile('S')]: 'node s.mjs' };
  const at = scene({
    // The path is in the old release only, which the new one drops: a new release may hold no such name (N6).
    old: ku.files({
      [`docs/${hostile('P')}`]: kp.kit('p\n'),
      [PACKAGE_FILE]: kp.shared(withPackage({ scripts, dependencies })),
    }),
    next: ku.published(
      kp.NEW,
      ku.files({
        '.kit/adopted-extensions.json': kp.kit(kp.adopted(hostile('A'))),
        [WORKSPACE_FILE]: kp.shared(kp.WORKSPACE.replace('10080', '20160')),
      }),
    ),
    main: {
      [WORKSPACE_FILE]: `${kp.WORKSPACE}# ${COMMENT}\n`,
      [`docs/app-skills/${hostile('A')}.md`]: 'own\n',
    },
    heads: { head: { 'docs/own-note.md': 'own\n' } },
  });
  return show(at);
});

const HOSTILE = kp.titled([
  ['a path', 'P\\u{a}', `- docs/${safe('P', 173)}`],
  ['a script name', 'S\\u{a}', `- package.json: the script ${safe('S')} goes: the kit no longer has it.`],
  [
    'a package name',
    'N\\u{a}',
    `- package.json: ${safe('N')} 1.0.0 goes: the kit no longer has it. Add it again when your own code uses it.`,
  ],
  [
    'a version',
    'V\\u{a}',
    `- package.json: left-pad ${safe('V')} goes: the kit no longer has it. Add it again when your own code uses it.`,
  ],
  [
    'a comment line',
    'C::error::',
    `- pnpm-workspace.yaml: your comment does not come along: # C::error::x#\\u{23}[error]${'z'.repeat(178)}…`,
  ],
  [
    'the name of an adopted addition',
    'app-skills/A',
    `- docs/app-skills/${safe('A', 162)}: the kit took over an addition to ${safe('A')}. Look whether yours can go.`,
  ],
]);

describe('a name from a file', () => {
  test.each(HOSTILE)('kit-update/AC-53 in %s stays on one line, as shown() gives it', (_what, [, mark, line]) => {
    const { status, stdout } = hostileNames();

    expect(status).toBe(0);
    expect(stdout.split('\n').filter((one) => one.includes(mark))).toEqual([line]);
    expect(stdout.split('\n').filter((one) => one.startsWith('::'))).toEqual([]);
    expect([stdout.includes('\u001b'), stdout.includes('##[')]).toEqual([false, false]);
  });
});

const branches = once(() => {
  const born = ku.published(kp.OLD);
  const card = fx.cardJson({ ...born.data, tag: 'template-v0.1.0' });
  return scene({
    main: { 'docs/on-main.md': 'on main\n' },
    heads: {
      head: { 'docs/own-note.md': 'own\n' },
      behind: { 'docs/own-note.md': 'own\n' },
      card: { [fx.CARD]: card },
      link: { [fx.CARD]: { link: '../docs/kit-note.md' } },
      mode: { [fx.CARD]: { text: fx.cardJson(born.data), exec: true } },
    },
  });
});

const N1 = 'kit:update: this branch misses commits of origin/main. Start a new branch from it. Nothing was written.';
const N2 =
  'kit:update: the birth card on this branch is not the one on origin/main. Start a new branch from origin/main. Nothing was written.';

describe('a branch that cannot be planned on', () => {
  test('kit-update/AC-54 without the last commit of origin/main gives N1', () => {
    expect(show(branches(), 'behind')).toEqual(printed(1, [N1]));
  });

  const CARDS = kp.titled([
    ['another card', 'card'],
    ['a symlink as card', 'link'],
    ['an executable card', 'mode'],
  ]);

  test.each(CARDS)('kit-update/AC-54 with %s gives N2', (_what, [, head]) => {
    expect(show(branches(), head)).toEqual(printed(1, [N2]));
  });

  const FLAGS = ['--app', '--main', '--head', '--releases', '--from', '--to'];

  test.each(FLAGS)('kit-update/AC-55 without %s it ends with 2 and says nothing', (flag) => {
    const at = branches();
    const all = argumentsOf(at, ku.revision(at.app, 'refs/heads/head'));
    const without = all.filter((_word, index) => all[index - (index % 2)] !== flag);
    expect(without).toHaveLength(10);

    expect(call(at, without)).toEqual({ status: 2, stdout: '' });
  });

  test.each(['--from', '--to'])('kit-update/AC-55 with a commit for %s that is not there it ends with 2', (flag) => {
    const at = branches();
    const all = argumentsOf(at, ku.revision(at.app, 'refs/heads/head'));
    const index = all.indexOf(flag);

    expect(call(at, all.with(index + 1, 'f'.repeat(40)))).toEqual({ status: 2, stdout: '' });
  });
});

/** A file that the list of classes does not name, with the release hash that the files give. */
function unnamed(one: ku.Published): ku.Published {
  const entries: kp.Entries = { ...one.entries, 'docs/unnamed.md': 'unnamed\n' };
  const values = Object.entries(entries)
    .filter(([name]) => name !== fx.CARD)
    .map(([name, entry]) => {
      if (typeof entry !== 'string') throw new Error(`${name} is not plain text in this fixture`);
      return [name, kp.valueOf(entry)] as const;
    });
  const card = fx.cardJson({ ...one.data, releaseHash: ku.hashOf(new Map(values)) });
  return { ...one, entries: { ...entries, [fx.CARD]: card } };
}

const unfit = once(() => {
  const next = ku.published(kp.NEW);
  const { kitFiles, seedFiles } = next.data;
  return scene({
    heads: { head: { 'docs/own-note.md': 'own\n' } },
    releases: {
      fewer: ku.withCard(next, { kitFiles: fx.without(kitFiles, 'docs/kit-note.md') }),
      wrong: ku.withCard(next, { seedFiles: { ...seedFiles, 'src/shared/roles.ts': kp.valueOf('other\n') } }),
      unnamed: unnamed(next),
    },
  });
});

describe('a release that does not fit its own card', () => {
  const RELEASES = kp.titled([
    ['a missing entry in kitFiles', 'fewer'],
    ['a wrong value in seedFiles', 'wrong'],
    ['a file that classes.json does not name', 'unnamed'],
  ]);

  test.each(RELEASES)('kit-update/AC-79 with %s gives N3', (_what, [, name]) => {
    const at = unfit();
    const to = ku.revision(at.releases, `refs/releases/${name}`);

    expect(call(at, argumentsOf(at, ku.revision(at.app, 'refs/heads/head'), to))).toEqual(
      printed(1, [
        'kit:update: kit release template-v1.1.0 is not whole or does not fit its own birth card. Do not use it; report it as a kit lesson. Nothing was written.',
      ]),
    );
  });
});

const latin1 = (text: string): Buffer => Buffer.from(text, 'latin1');

const notUtf8 = once(() =>
  scene({
    next: ku.published(kp.NEW, ku.files({ 'docs/kit-note.md': kp.kit('note of the kit, second\n') })),
    heads: {
      [PACKAGE_FILE]: { [PACKAGE_FILE]: latin1(withPackage({ name: 'app\u00e9' })) },
      [WORKSPACE_FILE]: { [WORKSPACE_FILE]: latin1(`# caf\u00e9\n${kp.WORKSPACE}`) },
    },
  }),
);

describe('a shared file that is not UTF-8', () => {
  test.each([PACKAGE_FILE, WORKSPACE_FILE])('kit-update/AC-87 a byte E9 in %s gives N4', (file) => {
    expect(show(notUtf8(), file)).toEqual(
      printed(1, [
        `kit:update: ${file} is not in UTF-8, so it cannot be merged. Save it as UTF-8, commit, and run this again. Nothing was written.`,
      ]),
    );
  });
});

/** A clone that holds the tip of the branch and the last commit of origin/main, without the history between them. */
function shallow(at: Scene): Scene {
  const app = path.join(at.dir, 'shallow.git');
  ku.gitIn(at.app, ['clone', '-q', '--bare', '--depth', '1', '--branch', 'head', `file://${at.app}`, app]);
  ku.gitIn(app, ['fetch', '-q', '--depth', '1', `file://${at.app}`, 'main:refs/heads/main']);
  return { ...at, app };
}

const N5 =
  'kit:update: this checkout holds only a part of the history. Run git fetch --unshallow origin, then this again. Nothing was written.';

describe('a shallow clone', () => {
  test('kit-update/AC-88 whose branch holds origin/main but not the history up to it gives N5', () => {
    const at = shallow(branches());
    // Control: in the whole clone the branch holds origin/main, and here both commits are there but not related.
    ku.gitIn(branches().app, ['merge-base', '--is-ancestor', at.main, 'refs/heads/head']);
    expect(ku.gitIn(at.app, ['rev-parse', '--is-shallow-repository'])).toBe('true');
    expect(ku.gitIn(at.app, ['cat-file', '-t', at.main])).toBe('commit');

    expect(show(at)).toEqual(printed(1, [N5]));
  });

  test('kit-update/AC-88 a whole clone without the commit of origin/main still gives N1', () => {
    const at = branches();
    expect(ku.gitIn(at.app, ['rev-parse', '--is-shallow-repository'])).toBe('false');

    expect(show(at, 'behind')).toEqual(printed(1, [N1]));
  });
});

/** A git that removes itself at its first read of the new release, so the next one cannot start. */
function vanishingGit(at: Scene): string {
  const dir = path.join(at.dir, 'vanishing');
  mkdirSync(dir);
  const file = path.join(dir, 'git');
  const script = `#!/bin/sh\ncase " $* " in *" cat-file -e "*) ;; *${at.to}*) /bin/rm -- "$0" ;; esac\nexec /usr/bin/git "$@"\n`;
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  return dir;
}

describe('a program that cannot start', () => {
  // This does not show that the first failure is thrown on: the question for the tag that follows it needs git too.
  test('kit-update/AC-55 a git that goes away while the new release is read is no answer, not N3', () => {
    const at = everySection();
    const dir = vanishingGit(at);

    const ran = call(at, argumentsOf(at, ku.revision(at.app, 'refs/heads/head')), dir);

    expect(existsSync(path.join(dir, 'git'))).toBe(false);
    expect(ran).toEqual({ status: 2, stdout: '' });
  });
});
