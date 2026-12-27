// Spec kit-update-text, "Where the text is": what `--apply` stores in the git directory of the app, beside the branch.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

afterAll(fx.removeApps);

const TEXT_REF = `refs/kit-update-text/${kp.NEW}`;
const BRANCH_REF = `refs/heads/${fa.BRANCH}`;
const PR = `Open a PR with the text of: git show ${TEXT_REF}:pr.md`;
const DIFFERENCE = `What the kit changed in files that are yours: git show ${TEXT_REF}:seed-files.diff`;
const AFTER = 'What the checks still say is solved in a commit of your own on that branch; the owner lands it.';
const SCOPED = '- Run `pnpm add @scope/pkg`.';
// Put together: the secrets check refuses a whole connection string.
const CONNECTION = ['postgres:/', '/app_user:', 'some-word', '@', 'db.example.test:5432/app'].join('');
const STEPS = `${SCOPED}\n- Set the address to ${CONNECTION}.`;
const NOTES = `# Release notes\n\n## [1.1.0] - 2026-01-01\n\n### Added\n\n- x\n\n### When updating\n\n${STEPS}\n`;

const LOGO = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x0a]);
const binary = (text: Buffer): kp.File => ({ cls: 'seed', text });
/** The seed files that the kit changes, deletes and leaves; the order is that of their paths. */
const CHANGED_SEEDS = ['public/logo.bin', 'src/app/changed.ts', 'src/app/deleted.ts', 'src/app/edited.ts'];

const template = fa.once(() => {
  const born = ku.published(
    kp.OLD,
    ku.files({
      'public/logo.bin': binary(LOGO),
      'src/app/changed.ts': kp.seed('one\ntwo\nthree\n'),
      'src/app/deleted.ts': kp.seed('gone of the kit\n'),
      'src/app/edited.ts': kp.seed('born\n'),
      'src/app/same.ts': kp.seed('same\n'),
    }),
  );
  const next = ku.published(
    kp.NEW,
    ku.files({
      '.kit/release-notes.md': kp.kit(NOTES),
      'public/logo.bin': binary(Buffer.concat([LOGO, Buffer.from([1])])),
      'src/app/changed.ts': kp.seed('one\nTWO\nthree\nfour\n'),
      'src/app/edited.ts': kp.seed('next\n'),
      'src/app/same.ts': kp.seed('same\n'),
    }),
  );
  return fa.built({ born, next: [next], own: { 'src/app/edited.ts': 'APP-OWN-LINE\n' } }).base;
});

const plainTemplate = fa.once(() => {
  const born = ku.published(kp.OLD);
  const next = ku.published(kp.NEW, ku.files({ 'docs/kit-note.md': kp.kit('note of the kit, second\n') }));
  return fa.built({ born, next: [next] }).base;
});

const app = (): fx.Harness => ku.copied(template());

/** `git <args>` of the system in a checkout, so no wrapper of a case is in the way. */
const git = (at: fx.Harness, args: readonly string[], root = fa.rootOf(at)) =>
  spawnSync('/usr/bin/git', ['-C', root, ...args], { env: at.env, encoding: 'utf8' });

const shownOf = (at: fx.Harness, name: string, root?: string): string => {
  const run = git(at, ['show', name], root);
  expect({ name, status: run.status, stderr: run.stderr }).toStrictEqual({ name, status: 0, stderr: '' });
  return run.stdout;
};

const refs = (at: fx.Harness): string[] =>
  git(at, ['for-each-ref', '--format=%(refname) %(objectname)'])
    .stdout.split('\n')
    .filter((line) => line !== '');

const namesOf = (at: fx.Harness): string[] =>
  refs(at)
    .map((line) => line.split(' ')[0] ?? '')
    .filter((name) => name.includes('kit-update'));

const treeNames = (at: fx.Harness): string[] => git(at, ['ls-tree', '--name-only', TEXT_REF]).stdout.split('\n');

function applied(at: fx.Harness, how: ku.How = {}): string[] {
  const ran = fa.apply(at, how);
  expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
  return ran.stdout.trimEnd().split('\n');
}

