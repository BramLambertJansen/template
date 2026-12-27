// Spec kit-update-apply, "Names" and the order of "The messages": the rule for a path, and which of two reasons is given.
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { shown } from '../../scripts/kit/kit-card.mjs';
import { isPlain } from '../../scripts/kit/kit-plan.mjs';
import { withoutNamedHooks } from '../../scripts/kit/kit-release.mjs';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

afterAll(fx.removeApps);

const PLAIN: readonly string[] = [
  'abcdefghijklmnopqrstuvwxyz',
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  '0123456789',
  'a.b',
  '_a',
  'a_',
  '-a',
  'a-',
  '.env',
  '.github/workflows/x.yml',
  '.gitignore',
  '.gitattributes',
  'git',
  '.gitx',
  '...a',
  '..a',
  'a..b',
  'a/b/c/d.ts',
  'com',
  'lpt',
  'com10',
  'lpt99',
  'xcon',
  'con_1',
  'console.md',
  'auxiliary',
  'null',
  'a.con',
  'a.aux.md',
];

const NOT_PLAIN: readonly string[] = [
  '.',
  '..',
  'a/./b',
  'a/../b',
  '.git',
  '.GIT/x',
  'a/.Git',
  'a./b',
  'con',
  'CON.txt',
  'a/Prn',
  'nul.tar.gz',
  'aux/x',
  'com0',
  'lpt9.md',
  'a\\b',
  'a:b',
  'a*b',
  'a\tb',
  'a\nb',
];

describe('the rule for a name', () => {
  test.each(PLAIN)('kit-update-apply/AC-41: %s is plain', (name) => {
    expect(isPlain(name)).toBe(true);
  });

  test.each(NOT_PLAIN.map((name) => [JSON.stringify(name), name]))(
    'kit-update-apply/AC-17: %s is not plain',
    (_shown, name) => {
      expect([name].filter((one) => isPlain(one))).toEqual([]);
    },
  );
});

/** The path, and how the message shows it. */
const UNPLAIN: readonly (readonly [string, string, string])[] = [
  ['a space inside', 'docs/a b.md', 'docs/a b.md'],
  ['a space at the end of a folder', 'docs/end /x.md', 'docs/end /x.md'],
  ['a dot at the end of a folder', 'docs/end./x.md', 'docs/end./x.md'],
  ['a space at the end of a file', 'docs/file ', 'docs/file '],
  ['a dot at the end of a file', 'docs/file.', 'docs/file.'],
  ['git~1', 'git~1/config', 'git~1/config'],
  ['C:', 'C:/x', 'C:/x'],
  ['a zero-width space', 'docs/a\u200bb.md', 'docs/a\\u{200b}b.md'],
  ['é', 'docs/\u00e9.md', 'docs/\\u{e9}.md'],
  ['aux.md', 'docs/aux.md', 'docs/aux.md'],
  ['COM1', 'docs/COM1', 'docs/COM1'],
];

const tagOf = (at: number): string => `template-v1.1.${String(at)}`;

const unplain = fa.once(() => {
  const next = UNPLAIN.map(([, file], at) => ku.published(tagOf(at), ku.files({ [file]: kp.kit('x\n') })));
  return fa.built({ born: ku.published(kp.OLD), next }).base;
});

const n6 = (tag: string, shownAs: string): string =>
  `kit:update: kit release ${tag} holds ${shownAs}, a name that not every disk can hold. Do not use it; report it as a kit lesson. Nothing was written.`;

describe('a release with a name that not every disk can hold', () => {
  const forms = UNPLAIN.flatMap(([what, , shownAs], at) =>
    [[], ['--apply']].map((behind) => ({ what, shownAs, tag: tagOf(at), behind, form: behind[0] ?? 'the plan' })),
  );

  test.each(forms)('kit-update-apply/AC-17: with $what, $form gives N6 and nothing changes', (one) => {
    const at = ku.copied(unplain());
    const before = ku.everyFile(fa.rootOf(at));

    const ran = ku.update(at, { args: [one.tag, ...one.behind] });

    expect(ran).toStrictEqual(ku.answered(1, [n6(one.tag, one.shownAs)]));
    expect(ku.everyFile(fa.rootOf(at))).toStrictEqual(before);
  });
});

