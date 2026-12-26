// Spec kit-update, "The launcher" and "The messages": what `pnpm kit:update <tag>` refuses, with R1 to R14, before a byte
// of a release runs. Every release of the starter here holds a kit-plan-show.mjs that writes a mark when it runs.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

const NINE = 'template-v0.9.0';
const TEN = 'template-v0.10.0';
const NO_SHOW = 'template-v1.3.0';
const NOTES = `Look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.`;

const showing = (text: string): kp.Files => ({ [ku.SHOW]: kp.kit(text) });
const RECORDING = showing(ku.recorder('new'));
const release = (tag: string, changes: kp.Files = {}) => ku.published(tag, ku.files({ ...RECORDING, ...changes }));

// --- releases that do not fit (AC-69) ---

/** A release with one file changed after its card was made. */
function stale(tag: string): ku.Published {
  const one = release(tag);
  return { ...one, entries: { ...one.entries, 'docs/kit-note.md': 'changed by hand\n' } };
}

/** A release with a symlink whose card value is that of a file with the target as text. */
function linked(tag: string): ku.Published {
  const one = release(tag, { 'docs/link.md': kp.kit('kit-note.md') });
  return { ...one, entries: { ...one.entries, 'docs/link.md': { link: 'kit-note.md' } } };
}

const UNFIT = [
  ['a changed file and its old card', 'template-v1.2.1', stale],
  [
    'a card that names another tag',
    'template-v1.2.2',
    (t: string) => ku.withCard(release(t), { tag: 'template-v9.9.9' }),
  ],
  [
    'a card that names another starter',
    'template-v1.2.3',
    (t: string) => ku.withCard(release(t), { starter: 'acme/other' }),
  ],
  [
    'a card with a short commit',
    'template-v1.2.4',
    (t: string) => ku.withCard(release(t), { commit: fx.fakeCommit(t).slice(0, 12) }),
  ],
  ['a card with no commit', 'template-v1.2.5', (t: string) => ku.withCard(release(t), { commit: null })],
  ['no card', 'template-v1.2.6', (t: string) => ku.withCard(release(t), null)],
  ['a symlink among its files', 'template-v1.2.7', linked],
] as const;

/** Paths that are not ordinary. The card and classes.json name each, so only the path is wrong. */
const PATHS = [
  ['a path `../x`', 'template-v1.2.11', '../x'],
  ['a path `.GIT/config`', 'template-v1.2.12', '.GIT/config'],
  ['a path with a backslash', 'template-v1.2.13', 'back\\slash.md'],
  ['a path with a newline', 'template-v1.2.14', 'new\nline.md'],
] as const;

const git = (dir: string, args: readonly string[], input?: Buffer): string =>
  execFileSync('git', ['--git-dir', dir, ...args], {
    ...(input === undefined ? {} : { input }),
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'o',
      GIT_AUTHOR_EMAIL: 'o@example.test',
      GIT_COMMITTER_NAME: 'o',
      GIT_COMMITTER_EMAIL: 'o@example.test',
    },
    encoding: 'utf8',
  }).trim();

/** A tree object written byte for byte, so also with names that git refuses elsewhere. */
function rawTree(dir: string, entries: readonly { mode: string; name: string; oid: string }[]): string {
  const key = (one: { mode: string; name: string }) => Buffer.from(one.mode === '40000' ? `${one.name}/` : one.name);
  const bytes = [...entries]
    .sort((one, other) => Buffer.compare(key(one), key(other)))
    .flatMap(({ mode, name, oid }) => [Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')]);
  return git(dir, ['hash-object', '-t', 'tree', '--literally', '-w', '--stdin'], Buffer.concat(bytes));
}

/** Tags a commit on `main` that is the release plus one file at a path that git itself would not add. */
function publishPath(dir: string, tag: string, name: string): void {
  const one = release(tag, { [name]: kp.kit('x\n') });
  const entries = fx.without<kp.AppEntry>(one.entries, name);
  ku.importCommits(dir, [{ ref: `refs/fixture/plain-${tag}`, entries }]);
  const blob = git(dir, ['hash-object', '-w', '--stdin'], Buffer.from('x\n'));
  const root = git(dir, ['ls-tree', '-z', `refs/fixture/plain-${tag}`])
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [meta = '', file = ''] = line.split('\t');
      const [mode = '', , oid = ''] = meta.split(' ');
      return { mode: mode.replace(/^0/, ''), name: file, oid };
    });
  const [folder = '', inside] = name.split('/');
  const added =
    inside === undefined
      ? { mode: '100644', name, oid: blob }
      : { mode: '40000', name: folder, oid: rawTree(dir, [{ mode: '100644', name: inside, oid: blob }]) };
  const commit = git(dir, ['commit-tree', rawTree(dir, [...root, added]), '-p', 'refs/heads/main', '-m', tag]);
  git(dir, ['update-ref', 'refs/heads/main', commit]);
  git(dir, ['update-ref', `refs/tags/${tag}`, commit]);
}