describe('the two names', () => {
  test('kit-update-text/AC-1: the text is a tree of two files, beside the commit of the branch', () => {
    const at = ku.copied(fa.mixed().dir);
    const head = fa.rev(at, 'HEAD');

    applied(at);

    expect(git(at, ['cat-file', '-t', TEXT_REF]).stdout).toBe('tree\n');
    expect(treeNames(at)).toStrictEqual(['pr.md', 'seed-files.diff', '']);
    expect(shownOf(at, `${TEXT_REF}:pr.md`).split('\n')[0]).toBe(`## Kit update ${kp.OLD} to ${kp.NEW}`);
    expect(fa.rev(at, `${BRANCH_REF}^`)).toBe(head);
    expect(git(at, ['log', '-1', '--format=%B', BRANCH_REF]).stdout).toBe(`chore(kit): update to ${kp.NEW}\n\n`);
    for (const [file, bytes] of fa.mixedBytes(fa.mixed().born, fa.mixed().next))
      expect([file, fa.blobOn(at, file)]).toStrictEqual([file, bytes]);
  });

  test.each(['the main checkout', 'a linked worktree'])(
    'kit-update-text/AC-1: made from %s, both files are read in the main checkout and a linked worktree',
    (place) => {
      const at = app();
      const linked = path.join(at.base, 'linked');
      fx.git(at, fa.rootOf(at), ['worktree', 'add', '-q', '-b', 'side', linked]);

      applied(at, place === 'a linked worktree' ? { root: linked } : {});

      for (const file of ['pr.md', 'seed-files.diff']) {
        const name = `${TEXT_REF}:${file}`;
        expect(shownOf(at, name, linked)).toBe(shownOf(at, name));
      }
    },
  );
});

/** A tree as an earlier try could have left it under the name of the text. */
function earlierText(at: fx.Harness): string {
  const blob = execFileSync('/usr/bin/git', ['-C', fa.rootOf(at), 'hash-object', '-w', '--stdin'], {
    input: 'earlier\n',
    encoding: 'utf8',
  }).trim();
  const tree = execFileSync('/usr/bin/git', ['-C', fa.rootOf(at), 'mktree'], {
    input: `100644 blob ${blob}\tpr.md\n`,
    encoding: 'utf8',
  }).trim();
  fx.git(at, fa.rootOf(at), ['update-ref', TEXT_REF, tree]);
  return tree;
}

const unfinished = `✗ kit:update: the update code of ${kp.NEW} could not finish. A branch kit-update/${kp.NEW} that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.\n`;
const R16: ku.Ran = { status: 1, stdout: '', stderr: unfinished };
const N7 = ku.answered(1, [
  `kit:update: the branch ${fa.BRANCH} is there already. Look at it first; to make the update again, rename or delete it. No branch was made.`,
]);

const reachedMark = (at: fx.Harness): string => path.join(at.base, 'reached');

/** A `git` whose update-ref runs `instead`, after it wrote that it was reached. */
const atUpdateRef = (at: fx.Harness, instead: string): void => {
  fa.wrapGit(
    at,
    `case " $* " in *" update-ref "*) echo reached > '${reachedMark(at)}'; base='${at.base}'\n${instead};; esac`,
  );
};

interface Way {
  /** Puts it in the way; the wrapper of git comes last. */
  put: (at: fx.Harness) => void;
  ran: ku.Ran;
}

const WAYS: Record<string, Way> = {
  'a branch that appears after the plan': {
    put: (at) => {
      earlierText(at);
      const gitDir = path.join(fa.rootOf(at), '.git');
      atUpdateRef(at, `/usr/bin/git --git-dir '${gitDir}' update-ref ${BRANCH_REF} ${fa.rev(at, 'HEAD')}`);
    },
    ran: N7,
  },
  'a lock on the name of the text': {
    put: (at) => {
      const lock = path.join(fa.rootOf(at), '.git', `${TEXT_REF}.lock`);
      mkdirSync(path.dirname(lock), { recursive: true });
      writeFileSync(lock, '');
      atUpdateRef(at, ':');
    },
    ran: R16,
  },
  'a name in the way at refs/kit-update-text': {
    put: (at) => {
      fx.git(at, fa.rootOf(at), ['update-ref', 'refs/kit-update-text', 'HEAD']);
      atUpdateRef(at, ':');
    },
    ran: R16,
  },
  'a name below that of the text': {
    put: (at) => {
      fx.git(at, fa.rootOf(at), ['update-ref', `${TEXT_REF}/x`, 'HEAD']);
      atUpdateRef(at, ':');
    },
    ran: R16,
  },
  'a git that gives update-ref half of its input': {
    put: (at) => {
      atUpdateRef(
        at,
        `cat > "$base/whole"; head -c $(($(wc -c < "$base/whole") / 2)) "$base/whole" | "$next" "$@"; exit $?`,
      );
    },
    ran: R16,
  },
  'a git that gives update-ref its input without the last line': {
    put: (at) => {
      atUpdateRef(at, `head -n -1 | "$next" "$@"; exit $?`);
    },
    ran: R16,
  },
};

