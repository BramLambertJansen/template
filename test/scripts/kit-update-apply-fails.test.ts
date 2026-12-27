// Spec kit-update-apply, "When something goes wrong": a release, a `git` or update code that fails on the way, and what is
// left of the app and the temporary folder. Each case runs once; its test and that of AC-12 look at the same run.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

afterAll(fx.removeApps);

const COMPARE = 'scripts/kit/kit-compare.mjs';

const unfinished = (tag: string): ku.Ran => ({
  status: 1,
  stdout: '',
  stderr: `✗ kit:update: the update code of ${tag} could not finish. A branch kit-update/${tag} that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. Still the same: look in .kit/release-notes.md of ${ku.STARTER} whether another release has to come first; otherwise report it as a kit lesson.\n`,
});

/** What the new releases change: a dropped file, one that becomes the app's, and a new seed file. */
const CHANGED: kp.Files = {
  'docs/kit-note.md': kp.kit('note of the kit, second\n'),
  'docs/handed.md': kp.seed('handed, second\n'),
  'src/shared/new-seed.ts': kp.seed('export const seeded = 1;\n'),
};

/** The kit-compare.mjs of this repository, that marks and runs `body` when it is started as a process. */
function compareThat(body: string): kp.File {
  const real = readFileSync(path.join(ku.SCRIPTS, 'kit-compare.mjs'), 'utf8');
  const main = /^if \(import\.meta\.main\) \{$/m;
  if (!main.test(real)) throw new Error('kit-compare.mjs has no block for a process');
  // The script stands in `<base>/tmp/<temporary folder>/scripts/kit/`: the launcher's own place, whatever --app is.
  const mark = "markFile(markPath(process.argv[1], '../../../../../mark'), 'ran');";
  const edited = real.replace(main, () => `if (import.meta.main) {\n  ${mark}\n  ${body}`);
  return kp.kit(
    `import { writeFileSync as markFile } from 'node:fs';\nimport { join as markPath } from 'node:path';\n${edited}`,
  );
}

const changed = (tag: string, more: kp.Files = {}): ku.Published =>
  ku.published(tag, ku.files({ ...CHANGED, ...more }));

interface Case {
  release: (tag: string) => ku.Published;
  /** Changes what the run meets. */
  before?: (at: fx.Harness) => void;
}

const compareCase = (body: string): Case => ({ release: (tag) => changed(tag, { [COMPARE]: compareThat(body) }) });

const COMPARES: Record<string, Case> = {
  'kit-compare.mjs ends with 1': compareCase("console.log('check:kit: text-of-compare');\n  process.exit(1);"),
  'kit-compare.mjs ends with 2': compareCase('process.exit(2);'),
  'kit-compare.mjs ends by a signal': compareCase("process.kill(process.pid, 'SIGKILL');"),
  'kit-compare.mjs ends with 0 without its first words': compareCase("console.log('fine');\n  process.exit(0);"),
};

const FOLDER = 'src/web/own';
const FOLDERS: Record<string, Case> = {
  'deletes a folder of the app by its name': {
    release: (tag) => fa.withExtraAction(tag, fa.deleteOf(FOLDER)),
  },
  'writes a file in the place of a folder of the app': {
    release: (tag) => fa.withExtraAction(tag, fa.writeOf(FOLDER)),
  },
};

/** A `git` whose `call` runs `instead`, after it wrote that the call was reached. */
const gitAt = (call: string, instead: string) => (at: fx.Harness) => {
  fa.wrapGit(
    at,
    `case " $* " in *" ${call}"*) echo reached > '${at.base}/reached'; base='${at.base}'\n${instead};; esac`,
  );
};

const HALF = `cat > "$base/whole"; head -c $(($(wc -c < "$base/whole") / 2)) "$base/whole" | "$next" "$@"; exit $?`;

const GITS: Record<string, Case> = {
  'half of its input reaches fast-import': { release: changed, before: gitAt('fast-import ', HALF) },
  'half of its input reaches unpack-objects': { release: changed, before: gitAt('unpack-objects', HALF) },
  'unpack-objects fails': { release: changed, before: gitAt('unpack-objects', 'cat > /dev/null; exit 128') },
  // The names are given on the input of update-ref (spec kit-update-text), so no name stands among its arguments.
  'update-ref fails': { release: changed, before: gitAt('update-ref ', 'cat > /dev/null; exit 128') },
};

const applyThat = (rest: string): Case => ({
  release: (tag) => changed(tag, { [fa.APPLY]: kp.kit(ku.marked(rest)) }),
});

const ENTRIES: Record<string, Case> = {
  'ends with 2': applyThat(
    "console.log('kit:update: text-of-stdout'); console.error('text-of-stderr'); process.exit(2);",
  ),
  'ends by a signal': applyThat("process.stdout.write('text-of-stdout\\n'); process.kill(process.pid, 'SIGKILL');"),
  'ends with 1 after an uncaught error': applyThat(
    "process.stdout.write('text-of-stdout\\n'); throw new Error('text-of-stderr');",
  ),
  'ends with 0 and no text': applyThat('process.exitCode = 0;'),
  'ends with 0 and other first words': applyThat(
    "console.log('text-of-stdout'); console.error('text-of-stderr'); process.exit(0);",
  ),
};

/** Reads the input of fast-import, changes it as the case says, keeps a copy and says that it changed something. */
const changer = (from: string, to: string): string =>
  `import { readFileSync, writeFileSync } from 'node:fs';
const input = readFileSync(0).toString('latin1');
const out = input.replace(new RegExp(${JSON.stringify(from)}, 'm'), ${JSON.stringify(to)});
if (out !== input) writeFileSync(new URL('./reached', import.meta.url), 'changed');
writeFileSync(new URL('./input', import.meta.url), out, 'latin1');
process.stdout.write(out, 'latin1');
`;

const changedInput = (from: string, to: string): Case => ({
  release: changed,
  before: (at) => {
    writeFileSync(path.join(at.base, 'change.mjs'), changer(from, to));
    fa.wrapGit(
      at,
      `case " $* " in *" fast-import "*) '${process.execPath}' '${at.base}/change.mjs' | "$next" "$@"; exit $?;; esac`,
    );
  },
});

const INPUTS: Record<string, Case> = {
  'another mode for an added seed file': changedInput('^M 100644 (\\S+ "?src/shared/new-seed\\.ts"?)$', 'M 100755 $1'),
  "one byte in a file that becomes the app's": changedInput('handed, second', 'handed, sekond'),
  'no delete of a dropped file outside the folders of the kit': changedInput('^D "?docs/dropped\\.md"?\\n', ''),
  'one more delete of an own file': changedInput('^D ', 'D docs/own.md\nD '),
};

const PLAIN: Record<string, Case> = {
  'kit-compare.mjs only leaves its mark': compareCase(''),
  'nothing gets in the way': { release: changed },
  'the plan has one more harmless write': {
    release: (tag) => fa.withExtraAction(tag, fa.writeOf(`${FOLDER}/c.ts`)),
  },
};

const CASES: Record<string, Case> = { ...COMPARES, ...FOLDERS, ...GITS, ...ENTRIES, ...INPUTS, ...PLAIN };
const tagOf = (name: string): string => `template-v1.1.${String(Object.keys(CASES).indexOf(name))}`;

const template = fa.once(() => {
  const born = ku.published(
    kp.OLD,
    ku.files({ 'docs/dropped.md': kp.kit('dropped\n'), 'docs/handed.md': kp.kit('handed\n') }),
  );
  const next = Object.entries(CASES).map(([name, { release }]) => release(tagOf(name)));
  const own = { 'docs/own.md': 'ours\n', [`${FOLDER}/a.ts`]: 'a\n', [`${FOLDER}/b.ts`]: 'b\n' };
  return { dir: fa.built({ born, next, own }).base, next };
});

interface Run {
  at: fx.Harness;
  ran: ku.Ran;
  before: string[];
  after: string[];
  /** Whether the run got to what the case is about. */
  reached: boolean;
  temporary: string[];
}

const runs = new Map<string, Run>();

function runOf(name: string): Run {
  const done = runs.get(name);
  if (done !== undefined) return done;
  const at = ku.copied(template().dir);
  CASES[name]?.before?.(at);
  const before = ku.everyFile(fa.rootOf(at));
  const ran = fa.apply(at, { args: [tagOf(name), '--apply'] });
  const run = {
    at,
    ran,
    before,
    after: ku.everyFile(fa.rootOf(at)),
    reached: ['mark', 'reached'].some((file) => existsSync(path.join(at.base, file))),
    temporary: readdirSync(path.join(at.base, 'tmp')),
  };
  runs.set(name, run);
  return run;
}

/** R16, and what was reached on the way there. */
function failed(name: string): Run {
  const run = runOf(name);
  expect(run.reached).toBe(true);
  expect(run.ran).toStrictEqual(unfinished(tagOf(name)));
  return run;
}

const made = (name: string): void => {
  const { at, ran } = runOf(name);
  expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
  expect(fa.kitBranches(at)).toStrictEqual([`refs/heads/kit-update/${tagOf(name)}`]);
};

describe('the judgment of the commit', () => {
  test.each(Object.keys(COMPARES))('kit-update-apply/AC-8: when %s, R16 and the git directory is unchanged', (name) => {
    const { before, after } = failed(name);

    expect(after).toStrictEqual(before);
  });

  test('kit-update-apply/AC-8: the same release with only the mark makes the branch', () => {
    made('kit-compare.mjs only leaves its mark');

    expect(runOf('kit-compare.mjs only leaves its mark').reached).toBe(true);
  });

  test.each(Object.keys(FOLDERS))('kit-update-apply/AC-9: when the plan %s, R16 and nothing changes', (name) => {
    const run = runOf(name);

    expect(run.ran).toStrictEqual(unfinished(tagOf(name)));
    expect(run.after).toStrictEqual(run.before);
  });
});

describe('one more action in the plan', () => {
  test('kit-update-apply/AC-9: a harmless write beside the files of that folder makes the branch', () => {
    const name = 'the plan has one more harmless write';

    made(name);

    const ref = `refs/heads/kit-update/${tagOf(name)}`;
    const blob = (file: string) => fa.blobOn(runOf(name).at, file, ref).toString();
    expect(blob(`${FOLDER}/c.ts`)).toBe(blob('docs/kit-note.md'));
  });
});

/** What kit-compare.mjs of the release says of the commit that the changed input makes, in a copy of the app. */
function judgedAlone(run: Run, name: string): { status: number | null; stdout: string } {
  const { at } = run;
  const judge = path.join(at.base, 'judge.git');
  execFileSync('git', ['clone', '-q', '--bare', fa.rootOf(at), judge], { env: at.env });
  const input = readFileSync(path.join(at.base, 'input'));
  execFileSync('git', ['--git-dir', judge, 'fast-import', '--quiet', '--done'], { input, env: at.env });
  const ref = /^commit (\S+)$/m.exec(input.toString('latin1'))?.[1] ?? '';
  const release = template().next[Object.keys(CASES).indexOf(name)];
  if (release === undefined) throw new Error(`no release for ${name}`);
  const dir = ku.folder(at, 'judge-kit');
  for (const file of Object.keys(release.entries).filter((one) => one.startsWith('scripts/kit/'))) {
    fa.write(dir, file, fa.bytesOf(release, file).toString());
  }
  const starter = ku.starterDir(at.base);
  const args = [
    ...['--app', judge, '--main', fa.rev(at, 'refs/remotes/origin/main')],
    ...['--result', ku.revision(judge, `${ref}^{tree}`)],
    ...['--release', starter, '--commit', ku.revision(starter, `${release.tag}^{commit}`)],
  ];
  const ran = spawnSync(process.execPath, [path.join(dir, COMPARE), ...args], { cwd: dir, encoding: 'utf8' });
  return { status: ran.status, stdout: ran.stdout };
}

describe('a git that changes the input of fast-import', () => {
  test.each(Object.keys(INPUTS))(
    'kit-update-apply/AC-38: with %s, R16 and nothing changes, though check:kit alone says 0',
    (name) => {
      const run = failed(name);

      expect(run.after).toStrictEqual(run.before);
      const judged = judgedAlone(run, name);
      expect(judged.status).toBe(0);
      expect(judged.stdout).toContain('check:kit: ');
    },
  );

  test('kit-update-apply/AC-38: with the input as it is, the branch is made', () => {
    made('nothing gets in the way');
  });
});

describe('a git that stops on the way', () => {
  test.each(Object.keys(GITS))('kit-update-apply/AC-10: when %s, R16, no branch, and only objects are new', (name) => {
    const run = failed(name);

    expect(fa.kitBranches(run.at)).toStrictEqual([]);
    const found = fa.difference(run.before, run.after);
    expect(found.gone).toStrictEqual([]);
    expect(fa.newBesideObjects(found)).toStrictEqual([]);
  });
});

describe('update code that gives no answer', () => {
  test.each(Object.keys(ENTRIES))('kit-update-apply/AC-11: when it %s, R16 and nothing that it printed', (name) => {
    failed(name);
  });
});

describe('the temporary folder', () => {
  test.each(Object.keys({ ...COMPARES, ...FOLDERS, ...GITS, ...ENTRIES, ...INPUTS }))(
    'kit-update-apply/AC-12: it is gone after the case: %s',
    (name) => {
      const run = runOf(name);

      // R16: the update code of this release was started, so there was a folder.
      expect(run.ran).toStrictEqual(unfinished(tagOf(name)));
      expect(run.temporary).toStrictEqual([]);
    },
  );
});

const mixedApp = (): fx.Harness => ku.copied(fa.mixed().dir);
/** The text of a made branch without the id of its commit, which holds the time of the run. */
const withoutId = (text: string): string => text.replace(/commit [0-9a-f]{7}\. Your own/, 'commit <id>. Your own');

function wholeBranch(at: fx.Harness): void {
  expect(fa.kitBranches(at)).toStrictEqual([`refs/heads/${fa.BRANCH}`]);
  expect(fa.changedOn(at)).toStrictEqual(fa.MIXED_CHANGES);
}

describe('an update-ref that made the branch and then fails', () => {
  test.each([
    { how: 'ends with 1', end: 'exit 1' },
    { how: 'is ended by a signal', end: 'kill -KILL $$' },
  ])('kit-update-apply/AC-44: when it $how, exit 0 and the text of a made branch', ({ end }) => {
    const [plain, at] = [mixedApp(), mixedApp()];
    fa.wrapGit(
      at,
      `case " $* " in *" update-ref --stdin "*) "$next" "$@"; echo made > '${at.base}/reached'; ${end};; esac`,
    );
    const usual = fa.apply(plain);
    expect(usual.status).toBe(0);

    const ran = fa.apply(at);

    expect(readdirSync(at.base)).toContain('reached');
    expect({ ...ran, stdout: withoutId(ran.stdout) }).toStrictEqual({ ...usual, stdout: withoutId(usual.stdout) });
    expect(ran.stdout).toContain(`commit ${fa.rev(at, `refs/heads/${fa.BRANCH}`).slice(0, 7)}.`);
    wholeBranch(at);
  });
});

/** The launcher with `--apply` and this stdout; what it says on stderr, and its end. */
async function launched(at: fx.Harness, stdout: 'full' | 'unread') {
  const script = path.join(fa.rootOf(at), 'scripts/kit/kit-update.mjs');
  const full = stdout === 'full' ? openSync('/dev/full', 'w') : null;
  try {
    const child = spawn(process.execPath, [script, kp.NEW, '--apply'], {
      cwd: fa.rootOf(at),
      env: ku.environment(at),
      stdio: ['ignore', full ?? 'pipe', 'pipe'],
      timeout: 60_000,
    });
    // The reader of the pipe is gone long before the run has something to say.
    child.stdout?.destroy();
    let stderr = '';
    child.stderr?.on('data', (bytes: Buffer) => {
      stderr += bytes.toString();
    });
    const status = await new Promise<number | null>((done) => child.on('close', done));
    return { status, stderr };
  } finally {
    if (full !== null) closeSync(full);
  }
}

describe('a text that cannot be written', () => {
  test.each([
    { what: 'nobody reads', stdout: 'unread' as const },
    { what: 'is full', stdout: 'full' as const },
  ])(
    'kit-update-apply/AC-45: with a stdout that $what, exit 1, R16 on stderr and the branch is whole',
    async ({ stdout }) => {
      const at = mixedApp();

      const ran = await launched(at, stdout);

      expect(ran).toStrictEqual({ status: 1, stderr: unfinished(kp.NEW).stderr });
      wholeBranch(at);
    },
  );
});

/** The loose object that the app holds under this name, with these bytes. */
function holds(at: fx.Harness, oid: string, bytes: Buffer): void {
  const file = path.join(fa.rootOf(at), '.git/objects', oid.slice(0, 2), oid.slice(2));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

const loose = (content: Buffer): Buffer =>
  deflateSync(Buffer.concat([Buffer.from(`blob ${String(content.length)}\0`), content]));

/** A file that the update writes: its bytes and the name of its blob. */
function written(at: fx.Harness, file: string): { bytes: Buffer; oid: string } {
  const { born, next } = fa.mixed();
  const bytes = fa.mixedBytes(born, next).get(file);
  if (bytes === undefined) throw new Error(`the update does not write ${file}`);
  const oid = execFileSync('git', ['hash-object', '--stdin'], { input: bytes, env: at.env, encoding: 'utf8' }).trim();
  return { bytes, oid };
}

const DAMAGE: Record<string, () => Buffer> = {
  empty: () => Buffer.alloc(0),
  'with other content': () => loose(Buffer.from('other\n')),
};

describe('an object of the update that the app holds damaged', () => {
  const cases = ['docs/added.md', 'package.json'].flatMap((file) => Object.keys(DAMAGE).map((how) => ({ file, how })));

  test.each(cases)('kit-update-apply/AC-47: that of $file, $how, gives R16 and no branch', ({ file, how }) => {
    const at = mixedApp();
    holds(at, written(at, file).oid, DAMAGE[how]?.() ?? Buffer.alloc(0));

    const ran = fa.apply(at);

    expect(ran).toStrictEqual(unfinished(kp.NEW));
    expect(fa.kitBranches(at)).toStrictEqual([]);
  });

  test('kit-update-apply/AC-47: with that object there and whole, the branch is made', () => {
    const at = mixedApp();
    const { bytes, oid } = written(at, 'docs/added.md');
    holds(at, oid, loose(bytes));

    const ran = fa.apply(at);

    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    wholeBranch(at);
  });
});

// Above fastimport.unpackLimit (100) git keeps the new objects packed in the temporary repository, so a damaged object
// of the app does not stop the build of the commit.
const MANY = 120;
const FOLDERS_OF_THE_UPDATE: Record<string, string> = { 'the root folder': '', 'a folder below it': 'docs/many' };

/** An update with many new files, and the id of each folder of its commit, which only their content gives. */
const large = fa.once(() => {
  const names = Array.from({ length: MANY }, (_, n) => String(n));
  const added: kp.Files = Object.fromEntries(names.map((n) => [`docs/many/${n}.md`, kp.kit(`${n}\n`)] as const));
  const next = ku.published(kp.NEW, ku.files(added));
  const dir = fa.built({ born: ku.published(kp.OLD), next: [next] }).base;
  const at = ku.copied(dir);
  expect(fa.apply(at).status).toBe(0);
  const range = `HEAD..refs/heads/${fa.BRANCH}`;
  const objects = fx.git(at, fa.rootOf(at), ['rev-list', '--objects', range]).split('\n');
  expect(objects.length).toBeGreaterThan(100);
  const ids = Object.fromEntries(
    Object.entries(FOLDERS_OF_THE_UPDATE).map(([what, folder]) => [
      what,
      fa.rev(at, `refs/heads/${fa.BRANCH}:${folder}`),
    ]),
  );
  return { dir, ids };
});

const looseTree = (content: Buffer): Buffer =>
  deflateSync(Buffer.concat([Buffer.from(`tree ${String(content.length)}\0`), content]));

const TREE_DAMAGE: Record<string, () => Buffer> = {
  empty: () => Buffer.alloc(0),
  'with other content': () => looseTree(Buffer.concat([Buffer.from('100644 other\0'), Buffer.alloc(20, 1)])),
};

describe('a folder of the update that the app holds damaged', () => {
  // The fixture runs the whole update once; its time does not count for the first case.
  beforeAll(() => {
    large();
  }, 60_000);

  const cases = Object.keys(FOLDERS_OF_THE_UPDATE).flatMap((folder) =>
    Object.keys(TREE_DAMAGE).map((how) => ({ folder, how })),
  );

  test.each(cases)('kit-update-apply/AC-47: that of $folder, $how, gives R16 and no branch', ({ folder, how }) => {
    const at = ku.copied(large().dir);
    holds(at, large().ids[folder] ?? '', TREE_DAMAGE[how]?.() ?? Buffer.alloc(0));

    const ran = fa.apply(at);

    expect(ran).toStrictEqual(unfinished(kp.NEW));
    expect(fa.kitBranches(at)).toStrictEqual([]);
  });
});

/** The first read of contents by the update code is that of the new release; a signal stops that git. */
function stoppedWhileReading(at: fx.Harness): void {
  // Only the update code runs without HOME.
  fa.wrapGit(
    at,
    `if [ -z "$HOME" ] && [ ! -e '${at.base}/reached' ]; then case " $* " in *releases.git" cat-file --batch "*) echo read > '${at.base}/reached'; kill -KILL $$;; esac; fi`,
  );
}

describe('a git that a signal stops while the new release is read', () => {
  test('kit-update-apply/AC-51: the entry ends with 2 and says nothing', () => {
    const at = mixedApp();
    stoppedWhileReading(at);

    const ran = fa.direct(at, fa.mixed().next);

    expect(readdirSync(at.base)).toContain('reached');
    expect(ran).toStrictEqual({ status: 2, stdout: '' });
    expect(fa.kitBranches(at)).toStrictEqual([]);
  });

  test('kit-update-apply/AC-51: the command gives R16, not N3', () => {
    const at = mixedApp();
    stoppedWhileReading(at);

    const ran = fa.apply(at);

    expect(readdirSync(at.base)).toContain('reached');
    expect(ran).toStrictEqual(unfinished(kp.NEW));
  });
});