const part = (length: number): string => `${'a'.repeat(length - 3)}.md`;

/** The files of a release that are not plain together or by their length, and the path that the message names. */
const CLASHES: readonly (readonly [string, readonly string[], string])[] = [
  ['two files that differ in capitals', ['docs/Case.md', 'docs/case.md'], 'docs/Case.md'],
  ['a file and a folder that differ in capitals', ['docs/Thing', 'docs/thing/x.md'], 'docs/Thing'],
  ['a file name of 256 characters', [`docs/${part(256)}`], `docs/${part(256)}`],
  ['a folder name of 256 characters', [`docs/${'a'.repeat(256)}/x.md`], `docs/${'a'.repeat(256)}/x.md`],
  // Of a folder the message names the first file in it.
  ['two folders that differ in capitals', ['docs/Aa/x.md', 'docs/aa/y.md'], 'docs/Aa/x.md'],
];

const LONGEST = `docs/${part(255)}`;

const holding = (tag: string, paths: readonly string[]): ku.Published =>
  ku.published(tag, ku.files(Object.fromEntries(paths.map((file) => [file, kp.kit('x\n')]))));

const clashing = fa.once(() => {
  const next = CLASHES.map(([, paths], at) => holding(tagOf(at), paths));
  return fa.built({ born: ku.published(kp.OLD), next }).base;
});

describe('paths that a Mac or a disk cannot hold', () => {
  const forms = CLASHES.flatMap(([what, , named], at) =>
    [[], ['--apply']].map((behind) => ({ what, named, tag: tagOf(at), behind, form: behind[0] ?? 'the plan' })),
  );

  test.each(forms)('kit-update-apply/AC-49: with $what, $form gives N6 and nothing changes', (one) => {
    const at = ku.copied(clashing());
    const before = ku.everyFile(fa.rootOf(at));

    const ran = ku.update(at, { args: [one.tag, ...one.behind] });

    expect(ran).toStrictEqual(ku.answered(1, [n6(one.tag, shown(one.named))]));
    expect(ku.everyFile(fa.rootOf(at))).toStrictEqual(before);
  });

  test('kit-update-apply/AC-49: with a name of 255 characters the update is made', () => {
    const at = fa.built({ born: ku.published(kp.OLD), next: [holding(kp.NEW, [LONGEST])] });

    const ran = fa.apply(at);

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(fa.blobOn(at, LONGEST).toString()).toBe('x\n');
  });
});

const HOOK_SECTIONS = ['audit', 'a.b', 'a b', 'a=b'];
const SYSTEM_GIT = '/usr/bin/git';

/** From git 2.54 a configuration can name a hook. */
function knowsNamedHooks(): boolean {
  const said = execFileSync(SYSTEM_GIT, ['--version'], { encoding: 'utf8' });
  const [major = 0, minor = 0] = /(\d+)\.(\d+)/.exec(said)?.slice(1).map(Number) ?? [];
  return major > 2 || (major === 2 && minor >= 54);
}

type SetHook = (at: fx.Harness, name: string, command: string) => void;

/** The hook command and its event, in the configuration of the app or of the user. */
const inApp: SetHook = (at, name, command) => {
  fx.git(at, root(at), ['config', `hook.${name}.command`, command]);
  fx.git(at, root(at), ['config', `hook.${name}.event`, 'reference-transaction']);
};
const inUser: SetHook = (at, name, command) => {
  const text = `[hook "${name}"]\n\tcommand = ${command}\n\tevent = reference-transaction\n`;
  appendFileSync(path.join(at.base, 'home/.gitconfig'), text);
};

// The call that makes the branch reads the configuration of the app, the fetch that of the user: each call must turn off
// what it can see, and with the name in both places both do.
const HOOK_PLACES: Record<string, { set: SetHook[]; off: readonly ('branch' | 'fetch')[] }> = {
  'the app': { set: [inApp], off: ['branch'] },
  'the user': { set: [inUser], off: ['fetch'] },
  'the app and the user': { set: [inApp, inUser], off: ['branch', 'fetch'] },
};