describe('neither name, or both', () => {
  test.each(Object.entries(WAYS))('kit-update-text/AC-2: with %s no name is made or moved', (name, way) => {
    const at = app();
    way.put(at);
    const before = refs(at);

    const ran = fa.apply(at);

    expect(ran).toStrictEqual(way.ran);
    const meanwhile = name === 'a branch that appears after the plan' ? [`${BRANCH_REF} ${fa.rev(at, 'HEAD')}`] : [];
    expect(refs(at)).toStrictEqual([...before, ...meanwhile].sort());
    expect(existsSync(reachedMark(at))).toBe(true);
  });

  test('kit-update-text/AC-2: with a git that ends with 0 and made only the branch, the update is not called made', () => {
    const at = app();
    atUpdateRef(at, `grep -v '^update ' | "$next" "$@"; exit $?`);

    const ran = fa.apply(at);

    expect(existsSync(reachedMark(at))).toBe(true);
    expect(ran).toStrictEqual(R16);
    const made = refs(at).map((line) => line.split(' ')[0]);
    expect([made.includes(BRANCH_REF), made.includes(TEXT_REF)]).toStrictEqual([true, false]);
  });

  test('kit-update-text/AC-3: a text of an earlier try is overwritten, and the branch name is not ambiguous', () => {
    const at = app();
    const earlier = earlierText(at);

    applied(at);

    expect(fa.rev(at, TEXT_REF)).not.toBe(earlier);
    expect(treeNames(at)).toStrictEqual(['pr.md', 'seed-files.diff', '']);
    const parsed = git(at, ['rev-parse', fa.BRANCH]);
    expect([parsed.stdout.trim(), parsed.stderr]).toStrictEqual([fa.rev(at, BRANCH_REF), '']);
    const switched = git(at, ['switch', fa.BRANCH]);
    expect(switched.status).toBe(0);
    expect(switched.stderr).not.toContain('ambiguous');
    expect(git(at, ['symbolic-ref', 'HEAD']).stdout.trim()).toBe(BRANCH_REF);
  });

  test('kit-update-text/AC-38: with only the branch --apply gives N7, and after it is renamed both names', () => {
    const at = app();
    fx.git(at, fa.rootOf(at), ['branch', fa.BRANCH]);
    const before = refs(at);

    expect(fa.apply(at)).toStrictEqual(N7);
    expect(refs(at)).toStrictEqual(before);

    fx.git(at, fa.rootOf(at), ['branch', '-m', fa.BRANCH, 'old']);
    applied(at);

    expect(namesOf(at)).toStrictEqual([BRANCH_REF, TEXT_REF]);
    expect(treeNames(at)).toStrictEqual(['pr.md', 'seed-files.diff', '']);
  });

  test('kit-update-text/AC-38: with only the text --apply gives both names', () => {
    const at = app();
    const earlier = earlierText(at);

    applied(at);

    expect(namesOf(at)).toStrictEqual([BRANCH_REF, TEXT_REF]);
    expect(fa.rev(at, TEXT_REF)).not.toBe(earlier);
    expect(shownOf(at, `${TEXT_REF}:pr.md`)).toContain(`## Kit update ${kp.OLD} to ${kp.NEW}`);
  });
});

describe('the last lines', () => {
  test('kit-update-text/AC-4: with a changed seed file they name the text and the difference', () => {
    const lines = applied(app());

    expect(lines.slice(-3)).toStrictEqual([PR, DIFFERENCE, AFTER]);
    expect(lines.at(-4)).toContain('Not finished yet.');
  });

  test('kit-update-text/AC-4: without one they name only the text', () => {
    const at = ku.copied(plainTemplate());

    const lines = applied(at);

    expect(lines.slice(-2)).toStrictEqual([PR, AFTER]);
    expect(lines.at(-3)).toContain('Not finished yet.');
    expect(lines.join('\n')).not.toContain('seed-files.diff');
    expect(shownOf(at, `${TEXT_REF}:seed-files.diff`)).toBe('');
  });
});

/** The names of the blobs differ per repository in how short they are written. */
const unindexed = (diff: string): string => diff.replace(/^index .*\n/gm, '');

