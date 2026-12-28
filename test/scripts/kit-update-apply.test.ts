// Spec kit-update-apply, "The branch" and "The launcher": `pnpm kit:update <tag> --apply` as a process, on a starter with
// releases and an app on disk. The expected texts are typed from the spec, "The messages".
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

afterAll(fx.removeApps);

const app = (): fx.Harness => ku.copied(fa.mixed().dir);
const R1 =
  'give one kit release: pnpm kit:update template-v<x.y.z>. With --apply behind it, the update is put on a new branch.';
const R12 = `kit release ${kp.NEW} does not hold the update code. Take a newer release.`;
const R15 = 'git has no name and email for the commit. Set user.name and user.email, and run this again.';
const R17 =
  'behind --apply go at most 40 words of at most 200 characters, none of them empty and none with a control character.';
const n7 = (branch: string): ku.Ran =>
  ku.answered(1, [
    `kit:update: the branch ${branch} is there already. Look at it first; to make the update again, rename or delete it. No branch was made.`,
  ]);
const n8 = (word: string): ku.Ran =>
  ku.answered(1, [`kit:update: kit release ${kp.NEW} does not know ${word} behind --apply. Nothing was written.`]);

/** The files of the harness; `git.log` is there from the first `git` that a run starts. */
const harnessFiles = (at: fx.Harness): string[] => readdirSync(at.base);
const snapshot = (at: fx.Harness): string[] => ku.everyFile(fa.rootOf(at));

/** A commit that no branch has, to tell a branch that stayed from one that was moved. */
const otherCommit = (at: fx.Harness): string =>
  fx.git(at, fa.rootOf(at), ['commit-tree', 'HEAD^{tree}', '-m', 'other']);

describe('the commit on the branch', () => {
  test('kit-update-apply/AC-1: it differs from HEAD in exactly the paths of the actions, each with its mode and bytes', () => {
    const at = app();
    const { born, next } = fa.mixed();

    const ran = fa.apply(at);

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(fa.changedOn(at)).toStrictEqual(fa.MIXED_CHANGES);
    const wanted = fa.mixedBytes(born, next);
    expect([...wanted.keys()].sort()).toStrictEqual(
      fa.MIXED_CHANGES.filter((line) => !line.startsWith('D ')).map((line) => line.split(' ')[2]),
    );
    for (const [file, bytes] of wanted) expect([file, fa.blobOn(at, file)]).toStrictEqual([file, bytes]);
  });

  test('kit-update-apply/AC-2: HEAD is its only parent, the person of the configuration signs it, and the message is one', () => {
    const at = app();
    const head = fa.rev(at, 'HEAD');
    const started = Math.floor(Date.now() / 1000);

    const ran = fa.apply(at, { env: { GIT_AUTHOR_NAME: 'Env Person', GIT_COMMITTER_EMAIL: 'env@example.test' } });

    expect(ran.status).toBe(0);
    const of = (format: string) =>
      fx.git(at, fa.rootOf(at), ['log', '-1', `--format=${format}`, `refs/heads/${fa.BRANCH}`]);
    expect(of('%P')).toBe(head);
    expect(of('%an <%ae>')).toBe('Ann Dev <ann@example.test>');
    expect(of('%cn <%ce>')).toBe('Ann Dev <ann@example.test>');
    expect(of('%ad')).toBe(of('%cd'));
    expect(Number(of('%ct'))).toBeGreaterThanOrEqual(started);
    expect(Number(of('%ct'))).toBeLessThanOrEqual(Math.ceil(Date.now() / 1000));
    expect(of('%B')).toBe('chore(kit): update to template-v1.1.0');
    const message = path.join(at.base, 'message');
    writeFileSync(message, `${of('%B')}\n`);
    expect(spawnSync(process.execPath, [path.join(ku.ROOT, 'scripts/kit/commit-msg.mjs'), message]).status).toBe(0);
  });
});

interface Place {
  at: fx.Harness;
  root: string;
}

/** A linked worktree of the app, on a branch of its own above the commit of `work`. */
function linked(at: fx.Harness): Place {
  const root = path.join(at.base, 'linked');
  fx.git(at, fa.rootOf(at), ['worktree', 'add', '-q', '-b', 'linked', root]);
  return { at, root };
}