// --- update code that gives no answer (AC-71) ---

const SILENT_ENDS = [
  [
    'ends with 2',
    'template-v1.4.1',
    "console.log('kit:update: looks fine');\nconsole.error('text-on-stderr');\nprocess.exit(2);",
  ],
  [
    'ends by a signal',
    'template-v1.4.2',
    "console.log('kit:update: looks fine');\nprocess.kill(process.pid, 'SIGKILL');",
  ],
  [
    'ends with 1 after an uncaught error',
    'template-v1.4.3',
    "console.log('text-on-stdout');\nthrow new Error('text-of-the-crash');",
  ],
  ['ends with 0 and no text', 'template-v1.4.4', ''],
  ['ends with 0 and other first words', 'template-v1.4.5', "console.log('text-on-stdout');"],
] as const;

// --- the fixture ---

let built: string | undefined;

/** The starter and the app born from release 1.0.0, built once. */
function template(): string {
  if (built !== undefined) return built;
  const at = fx.harness();
  const old = ku.published(kp.OLD);
  const dir = ku.starterDir(at.base);
  const editedFile = { ...old, entries: { ...old.entries, 'docs/kit-note.md': 'other\n' }, tag: 'moved-file' };
  ku.publish(dir, [
    release(NINE),
    release(TEN),
    old,
    { ...editedFile },
    { ...ku.withCard(old, { commit: fx.fakeCommit('another') }), tag: 'moved-card' },
    release(kp.NEW),
    ...UNFIT.map(([, tag, make]) => make(tag)),
    ku.published(NO_SHOW, fx.without<kp.File>(ku.files(), ku.SHOW)),
    ...SILENT_ENDS.map(([, tag, rest]) => ku.published(tag, ku.files(showing(ku.marked(rest))))),
  ]);
  for (const [, tag, name] of PATHS) publishPath(dir, tag, name);
  // Commits without history: beside `main`.
  ku.importCommits(dir, [
    { ref: 'refs/fixture/stray-old', entries: old.entries },
    { ref: 'refs/fixture/stray-new', entries: release(kp.NEW).entries },
  ]);
  ku.appOn(at, old);
  built = at.base;
  return built;
}

const app = () => ku.copied(template());
const rootOf = (at: fx.Harness): string => path.join(at.base, 'app');
const starter = (at: fx.Harness): string => ku.starterDir(at.base);
const gitLog = (at: fx.Harness): string => {
  const log = path.join(at.base, 'git.log');
  return existsSync(log) ? readFileSync(log, 'utf8') : '';
};
const move = (at: fx.Harness, tag: string, to: string): void => {
  git(starter(at), ['update-ref', `refs/tags/${tag}`, git(starter(at), ['rev-parse', `${to}^{commit}`])]);
};

/** The refusal, and no code of a release ran. */
function refuses(at: fx.Harness, how: ku.How, text: string): void {
  expect(ku.update(at, how)).toEqual(ku.refused(text));
  expect(ku.markOf(at)).toBeNull();
}