/** The difference between the two releases in the seed files, from the starter itself. */
const between = (at: fx.Harness, ...more: string[]): string =>
  execFileSync(
    '/usr/bin/git',
    [
      '--git-dir',
      ku.starterDir(at.base),
      'diff-tree',
      '-r',
      '--no-renames',
      ...more,
      kp.OLD,
      kp.NEW,
      '--',
      ...CHANGED_SEEDS,
    ],
    { env: at.env, encoding: 'utf8' },
  );

describe('the difference', () => {
  test('kit-update-text/AC-10: it is that of the two releases, and holds nothing of the app', () => {
    const at = app();

    applied(at);

    const diff = shownOf(at, `${TEXT_REF}:seed-files.diff`);
    expect(unindexed(diff)).toBe(unindexed(between(at, '-p')));
    expect(diff.split('\n').filter((line) => line.startsWith('diff --git '))).toStrictEqual(
      CHANGED_SEEDS.map((file) => `diff --git a/${file} b/${file}`),
    );
    expect(diff).toContain('\n-two\n+TWO\n');
    expect(diff).toContain('deleted file mode 100644');
    expect(diff).toContain('Binary files a/public/logo.bin and b/public/logo.bin differ');
    expect(diff).not.toContain('APP-OWN-LINE');
    expect(diff).not.toContain('same.ts');
  });

  test('kit-update-text/AC-10: the list in the text counts the lines of the difference', () => {
    const at = app();

    applied(at);

    const counted = between(at, '--numstat')
      .trimEnd()
      .split('\n')
      .map((line) => {
        const [added = '', removed = '', file = ''] = line.split('\t');
        return added === '-' ? `${file} (binary)` : `${file} +${added} -${removed}`;
      });
    expect(counted).toContain('src/app/changed.ts +2 -1');
    expect(shownOf(at, `${TEXT_REF}:pr.md`)).toContain(`\n\`\`\`\n${counted.join('\n')}\n\`\`\`\n`);
  });

  test('kit-update-text/AC-11: no program or setting of the configuration changes it or runs', () => {
    const plain = app();
    applied(plain);
    const wanted = shownOf(plain, `${TEXT_REF}:seed-files.diff`);
    const at = app();
    const mark = path.join(at.base, 'ran');
    const program = path.join(at.base, 'program.sh');
    writeFileSync(program, `#!/bin/sh\necho ran >> '${mark}'\n`);
    chmodSync(program, 0o755);
    const settings = `[diff]\n\texternal = ${program}\n\tnoprefix = true\n[color]\n\tui = always\n`;
    writeFileSync(path.join(at.base, 'home/.gitconfig'), settings, { flag: 'a' });
    writeFileSync(path.join(fa.rootOf(at), '.git/config'), settings, { flag: 'a' });
    fa.systemGit(at);

    applied(at);

    expect(existsSync(mark)).toBe(false);
    const made = git(at, ['cat-file', 'blob', `${TEXT_REF}:seed-files.diff`]).stdout;
    expect(unindexed(made)).toBe(unindexed(wanted));
    expect(made).toContain('diff --git a/src/app/changed.ts b/src/app/changed.ts');
  });
});

describe('a command with a space in it', () => {
  test('kit-update-text/AC-37: the block holds both quieted, and the command above it gives them as they were', () => {
    const at = app();

    applied(at);

    const lines = shownOf(at, `${TEXT_REF}:pr.md`).split('\n');
    const command = `git show kit-update/${kp.NEW}:.kit/release-notes.md`;
    expect(lines).toContain(`Copy a command from the text itself, not from here: ${command}`);
    expect(lines).toContain('- Run `pnpm add @ scope/pkg`.');
    expect(lines).toContain(`- Set the address to ${CONNECTION.replace('@', '@ ')}.`);
    const literal = shownOf(at, `kit-update/${kp.NEW}:.kit/release-notes.md`);
    expect(literal).toContain(SCOPED);
    expect(literal).toContain(CONNECTION);
  });
});

const noted = fa.once(() => {
  const withZod = (zod: string, auth = '1.7.30') =>
    fx.plain({ ...kp.PACKAGE, dependencies: { 'better-auth': auth, 'kit-ten': '0.1.0', zod } });
  const born = ku.published(kp.OLD);
  const next = ku.published(
    kp.NEW,
    ku.files({
      '.kit/adopted-extensions.json': kp.kit(kp.adopted('review')),
      'package.json': kp.shared(withZod('4.7.0', '1.7.31')),
    }),
  );
  const own = { 'docs/app-skills/review.md': 'own\n', 'package.json': withZod('4.8.0') };
  return fa.built({ born, next: [next], own }).base;
});