/** A clone of one commit deep, on `main` with `origin/main` there. */
function shallow(at: fx.Harness): Place {
  const root = path.join(at.base, 'shallow');
  fx.git(at, fa.rootOf(at), ['switch', '-q', 'main']);
  fa.commitFile(at, 'docs/on-main.md');
  fx.git(at, at.base, ['clone', '-q', '--depth', '1', `file://${fa.rootOf(at)}`, root]);
  fa.identify(at, root);
  expect(fx.git(at, root, ['rev-parse', '--is-shallow-repository'])).toBe('true');
  return { at, root };
}

const PLACES: Record<string, (at: fx.Harness) => Place> = {
  'a branch of its own': (at) => ({ at, root: fa.rootOf(at) }),
  main: (at) => {
    fx.git(at, fa.rootOf(at), ['switch', '-q', 'main']);
    return { at, root: fa.rootOf(at) };
  },
  'a linked worktree': linked,
  'a shallow clone': shallow,
};

/** Work that is not committed: changed, staged, both of these, and untracked, one of them where the kit adds a file. */
function uncommitted({ at, root }: Place): void {
  fa.write(root, 'docs/kit-note.md', 'uncommitted\n');
  fa.write(root, 'src/shared/own.ts', 'export const own = 2;\n');
  fa.write(root, 'docs/staged.md', 'staged\n');
  fx.git(at, root, ['add', 'src/shared/own.ts', 'docs/staged.md']);
  fa.write(root, 'docs/staged.md', 'staged, and changed again\n');
  fa.write(root, 'docs/added.md', 'untracked, where the kit adds a file\n');
}

/** Everything of the checkout and its git directory; a linked worktree has its files elsewhere. */
function everything({ at, root }: Place): string[] {
  const main = root === path.join(at.base, 'shallow') ? root : fa.rootOf(at);
  const elsewhere = root === main ? [] : ku.everyFile(root).map((line) => `linked:${line}`);
  return [...ku.everyFile(main), ...elsewhere];
}

describe('what stays', () => {
  test.each(Object.keys(PLACES))(
    'kit-update-apply/AC-3: on %s, only objects, the branch and its log are new',
    (name) => {
      const at = app();
      const place = PLACES[name]?.(at) ?? { at, root: '' };
      uncommitted(place);
      const before = everything(place);
      const head = fa.rev(at, 'HEAD', place.root);

      const ran = fa.apply(at, { root: place.root });

      expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
      const found = fa.difference(before, everything(place));
      expect(found.gone).toStrictEqual([]);
      // Beside the branch, the name of the text for the PR (spec kit-update-text); that one has no log.
      const text = ['.git/refs/kit-update-text/', `.git/refs/kit-update-text/${kp.NEW}`];
      expect(fa.newBesideObjects(found)).toStrictEqual([...fa.branchAndLog(), ...text].sort());
      expect(fa.rev(at, `refs/heads/${fa.BRANCH}^`, place.root)).toBe(head);
    },
  );
});

const everySection = fa.once(() => {
  const born = ku.published(
    kp.OLD,
    ku.files({
      'docs/dropped.md': kp.kit('dropped\n'),
      'src/shared/taken-over.ts': kp.seed('taken\n'),
      'docs/handed.md': kp.kit('handed\n'),
    }),
  );
  const withZod = (zod: string, auth = '1.7.30') =>
    fx.plain({ ...kp.PACKAGE, dependencies: { 'better-auth': auth, 'kit-ten': '0.1.0', zod } });
  const next = ku.published(
    kp.NEW,
    ku.files({
      'docs/kit-note.md': kp.kit('note of the kit, second\n'),
      'docs/added.md': kp.kit('added\n'),
      'db/migrations/002_more.sql': kp.kit('select 2;\n'),
      'src/shared/taken-over.ts': kp.kit('taken, second\n'),
      'docs/handed.md': kp.seed('handed, second\n'),
      'src/shared/roles.ts': kp.seed('roles, second\n'),
      '.kit/adopted-extensions.json': kp.kit(kp.adopted('review')),
      'package.json': kp.shared(withZod('4.7.0', '1.7.31')),
    }),
  );
  const own = {
    'src/shared/roles.ts': 'own roles\n',
    'docs/app-skills/review.md': 'own\n',
    'package.json': withZod('4.8.0'),
  };
  return fa.built({ born, next: [next], own }).base;
});