/** Puts another card (or none) on `origin/main`, without a change of the branch of the starter. */
function recard(at: fx.Harness, card: string | { link: string } | null): void {
  const file = path.join(rootOf(at), fx.CARD);
  rmSync(file);
  if (typeof card === 'string') writeFileSync(file, card);
  else if (card !== null) symlinkSync(card.link, file);
  fx.git(at, rootOf(at), ['add', '-A']);
  fx.git(at, rootOf(at), ['commit', '-q', '-m', 'another card']);
  fx.git(at, rootOf(at), ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

const bornCard = (changes: Partial<fx.Card> = {}): string => fx.cardJson({ ...ku.published(kp.OLD).data, ...changes });

const R1 = 'give one kit release: pnpm kit:update template-v<x.y.z>.';
const R2 =
  'this is not a checkout of an app with a commit and origin/main. Run git fetch origin main, then this again.';
const R3 =
  'origin/main has no birth card that can be read (.kit/owned.json). See docs/landing-boundary.md, "When check:kit is broken on main".';
const R4 = 'this app was made from a trial: its birth card names no release. Start again from a release.';
const R5 = `the birth card on origin/main names acme/other-starter, and releases come only from ${ku.STARTER}.`;
const R6 = (tag: string, old: string) =>
  `${tag} is not newer than ${old}, the release of this app. An app never goes to an older release.`;
const R7 = `${ku.STARTER} cannot be fetched from github.com. Check the connection and run this again.`;
const R8 = (tag: string) => `${ku.STARTER} has no release ${tag}.`;
const R9 = (tag: string) => `${tag} is not in the history of main of ${ku.STARTER}. Nothing of it was run.`;
const R10 = `kit release ${kp.OLD} is no longer the one this app has: its content changed in ${ku.STARTER}. Nothing of it was run. The owner looks at that tag.`;
const R11 = (tag: string) => `kit release ${tag} does not fit its own birth card. Do not use it. ${NOTES}`;
const R12 = (tag: string) => `kit release ${tag} does not hold the update code. Take a newer release.`;
const R13 = (tag: string) =>
  `the update code of ${tag} could not finish, so there is no plan. Run it again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.`;
const R14 =
  'the command could not finish: is git there, and can a temporary folder be made? Run it again. Still the same: report it as a kit lesson.';

const RECORDED = ku.answered(0, ['kit:update: recorded by new']);

describe('the argument', () => {
  const ARGUMENTS = kp.titled([
    ['no argument', []],
    ['two arguments', [kp.NEW, kp.NEW]],
    ['`--` before the tag', ['--', kp.NEW]],
    ['v0.7.0', ['v0.7.0']],
    ['template-v0.7', ['template-v0.7']],
    ['template-v00.7.0', ['template-v00.7.0']],
    ['a tag with a newline', [`${kp.NEW}\n`]],
  ]);

  test.each(ARGUMENTS)('kit-update/AC-63 %s gives R1 and starts no git', (_what, [, args]) => {
    const at = app();

    refuses(at, { args }, R1);

    expect(gitLog(at)).toBe('');
  });

  test('kit-update/AC-63 the log does show a git that a run starts', () => {
    const at = app();
    expect(gitLog(at)).toBe('');

    expect(ku.update(at)).toEqual(RECORDED);

    expect(fx.fetches(at)).toHaveLength(1);
  });
});

describe('an app never goes back', () => {
  function onNine() {
    const at = app();
    recard(at, fx.cardJson(release(NINE).data));
    rmSync(path.join(at.base, 'git.log'));
    return at;
  }

  test.each(['template-v0.8.9', NINE])('kit-update/AC-64 on 0.9.0 the tag %s gives R6 without a fetch', (tag) => {
    const at = onNine();

    refuses(at, { args: [tag] }, R6(tag, NINE));

    expect(fx.fetches(at)).toEqual([]);
  });

  test('kit-update/AC-64 on 0.9.0 the tag 0.10.0 is accepted', () => {
    const at = onNine();

    expect(ku.update(at, { args: [TEN] })).toEqual(RECORDED);
    expect(fx.fetches(at)).toHaveLength(1);
  });
});

describe('the old release is that of origin/main', () => {
  const PLACES = kp.titled([
    ['in the worktree', false],
    ['committed on the branch', true],
  ]);

  test.each(PLACES)('kit-update/AC-65 another card %s does not count', (_what, [, commit]) => {
    const at = app();
    writeFileSync(path.join(rootOf(at), fx.CARD), bornCard({ tag: 'template-v2.0.0' }));
    if (commit) {
      fx.git(at, rootOf(at), ['add', '-A']);
      fx.git(at, rootOf(at), ['commit', '-q', '-m', 'another card']);
    }

    expect(ku.update(at)).toEqual(RECORDED);

    expect(ku.markOf(at)).toContain(`"--from","${ku.revision(starter(at), `${kp.OLD}^{commit}`)}"`);
  });
});

describe('the birth card on origin/main', () => {
  const card = (changes: Partial<fx.Card>) => (at: fx.Harness) => {
    recard(at, bornCard(changes));
  };

  const CASES = kp.titled2([
    [
      'no origin/main',
      'R2',
      R2,
      (at: fx.Harness): void => {
        fx.git(at, rootOf(at), ['update-ref', '-d', 'refs/remotes/origin/main']);
      },
    ],
    [
      'no card',
      'R3',
      R3,
      (at: fx.Harness) => {
        recard(at, null);
      },
    ],
    [
      'a card that is a symlink',
      'R3',
      R3,
      (at: fx.Harness) => {
        recard(at, { link: '../docs/kit-note.md' });
      },
    ],
    [
      'a card without a release hash',
      'R3',
      R3,
      (at: fx.Harness) => {
        const fields = fx.without<unknown>(ku.published(kp.OLD).data, 'releaseHash');
        recard(at, fx.cardJson(fields));
      },
    ],
    ['the card of a trial', 'R4', R4, card({ tag: null, commit: null })],
    ['another starter on the card', 'R5', R5, card({ starter: 'acme/other-starter' })],
  ]);

  test.each(CASES)('kit-update/AC-66 %s gives %s without a fetch', (_what, _id, [, , text, arrange]) => {
    const at = app();
    arrange(at);
    rmSync(path.join(at.base, 'git.log'), { force: true });

    refuses(at, {}, text);

    expect(fx.fetches(at)).toEqual([]);
  });
});

describe('what the starter does not have', () => {
  const CASES = kp.titled([
    [
      'a starter that cannot be reached gives R7',
      R7,
      kp.NEW,
      (at: fx.Harness) => {
        rmSync(starter(at), { recursive: true });
      },
    ],
    [
      'no old tag gives R8',
      R8(kp.OLD),
      kp.NEW,
      (at: fx.Harness): void => {
        git(starter(at), ['update-ref', '-d', `refs/tags/${kp.OLD}`]);
      },
    ],
    ['no new tag gives R8', R8('template-v9.9.9'), 'template-v9.9.9', (): void => undefined],
    [
      'an old tag beside main gives R9',
      R9(kp.OLD),
      kp.NEW,
      (at: fx.Harness) => {
        move(at, kp.OLD, 'refs/fixture/stray-old');
      },
    ],
    [
      'a new tag beside main gives R9',
      R9(kp.NEW),
      kp.NEW,
      (at: fx.Harness) => {
        move(at, kp.NEW, 'refs/fixture/stray-new');
      },
    ],
  ]);

  test.each(CASES)('kit-update/AC-67 %s and runs no release code', (_what, [, text, tag, arrange]) => {
    const at = app();
    arrange(at);

    refuses(at, { args: [tag] }, text);
  });
});

describe('an old release that moved', () => {
  const MOVED = kp.titled([
    ['has another file', 'refs/tags/moved-file'],
    ['has a card with another commit', 'refs/tags/moved-card'],
  ]);

  test.each(MOVED)('kit-update/AC-68 an old tag that now %s gives R10', (_what, [, ref]) => {
    const at = app();
    move(at, kp.OLD, ref);

    refuses(at, {}, R10);
  });
});

describe('a new release that does not fit', () => {
  test.each(kp.titled2(UNFIT))('kit-update/AC-69 %s gives R11 (%s)', (_what, _tag, [, tag]) => {
    refuses(app(), { args: [tag] }, R11(tag));
  });

  test.each(kp.titled2(PATHS))('kit-update/AC-69 %s gives R11 (%s)', (_what, _tag, [, tag, name]) => {
    const at = app();
    const listed = git(starter(at), ['ls-tree', '-r', '-z', '--name-only', tag]).split('\0');
    expect(listed).toContain(name);

    refuses(at, { args: [tag] }, R11(tag));
  });

  test('kit-update/AC-70 a release without kit-plan-show.mjs gives R12', () => {
    refuses(app(), { args: [NO_SHOW] }, R12(NO_SHOW));
  });
});

describe('update code that gives no plan', () => {
  test.each(kp.titled(SILENT_ENDS))(
    'kit-update/AC-71 code that %s gives R13 and nothing of its text',
    (_what, [, tag]) => {
      const at = app();

      expect(ku.update(at, { args: [tag] })).toEqual(ku.refused(R13(tag)));

      expect(ku.markOf(at)).toBe('ran');
    },
  );
});

describe('anything unexpected', () => {
  const CASES = kp.titled([
    ['a PATH with only node_modules/.bin', (at: fx.Harness) => ({ PATH: path.join(rootOf(at), 'node_modules/.bin') })],
    ['a PATH without a git', (at: fx.Harness) => ({ PATH: ku.folder(at, 'empty') })],
    ['a TMPDIR that does not exist', (at: fx.Harness) => ({ TMPDIR: path.join(at.base, 'nowhere') })],
  ]);

  test.each(CASES)('kit-update/AC-80 %s gives R14 and nothing of the text of Node', (_what, [, env]) => {
    const at = app();
    const fake = path.join(ku.folder(at, 'app/node_modules/.bin'), 'git');
    writeFileSync(fake, `#!/bin/sh\n: > '${at.base}/fake-ran'\nexit 1\n`);
    chmodSync(fake, 0o755);
    // Control: such a git does leave its mark.
    spawnSync(fake);
    expect(existsSync(path.join(at.base, 'fake-ran'))).toBe(true);
    rmSync(path.join(at.base, 'fake-ran'));

    refuses(at, { env: env(at) }, R14);

    expect(readdirSync(at.base)).not.toContain('fake-ran');
  });
});