describe('the notes of the plan', () => {
  test('kit-update-text/AC-5: those of a real run stand in the stored text', () => {
    const at = ku.copied(noted());

    const printed = applied(at);

    const notes = [
      'docs/app-skills/review.md: the kit took over an addition to review. Look whether yours can go.',
      'package.json: zod becomes 4.8.0, the higher one. You had 4.8.0, the kit has 4.7.0.',
    ];
    for (const note of notes) expect(printed).toContain(`- ${note}`);
    const block = ['### Chosen in this update', '```', ...notes, '```'].join('\n');
    expect(shownOf(at, `${TEXT_REF}:pr.md`)).toContain(`\n${block}\n`);
  });
});

/** The ids of the three objects of the text, which only their content gives: those of a run on another copy. */
function textObjects(copy: () => fx.Harness): Record<string, string> {
  const at = copy();
  applied(at);
  return {
    'the tree': fa.rev(at, TEXT_REF),
    'pr.md': fa.rev(at, `${TEXT_REF}:pr.md`),
    'seed-files.diff': fa.rev(at, `${TEXT_REF}:seed-files.diff`),
  };
}

const looseObject = (type: string, content: Buffer): Buffer =>
  deflateSync(Buffer.concat([Buffer.from(`${type} ${String(content.length)}\0`), content]));

const EMPTY_FILE = Buffer.alloc(0);
const OTHER_BLOB = looseObject('blob', Buffer.from('other\n'));
const OTHER_TREE = looseObject('tree', Buffer.concat([Buffer.from('100644 other\0'), Buffer.alloc(20, 1)]));

/** Puts these bytes where the app holds the object. */
function holds(at: fx.Harness, oid: string, bytes: Buffer): void {
  const file = path.join(fa.rootOf(at), '.git/objects', oid.slice(0, 2), oid.slice(2));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

describe('an object of the text that the app holds damaged', () => {
  const withDifference = fa.once(() => textObjects(app));
  const withoutDifference = fa.once(() => textObjects(() => ku.copied(plainTemplate())));
  // Each fixture runs the whole update once; its time does not count for a case.
  beforeAll(() => {
    withDifference();
    withoutDifference();
  }, 60_000);

  const cases = [
    { what: 'pr.md', how: 'empty', bytes: EMPTY_FILE, difference: true },
    { what: 'pr.md', how: 'with other content', bytes: OTHER_BLOB, difference: true },
    { what: 'seed-files.diff', how: 'empty', bytes: EMPTY_FILE, difference: true },
    { what: 'seed-files.diff', how: 'with other content', bytes: OTHER_BLOB, difference: true },
    { what: 'seed-files.diff', how: 'empty', bytes: EMPTY_FILE, difference: false },
    { what: 'seed-files.diff', how: 'with other content', bytes: OTHER_BLOB, difference: false },
    { what: 'the tree', how: 'empty', bytes: EMPTY_FILE, difference: true },
    { what: 'the tree', how: 'with other content', bytes: OTHER_TREE, difference: true },
  ];

  test.each(cases)(
    'kit-update-apply/AC-47: that of $what of the text (a difference: $difference), $how, gives R16 and no name',
    ({ what, bytes, difference }) => {
      const at = difference ? app() : ku.copied(plainTemplate());
      holds(at, (difference ? withDifference() : withoutDifference())[what] ?? '', bytes);
      const before = refs(at);

      const ran = fa.apply(at);

      expect(ran).toStrictEqual(R16);
      expect(refs(at)).toStrictEqual(before);
      expect(namesOf(at)).toStrictEqual([]);
    },
  );
});

describe('a symbolic ref under the name of the text', () => {
  // Outside refs/heads, where git takes a tree, so nothing but the command keeps it where it is.
  test.each(['there', 'not there'])(
    'kit-update-text/AC-2: the ref it points to does not move, when that is %s',
    (target) => {
      const at = app();
      const root = fa.rootOf(at);
      if (target === 'there') fx.git(at, root, ['update-ref', 'refs/kept/own', 'HEAD']);
      fx.git(at, root, ['symbolic-ref', TEXT_REF, 'refs/kept/own']);
      const kept = () => refs(at).filter((line) => line.startsWith('refs/kept/'));
      const before = kept();

      applied(at);

      expect(kept()).toStrictEqual(before);
      expect(git(at, ['symbolic-ref', '-q', TEXT_REF]).status).toBe(1);
      expect(git(at, ['cat-file', '-t', TEXT_REF]).stdout).toBe('tree\n');
    },
  );
});