const SECTIONS = [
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
];

describe('the text', () => {
  test('kit-update-apply/AC-4: with a line in every section it is exactly that of the spec', () => {
    const at = ku.copied(everySection());
    fa.commitFile(at, 'docs/own-note.md');
    const [head, main] = [fa.rev(at, 'HEAD'), fa.rev(at, 'refs/remotes/origin/main')];

    const ran = fa.apply(at);

    const made = fa.rev(at, `refs/heads/${fa.BRANCH}`);
    expect(ran).toStrictEqual(
      ku.answered(0, [
        `kit:update: template-v1.0.0 to template-v1.1.0 is on the new branch kit-update/template-v1.1.0, commit ${made.slice(0, 7)}. Your own branch and files are as they were.`,
        `Made from: commit ${head.slice(0, 7)} of this app, with origin/main at ${main.slice(0, 7)} as last fetched. Changes that are not committed did not come along.`,
        '',
        ...SECTIONS,
        '',
        'Not finished yet. In a terminal of your own: git switch kit-update/template-v1.1.0. Then run the commands above, from top to bottom, and commit what they change.',
        'Open a PR with the text of: git show refs/kit-update-text/template-v1.1.0:pr.md',
        'What the kit changed in files that are yours: git show refs/kit-update-text/template-v1.1.0:seed-files.diff',
        'What the checks still say is solved in a commit of your own on that branch; the owner lands it.',
      ]),
    );
  });

  test('kit-update-apply/AC-5: with a block, stdout and exit code are those without --apply, and nothing changes', () => {
    const at = app();
    fa.commitFile(at, 'docs/kit-note.md', 'mine\n');
    const shownRun = ku.update(at);
    const before = snapshot(at);

    const ran = fa.apply(at);

    expect(shownRun.status).toBe(1);
    expect(shownRun.stdout).toContain('does not fit this app yet (blocks: 1). Nothing was written.');
    expect(ran).toStrictEqual(shownRun);
    expect(snapshot(at)).toStrictEqual(before);
  });
});

const PATCH = 'template-v1.1.1';

const olderPatch = fa.once(() => {
  const born = ku.published(kp.OLD, ku.files({ 'docs/kit-note.md': kp.kit('first\n') }));
  const next = ku.published(PATCH, ku.files({ 'docs/kit-note.md': kp.kit('second\n') }));
  return fa.built({ born, next: [next] }).base;
});

describe('a branch of this name', () => {
  test('kit-update-apply/AC-6: with that of v1.1.10, which starts the same, v1.1.1 is made', () => {
    const at = ku.copied(olderPatch());
    fx.git(at, fa.rootOf(at), ['branch', 'kit-update/template-v1.1.10']);

    const ran = fa.apply(at, { args: [PATCH, '--apply'] });

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(fa.kitBranches(at)).toStrictEqual([
      `refs/heads/kit-update/${PATCH}`,
      'refs/heads/kit-update/template-v1.1.10',
    ]);
  });

  test.each(['kit-update/template-v1.1.0', 'kit-update', 'kit-update/template-v1.1.0/x'])(
    'kit-update-apply/AC-6: %s there already gives N7 with its name, and stays',
    (name) => {
      const at = app();
      const other = otherCommit(at);
      fx.git(at, fa.rootOf(at), ['update-ref', `refs/heads/${name}`, other]);
      const before = snapshot(at);

      const ran = fa.apply(at);

      expect(ran).toStrictEqual(n7(name));
      expect(fa.rev(at, `refs/heads/${name}`)).toBe(other);
      expect(snapshot(at).filter((line) => !line.includes('.git/objects/'))).toStrictEqual(
        before.filter((line) => !line.includes('.git/objects/')),
      );
    },
  );

  test('kit-update-apply/AC-6: with only that of an older tag, the update is made', () => {
    const at = app();
    fx.git(at, fa.rootOf(at), ['branch', 'kit-update/template-v1.0.0']);

    const ran = fa.apply(at);

    expect(ran.status).toBe(0);
    expect(fa.kitBranches(at)).toStrictEqual([
      'refs/heads/kit-update/template-v1.0.0',
      'refs/heads/kit-update/template-v1.1.0',
    ]);
  });

  test.each(['kit-update/template-v1.1.0', 'kit-update'])(
    'kit-update-apply/AC-37: %s that appears at HEAD after the plan was made gives N7, and stays',
    (name) => {
      const at = app();
      const head = fa.rev(at, 'HEAD');
      const gitDir = path.join(fa.rootOf(at), '.git');
      // Just before git is asked to make the branch: the latest moment there is.
      fa.wrapGit(
        at,
        `case " $* " in *" update-ref --stdin "*) "$next" --git-dir '${gitDir}' update-ref refs/heads/${name} ${head};; esac`,
      );

      const ran = fa.apply(at);

      expect(ran).toStrictEqual(n7(name));
      expect(fa.kitBranches(at)).toStrictEqual([`refs/heads/${name}`]);
      expect(fa.rev(at, `refs/heads/${name}`)).toBe(head);
    },
  );
});