const LOGGER = `import { appendFileSync } from 'node:fs';
const count = Number(process.env.GIT_CONFIG_COUNT ?? 0);
const pairs = Array.from({ length: count }, (_, n) => [process.env['GIT_CONFIG_KEY_' + n], process.env['GIT_CONFIG_VALUE_' + n]]);
appendFileSync(new URL('./config.log', import.meta.url), JSON.stringify({ args: process.argv.slice(2), pairs }) + '\\n');
`;

/** The git of the system, that first writes down what an update-ref or a fetch is given by GIT_CONFIG_*. */
function loggedGit(at: fx.Harness): void {
  writeFileSync(path.join(at.base, 'log.mjs'), LOGGER);
  const note = `'${process.execPath}' '${at.base}/log.mjs' "$@"`;
  fa.wrapGit(at, `next=${SYSTEM_GIT}\ncase " $* " in *" update-ref "*|*" fetch "*) ${note};; esac`);
}

const GIVEN = z.object({ args: z.array(z.string()), pairs: z.array(z.tuple([z.string(), z.string()])) });
const given = (at: fx.Harness) =>
  readFileSync(path.join(at.base, 'config.log'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => GIVEN.parse(JSON.parse(line)));

const hookRan = (at: fx.Harness): boolean => readdirSync(at.base).includes('hook-ran');

/** A hook of this name is configured; with a git that knows such hooks a plain update of a ref shows that it fires. */
function hooked(at: fx.Harness, name: string, where: string): void {
  const command = path.join(at.base, 'hook.sh');
  writeFileSync(command, `#!/bin/sh\necho ran >> '${at.base}/hook-ran'\n`);
  chmodSync(command, 0o755);
  loggedGit(at);
  for (const set of HOOK_PLACES[where]?.set ?? []) set(at, name, command);
  fx.git(at, root(at), ['update-ref', 'refs/probe', 'HEAD']);
  expect(hookRan(at)).toBe(knowsNamedHooks());
  rmSync(path.join(at.base, 'hook-ran'), { force: true });
  rmSync(path.join(at.base, 'config.log'));
}

const changedNote = fa.once(() => {
  const next = ku.published(kp.NEW, ku.files({ 'docs/kit-note.md': kp.kit('second\n') }));
  return fa.built({ born: ku.published(kp.OLD), next: [next] }).base;
});

describe('a hook that the configuration names', () => {
  const cases = HOOK_SECTIONS.flatMap((name) => Object.keys(HOOK_PLACES).map((where) => ({ name, where })));

  test.each(cases)(
    'kit-update-apply/AC-46: hook.$name of $where is off for the call that reads it, and does not run',
    ({ name, where }) => {
      const at = ku.copied(changedNote());
      hooked(at, name, where);

      const ran = fa.apply(at);

      expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
      const calls = given(at);
      const made = {
        fetch: calls.filter(({ args }) => args.includes('fetch')),
        branch: calls.filter(({ args }) => args.some((word) => word.startsWith('refs/heads/kit-update/'))),
      };
      expect(made.fetch.length).toBeGreaterThan(0);
      expect(made.branch).toHaveLength(1);
      const off = [`hook.${name}.enabled`, 'false'];
      for (const which of HOOK_PLACES[where]?.off ?? []) {
        for (const call of made[which]) expect(call.pairs).toContainEqual(off);
      }
      expect(readdirSync(at.base)).not.toContain('hook-ran');
    },
  );
});

test('kit-update-apply/AC-46: a hook whose name is not UTF-8 cannot be turned off, so the call is not made', () => {
  const listed = (name: string) => () => Buffer.from(`hook.${name}.command\0`, 'latin1');

  expect(withoutNamedHooks({}, listed('ab'))).toMatchObject({ GIT_CONFIG_KEY_0: 'hook.ab.enabled' });
  expect(() => withoutNamedHooks({}, listed('a\u00ffb'))).toThrow('not UTF-8');
});

const OWN_UNPLAIN = 'docs/own note.md';

/** An app with an own file whose name is not plain, and this release as the new one. */
const spaced = (next: ku.Published): fx.Harness =>
  fa.built({ born: ku.published(kp.OLD), next: [next], own: { [OWN_UNPLAIN]: 'ours\n' } });

describe('an action on a path that is not plain', () => {
  test('kit-update-apply/AC-18: called as the launcher does, without such an action the branch is made', () => {
    const next = ku.published(kp.NEW);
    const at = spaced(next);

    const ran = fa.direct(at, next);

    expect(ran.status).toBe(0);
    expect(fa.kitBranches(at)).toStrictEqual([`refs/heads/${fa.BRANCH}`]);
  });

  test.each([
    { does: 'writes', action: fa.writeOf('docs/a b.md') },
    { does: 'deletes', action: fa.deleteOf(OWN_UNPLAIN) },
  ])('kit-update-apply/AC-18: a plan that $does it ends with 2 and leaves the app', ({ action }) => {
    const next = fa.withExtraAction(kp.NEW, action);
    const at = spaced(next);
    const before = ku.everyFile(fa.rootOf(at));

    const ran = fa.direct(at, next);

    expect(ran.status).toBe(2);
    expect(ku.everyFile(fa.rootOf(at))).toStrictEqual(before);
  });
});

const good = (): ku.Published => ku.published(kp.NEW, ku.files({ 'docs/kit-note.md': kp.kit('second\n') }));
const withUnplain = (): ku.Published => ku.published(kp.NEW, ku.files({ 'docs/a b.md': kp.kit('x\n') }));
/** A release with a file that its card does not have. */
const unfit = (file: string): ku.Published => {
  const one = good();
  return { ...one, entries: { ...one.entries, [file]: 'x\n' } };
};

const root = fa.rootOf;

/** origin/main gets a commit that the branch does not have. */
function behind(at: fx.Harness): void {
  fa.commitFile(at, 'docs/on-main.md');
  fx.git(at, root(at), ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  fx.git(at, root(at), ['reset', '-q', '--hard', 'HEAD~1']);
}

function notUtf8(at: fx.Harness): void {
  writeFileSync(path.join(root(at), 'package.json'), Buffer.from('{ "name": "app\u00e9" }\n', 'latin1'));
  fx.git(at, root(at), ['commit', '-q', '-a', '-m', 'latin1']);
}

function branch(at: fx.Harness): void {
  fx.git(at, root(at), ['branch', fa.BRANCH]);
}
const edited = (at: fx.Harness): void => {
  fa.commitFile(at, 'docs/kit-note.md', 'mine\n');
};

interface Two {
  order: string;
  release: () => ku.Published;
  words?: string[];
  before: ((at: fx.Harness) => void)[];
  line: string;
}

const UNFIT = `kit release ${kp.NEW} is not whole or does not fit its own birth card. Do not use it; report it as a kit lesson. Nothing was written.`;

const TWO: Two[] = [
  {
    order: 'N8 before N1',
    release: good,
    words: ['x'],
    before: [behind],
    line: `kit:update: kit release ${kp.NEW} does not know x behind --apply. Nothing was written.`,
  },
  {
    order: 'N1 before N3',
    release: () => unfit('docs/uncarded.md'),
    before: [behind],
    line: 'kit:update: this branch misses commits of origin/main. Start a new branch from it. Nothing was written.',
  },
  { order: 'N3 before N6', release: () => unfit('docs/un carded.md'), before: [], line: `kit:update: ${UNFIT}` },
  { order: 'N6 before N4', release: withUnplain, before: [notUtf8], line: n6(kp.NEW, 'docs/a b.md') },
  {
    order: 'N4 before N7',
    release: good,
    before: [notUtf8, branch],
    line: 'kit:update: package.json is not in UTF-8, so it cannot be merged. Save it as UTF-8, commit, and run this again. Nothing was written.',
  },
  {
    order: 'N7 before a block',
    release: good,
    before: [edited, branch],
    line: `kit:update: the branch ${fa.BRANCH} is there already. Look at it first; to make the update again, rename or delete it. No branch was made.`,
  },
];

describe('two reasons at once', () => {
  test.each(TWO)('kit-update-apply/AC-42: $order', ({ release, words, before, line }) => {
    const next = release();
    const at = fa.built({ born: ku.published(kp.OLD), next: [next] });
    for (const change of before) change(at);

    const ran = fa.direct(at, next, words);

    expect(ran).toStrictEqual({ status: 1, stdout: `${line}\n` });
  });
});

const CHECK = 'scripts/kit/check-kit.mjs';

const checking = fa.once(() => {
  const check = kp.kit(readFileSync(path.join(ku.SCRIPTS, 'check-kit.mjs'), 'utf8'));
  const born = ku.published(kp.OLD, ku.files({ [CHECK]: check }));
  const next = ku.published(kp.NEW, ku.files({ [CHECK]: check, 'docs/kit-note.md': kp.kit('second\n') }));
  return fa.built({ born, next: [next] }).base;
});

// The harness allows only `file`; with `ssh` beside it, nothing but the command itself keeps a fetch from the app.
const OPEN = { GIT_ALLOW_PROTOCOL: 'file:ssh' };
const marked = (at: fx.Harness): boolean => readdirSync(at.base).includes('lazy-fetch');

const checkOf = (at: fx.Harness) => {
  const { status, log, annotations } = fx.run({ ...at, app: fa.rootOf(at) }, fx.APP, OPEN);
  return { status, log, annotations };
};

/** The app becomes a partial clone that misses its package.json, with a `core.sshCommand` that leaves a mark. */
function partial(at: fx.Harness): string {
  const oid = fa.rev(at, 'HEAD:package.json');
  rmSync(path.join(root(at), '.git/objects', oid.slice(0, 2), oid.slice(2)));
  const command = path.join(at.base, 'ssh.sh');
  writeFileSync(command, `#!/bin/sh\necho ran >> '${at.base}/lazy-fetch'\nexit 1\n`);
  chmodSync(command, 0o755);
  for (const [key, value] of [
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.url', 'ssh://nowhere/app'],
    ['remote.origin.promisor', 'true'],
    ['remote.origin.partialclonefilter', 'blob:none'],
    ['core.sshCommand', command],
  ]) {
    fx.git(at, root(at), ['config', String(key), String(value)]);
  }
  return oid;
}

/** The trap works: a plain git that reads the file does start the command of the app. */
function trapped(at: fx.Harness, oid: string): void {
  const plain = { PATH: '/usr/bin:/bin', HOME: path.join(at.base, 'home'), GIT_CONFIG_GLOBAL: '/dev/null' };
  const read = () => execFileSync('git', ['-C', root(at), 'cat-file', '-p', oid], { env: plain, stdio: 'ignore' });
  expect(read).toThrow();
  expect(marked(at)).toBe(true);
  rmSync(path.join(at.base, 'lazy-fetch'));
}

const refusedPlan = ku.refused(
  `the update code of ${kp.NEW} could not finish, so there is no plan. Run it again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.`,
);

const refusedApply: ku.Ran = {
  status: 1,
  stdout: '',
  stderr: `✗ kit:update: the update code of ${kp.NEW} could not finish. A branch ${fa.BRANCH} that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.\n`,
};

const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';

interface Form {
  form: string;
  /** The exit code on the whole app, which shows that nothing else stands in the way. */
  whole: (at: fx.Harness) => number | null;
  run: (at: fx.Harness) => unknown;
  refused: unknown;
}

const planStatus = (at: fx.Harness): number | null => ku.update(at, { env: OPEN }).status;

const FORMS: Form[] = [
  { form: 'the plan', whole: planStatus, run: (at) => ku.update(at, { env: OPEN }), refused: refusedPlan },
  // A run that makes the branch would stand in the way of the second one: the plan is the control.
  { form: '--apply', whole: planStatus, run: (at) => fa.apply(at, { env: OPEN }), refused: refusedApply },
  { form: 'check:kit', whole: (at) => checkOf(at).status, run: checkOf, refused: fx.refusal(UNFINISHED) },
];

describe('a partial clone of the app without a file that is needed', () => {
  test.each(FORMS)('kit-update-apply/AC-43: $form refuses as could not finish, and fetches nothing', (one) => {
    const at = ku.copied(checking());
    fa.systemGit(at);
    fx.git(at, root(at), ['update-ref', 'refs/check-kit/pr', 'HEAD']);
    expect(one.whole(at)).toBe(0);
    trapped(at, partial(at));

    expect(one.run(at)).toStrictEqual(one.refused);

    expect(readdirSync(at.base)).not.toContain('lazy-fetch');
  });
});