const twoNames = fa.once(() => {
  const born = ku.published(kp.OLD, ku.files({ 'README.md': kp.kit('kit readme\n') }));
  const next = ku.published(kp.NEW, ku.files({ 'README.md': kp.kit('kit readme, second\n') }));
  return fa.built({ born, next: [next], own: { 'README.MD': 'own readme\n' } }).base;
});

/** As `git init` does on a Mac: every new repository gets core.ignorecase=true. */
const asOnMac = (at: fx.Harness): void => {
  fa.wrapGit(
    at,
    `case " $* " in *" init "*) "$next" "$@" || exit $?; for last; do :; done
"$next" --git-dir "$last" config core.ignorecase true; echo init >> '${at.base}/as-on-mac'; exit 0;; esac`,
  );
};

describe('two names that a Mac reads as one', () => {
  test.each([
    {
      how: 'in the app',
      set: (at: fx.Harness) => fx.git(at, fa.rootOf(at), ['config', 'core.ignorecase', 'true']),
      intercepted: [],
    },
    { how: 'written by git init', set: asOnMac, intercepted: ['as-on-mac'] },
  ])('kit-update-apply/AC-36: with core.ignorecase=true $how, each file has its own content', (one) => {
    const { set, intercepted } = one;
    const at = ku.copied(twoNames());
    set(at);

    const ran = fa.apply(at);

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(fa.blobOn(at, 'README.md').toString()).toBe('kit readme, second\n');
    expect(fa.blobOn(at, 'README.MD').toString()).toBe('own readme\n');
    expect(harnessFiles(at).filter((file) => file === 'as-on-mac')).toStrictEqual(intercepted);
  });
});

const HOOK_NAMES = [
  ...['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg'],
  ...['commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update'],
  ...['proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc'],
  ...['post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'post-index-change'],
];

/** A program that writes down that it ran. */
function noting(at: fx.Harness, file: string, code = 0): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/sh\necho "$0" >> '${at.base}/ran.log'\nexit ${String(code)}\n`);
  chmodSync(file, 0o755);
  return file;
}

const hooksIn = (at: fx.Harness, dir: string): string => {
  for (const name of HOOK_NAMES) noting(at, path.join(dir, name));
  return dir;
};

type Settings = (at: fx.Harness) => [string, string][];
const SETTINGS: Record<string, Settings> = {
  'core.hooksPath': (at) => [['core.hooksPath', hooksIn(at, path.join(at.base, 'hooks'))]],
  'commit.gpgSign with a program': (at) => [
    ['commit.gpgSign', 'true'],
    ['gpg.program', noting(at, path.join(at.base, 'programs/gpg'), 1)],
  ],
  'core.fsmonitor': (at) => [['core.fsmonitor', noting(at, path.join(at.base, 'programs/monitor'))]],
  'core.autocrlf': () => [['core.autocrlf', 'true']],
};

const WHERE: Record<string, (at: fx.Harness, key: string, value: string) => void> = {
  'the app': (at, key, value) => void fx.git(at, fa.rootOf(at), ['config', key, value]),
  'the user': (at, key, value) => {
    const [section = '', name = ''] = key.split('.');
    appendFileSync(path.join(at.base, 'home/.gitconfig'), `[${section}]\n\t${name} = ${value}\n`);
  },
};

const ranLog = (at: fx.Harness): string => {
  const log = path.join(at.base, 'ran.log');
  return existsSync(log) ? readFileSync(log, 'utf8') : '';
};

/** The hooks do fire in this app: a plain update of a ref starts one. */
function hooksFire(at: fx.Harness): void {
  fx.git(at, fa.rootOf(at), ['update-ref', 'refs/probe', 'HEAD']);
  expect(ranLog(at)).toContain('reference-transaction');
  fx.git(at, fa.rootOf(at), ['update-ref', '-d', 'refs/probe']);
  rmSync(path.join(at.base, 'ran.log'));
}

function runsNothing(set: (at: fx.Harness) => void, control: (at: fx.Harness) => void = () => undefined): void {
  const at = app();
  const { born, next } = fa.mixed();
  fa.systemGit(at);
  set(at);
  control(at);

  const ran = fa.apply(at);

  expect(ranLog(at)).toBe('');
  expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
  for (const [file, bytes] of fa.mixedBytes(born, next)) {
    expect([file, fa.blobOn(at, file)]).toStrictEqual([file, bytes]);
  }
  const commit = execFileSync('git', ['-C', fa.rootOf(at), 'cat-file', 'commit', `refs/heads/${fa.BRANCH}`]);
  expect(commit.toString()).not.toContain('gpgsig');
}

describe('hooks and programs of the app and the user', () => {
  test('kit-update-apply/AC-7: a hook for every event in .git/hooks does not run', () => {
    runsNothing((at) => void hooksIn(at, path.join(fa.rootOf(at), '.git/hooks')), hooksFire);
  });

  const cases = Object.keys(SETTINGS).flatMap((setting) => Object.keys(WHERE).map((where) => ({ setting, where })));

  test.each(cases)('kit-update-apply/AC-7: $setting in the configuration of $where runs nothing', (one) => {
    const set = (at: fx.Harness): void => {
      for (const [key, value] of SETTINGS[one.setting]?.(at) ?? []) WHERE[one.where]?.(at, key, value);
    };
    runsNothing(set, one.setting === 'core.hooksPath' ? hooksFire : undefined);
  });
});

const recording = fa.once(() => {
  const files = ku.files({
    [fa.APPLY]: kp.kit(ku.recorder('apply')),
    [ku.SHOW]: kp.kit(ku.recorder('show')),
  });
  return fa.built({ born: ku.published(kp.OLD), next: [ku.published(kp.NEW, files)] }).base;
});

const RECORD = z.looseObject({ argv: z.array(z.string()), env: z.array(z.string()) });

function recorded(at: fx.Harness, args: readonly string[]) {
  const env = { GH_TOKEN: 'a-token', GIT_DIR: path.join(at.base, 'nowhere'), NODE_OPTIONS: '--no-warnings' };
  const ran = fa.apply(at, { args, env });
  const runs = readFileSync(path.join(at.base, 'mark-runs'), 'utf8');
  return { ran, runs, record: RECORD.parse(JSON.parse(ku.markOf(at) ?? '')) };
}

describe('which code the launcher starts', () => {
  test.each([
    { what: 'nothing behind --apply', words: [] },
    { what: '--take-kit docs/x.md behind it', words: ['--take-kit', 'docs/x.md'] },
  ])('kit-update-apply/AC-13: with $what it starts only kit-plan-apply.mjs, as the contract says', ({ words }) => {
    const at = ku.copied(recording());
    const starter = ku.starterDir(at.base);

    const { ran, runs, record } = recorded(at, [kp.NEW, '--apply', ...words]);

    expect(ran).toStrictEqual(ku.answered(0, ['kit:update: recorded by apply']));
    expect(runs).toBe('apply\n');
    expect(record.env).toStrictEqual(['PATH', 'TMPDIR']);
    const releases = record.argv[7] ?? '';
    expect(releases.startsWith(path.join(at.base, 'tmp') + path.sep)).toBe(true);
    expect(record.argv[12]).toMatch(/^--as=Ann Dev <ann@example\.test> \d+ [+-]\d{4}$/);
    expect(record.argv.toSpliced(12, 1)).toStrictEqual([
      ...['--app', path.join(fa.rootOf(at), '.git')],
      ...['--main', fa.rev(at, 'refs/remotes/origin/main')],
      ...['--head', fa.rev(at, 'HEAD')],
      ...['--releases', releases],
      ...['--from', ku.revision(starter, `${kp.OLD}^{commit}`)],
      ...['--to', ku.revision(starter, `${kp.NEW}^{commit}`)],
      '--',
      ...words,
    ]);
  });

  test('kit-update-apply/AC-13: without --apply only kit-plan-show.mjs runs', () => {
    const at = ku.copied(recording());

    const { ran, runs } = recorded(at, [kp.NEW]);

    expect(ran).toStrictEqual(ku.answered(0, ['kit:update: recorded by show']));
    expect(runs).toBe('show\n');
  });
});

describe('the arguments', () => {
  test.each(
    kp.titled([
      ['--apply without a tag', ['--apply']],
      ['--apply before the tag', ['--apply', kp.NEW]],
      ['--apply=1', [kp.NEW, '--apply=1']],
      ['--Apply', [kp.NEW, '--Apply']],
      ['another word between the tag and --apply', [kp.NEW, 'x', '--apply']],
    ]),
  )('kit-update-apply/AC-14: %s gives R1 and starts no git', (_what, [, args]) => {
    const at = app();

    expect(fa.apply(at, { args })).toStrictEqual(ku.refused(R1));
    expect(harnessFiles(at)).not.toContain('git.log');
  });

  test.each(
    kp.titled([
      ['--take-kit docs/x.md', ['--take-kit', 'docs/x.md']],
      ['a second --apply', ['--apply']],
      ['x', ['x']],
    ]),
  )('kit-update-apply/AC-39: %s behind --apply gives N8 with the first word, and nothing changes', (_w, [, words]) => {
    const at = app();
    const before = snapshot(at);

    expect(fa.apply(at, { args: [kp.NEW, '--apply', ...words] })).toStrictEqual(n8(words[0]));
    expect(snapshot(at)).toStrictEqual(before);
  });

  test.each(
    kp.titled([
      ['41 words', Array.from({ length: 41 }, () => 'x')],
      ['a word of 201 characters', ['x'.repeat(201)]],
      ['an empty word', ['']],
      ['a word with a newline', ['a\nb']],
      ['a word with an escape character', ['a\u001bb']],
      ['a bad word behind a good one', ['x', '']],
    ]),
  )('kit-update-apply/AC-40: %s gives R17 and starts no git', (_what, [, words]) => {
    const at = app();

    expect(fa.apply(at, { args: [kp.NEW, '--apply', ...words] })).toStrictEqual(ku.refused(R17));
    expect(harnessFiles(at)).not.toContain('git.log');
  });

  const long = Array.from({ length: 40 }, (_, at) => `w${String(at)}-`.padEnd(200, 'x'));

  test.each(
    kp.titled2([
      ['40 words of 200 characters', long, long[0] ?? ''],
      ['a word with a space', ['a b'], 'a b'],
      ['a word with $', ['$HOME'], '$HOME'],
      ['a word with é', ['é'], '\\u{e9}'],
      // 200 characters and 400 code units.
      ['a word of 200 emoji', ['\u{1f600}'.repeat(200)], '\\u{1f600}'.repeat(200)],
    ]),
  )('kit-update-apply/AC-40: %s goes to the release, which gives N8', (_what, _other, [, words, first]) => {
    const at = app();

    expect(fa.apply(at, { args: [kp.NEW, '--apply', ...words] })).toStrictEqual(n8(first));
  });
});

/** The mixed update, where the configuration of the app holds only these of the name and email. */
function identified(keep: readonly string[]): fx.Harness {
  const at = app();
  for (const key of ['user.name', 'user.email'].filter((one) => !keep.includes(one))) {
    fx.git(at, fa.rootOf(at), ['config', '--unset', key]);
  }
  return at;
}

// Neither may come from the environment of the run.
const ENVIRONMENT = { EMAIL: 'env@example.test', GIT_COMMITTER_NAME: 'Env', GIT_COMMITTER_EMAIL: 'env@example.test' };

describe('the name and email of the commit', () => {
  const HALVES = kp.titled([
    ['only a name', ['user.name']],
    ['only an email', ['user.email']],
    ['neither', []],
  ]);

  test.each(HALVES)('kit-update-apply/AC-15: with %s, --apply gives R15 without a fetch', (_what, [, keep]) => {
    const at = identified(keep);

    expect(fa.apply(at, { env: ENVIRONMENT })).toStrictEqual(ku.refused(R15));
    expect(fx.fetches(at)).toStrictEqual([]);
  });

  test.each(HALVES)('kit-update-apply/AC-15: with %s, the plan is shown without --apply', (_what, [, keep]) => {
    const at = identified(keep);

    const ran = ku.update(at);

    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain('kit:update: template-v1.0.0 to template-v1.1.0 fits this app.');
  });

  test('the git of the harness does not read the name and email of the machine', () => {
    const at = app();
    const system = path.join(at.base, 'system.gitconfig');
    writeFileSync(system, '[user]\n\tname = Machine\n\temail = machine@example.test\n');
    // As kit-update.mjs calls git: without the GIT_* variables of the harness.
    const env = { PATH: '/usr/bin:/bin', HOME: path.join(at.base, 'home'), GIT_CONFIG_SYSTEM: system };
    const nameFrom = (git: string) =>
      spawnSync(git, ['config', '--get', 'user.name'], { cwd: at.base, env, encoding: 'utf8' }).stdout;

    expect(nameFrom('/usr/bin/git')).toBe('Machine\n');
    expect(nameFrom(path.join(at.base, 'bin/git'))).toBe('');
  });

  test('kit-update-apply/AC-15: both only in the configuration of the app are those of the commit', () => {
    const at = app();
    fx.git(at, fa.rootOf(at), ['config', 'user.name', '-Only App']);
    fx.git(at, fa.rootOf(at), ['config', 'user.email', 'only@app.test']);

    const ran = fa.apply(at);

    expect(ran.status).toBe(0);
    const of = fx.git(at, fa.rootOf(at), ['log', '-1', '--format=%an <%ae> %cn <%ce>', `refs/heads/${fa.BRANCH}`]);
    expect(of).toBe('-Only App <only@app.test> -Only App <only@app.test>');
  });
});

const PERSON_CONFIG = '[user]\n\tname = Only User\n\temail = only@user.test\n';

/** Where the user can keep a name and email, outside the app. */
const USER_FILES: Record<string, (at: fx.Harness) => Record<string, string>> = {
  '~/.gitconfig': (at) => {
    appendFileSync(path.join(at.base, 'home/.gitconfig'), PERSON_CONFIG);
    return {};
  },
  '$XDG_CONFIG_HOME/git/config': (at) => {
    fa.write(path.join(at.base, 'xdg'), 'git/config', PERSON_CONFIG);
    return { XDG_CONFIG_HOME: path.join(at.base, 'xdg') };
  },
};

describe('the name and email of the user', () => {
  test.each(Object.keys(USER_FILES))('kit-update-apply/AC-48: only in %s, they are those of the commit', (where) => {
    const at = identified([]);
    const env = USER_FILES[where]?.(at) ?? {};

    const ran = fa.apply(at, { env });

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    const of = fx.git(at, fa.rootOf(at), ['log', '-1', '--format=%an <%ae> %cn <%ce>', `refs/heads/${fa.BRANCH}`]);
    expect(of).toBe('Only User <only@user.test> Only User <only@user.test>');
  });
});

describe('a new release without the entry that writes', () => {
  const template = fa.once(() => {
    const next = ku.published(kp.NEW, fx.without<kp.File>(ku.files(), fa.APPLY));
    return fa.built({ born: ku.published(kp.OLD), next: [next] }).base;
  });

  test('kit-update-apply/AC-16: with --apply it gives R12', () => {
    const at = ku.copied(template());

    expect(fa.apply(at)).toStrictEqual(ku.refused(R12));
  });

  test('kit-update-apply/AC-16: without --apply its plan is shown', () => {
    const at = ku.copied(template());

    const ran = ku.update(at);

    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain('kit:update: template-v1.0.0 to template-v1.1.0 fits this app.');
  });
});
