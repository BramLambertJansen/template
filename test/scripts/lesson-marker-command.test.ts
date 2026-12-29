// Spec kit-lesson-marker: the command `node scripts/kit/lesson-marker.mjs` on real git repositories with a class file.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { commit, git, removeFixtures, tempDir, write } from '../support/github-route-fixture.ts';

const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = 'scripts/kit/lesson-marker.mjs';
const SCRIPTS = [SCRIPT, 'scripts/kit/kit-card.mjs'];
const CLASS_FILE = '.kit/classes.json';
const OWN_CLASSES = { [SCRIPT]: 'kit', 'scripts/kit/kit-card.mjs': 'kit', [CLASS_FILE]: 'generated' };

const FORM =
  'not a marker in its fixed form. Write "kit-lesson: #<nr>" with the number of the lesson in the kit, or "kit-lesson: to-file" while there is none: small letters, one space, and a space or the end of the line behind it.';
const SECOND = 'a second marker on one line. Give each lesson a line of its own.';
const UNFINISHED =
  'the check could not finish, so nothing is proven: git, .kit/classes.json or a tracked file cannot be read. Run it in the checkout of the app; .kit/classes.json must be as it is on main.';
const BAD = '// kit-lesson:#12 zebrafish\n';
const PLAIN = { 'src/plain.ts': 'export const plain = 1;\n' };

afterAll(removeFixtures);

const classFile = (classes: Readonly<Record<string, string>>): string =>
  JSON.stringify({ classes: { ...OWN_CLASSES, ...classes }, appMayAdd: {} });

/** A repository with the command, its class file and `files`, all tracked. */
function repository(
  files: Readonly<Record<string, string | Uint8Array>> = {},
  classes: Readonly<Record<string, string>> = {},
): string {
  const root = tempDir();
  for (const script of SCRIPTS) write(root, script, readFileSync(path.join(REPO, script)));
  write(root, CLASS_FILE, classFile(classes));
  for (const [file, content] of Object.entries(files)) write(root, file, content);
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['add', '-A']);
  return root;
}

function run(root: string, searchPath = process.env['PATH'], timeout = 30_000) {
  const env = { ...process.env, PATH: searchPath };
  const ran = spawnSync(process.execPath, [SCRIPT], { cwd: root, env, encoding: 'utf8', timeout });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

const green = (markers: number, files: number) => ({
  status: 0,
  stdout: `lesson-marker: ${String(markers)} markers in ${String(files)} files, each in its form.\n`,
  stderr: '',
});

const red = (...lines: readonly string[]) => ({
  status: 1,
  stdout: '',
  stderr: lines.map((line) => `lesson-marker: ${line}\n`).join(''),
});

describe('where a wrong marker is reported', () => {
  test('kit-lesson-marker/AC-7: each language, class seed, merged and none, in the order of the paths', () => {
    const files = {
      'src/a.ts': `export const a = 1;\n${BAD}`,
      'src/b.tsx': 'export const b = <p>{/* kit-lesson:#12 */}</p>;\n',
      'src/c.css': '/* kit-lesson:#12 */\n',
      'src/d.sql': 'select 1;\n-- kit-lesson:#12\n',
      'src/e.yml': '# kit-lesson:#12\n',
      'src/f.json': '{ "keywords": ["kit-lesson:#12"] }\n',
      'src/g.sh': '#!/bin/sh\n\n# kit-lesson:#12\n',
      'src/h.html': '<!-- kit-lesson:#12 -->\n',
      'src/no-ending': BAD,
    };
    const root = repository(files, { 'src/a.ts': 'seed', 'src/b.tsx': 'merged', 'src/c.css': 'seed' });
    const places = [
      ...['src/a.ts:2', 'src/b.tsx:1', 'src/c.css:1', 'src/d.sql:2', 'src/e.yml:1'],
      ...['src/f.json:1', 'src/g.sh:3', 'src/h.html:1', 'src/no-ending:1'],
    ];

    expect(run(root)).toStrictEqual(red(...places.map((place) => `${place}: ${FORM}`)));
  });

  test('kit-lesson-marker/AC-7: two on a line give also the line of the second', () => {
    const root = repository({ 'src/a.ts': '// kit-lesson:#12 kit-lesson: #13\n' });

    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${FORM}`, `src/a.ts:1: ${SECOND}`));
  });

  test('kit-lesson-marker/AC-7: a second right marker on a line is red on its own', () => {
    const root = repository({ 'src/a.ts': '// kit-lesson: #12 kit-lesson: #13\n' });

    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${SECOND}`));
  });
});

describe('what is judged', () => {
  test('kit-lesson-marker/AC-9: right markers are green and the line counts them', () => {
    const root = repository({
      'src/a.ts': '// kit-lesson: to-file\n',
      'package.json': '{ "keywords": ["kit-lesson: #12"] }\n',
    });

    expect(run(root)).toStrictEqual(green(2, 2));
  });

  test('kit-lesson-marker/AC-10: a wrong marker that is repaired and not staged is green', () => {
    const root = repository({ 'src/a.ts': BAD });
    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${FORM}`));

    write(root, 'src/a.ts', '// kit-lesson: #12\n');

    expect(run(root)).toStrictEqual(green(1, 1));
  });

  test('kit-lesson-marker/AC-17: a tracked file that is gone is passed over, the others are judged', () => {
    const root = repository({ 'src/a.ts': BAD, 'src/deep/gone.ts': BAD, 'src/z.ts': BAD });
    rmSync(path.join(root, 'src/deep'), { recursive: true });

    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${FORM}`, `src/z.ts:1: ${FORM}`));
  });

  test('kit-lesson-marker/AC-17: a tracked file below a folder that is now a file is passed over', () => {
    const root = repository({ 'src/a.ts': BAD, 'src/deep/gone.ts': BAD });
    rmSync(path.join(root, 'src/deep'), { recursive: true });
    write(root, 'src/deep', 'now a file\n');

    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${FORM}`));
  });

  test('kit-lesson-marker/AC-19: a path that is a link on one side of a conflict is not read', () => {
    const root = repository(PLAIN);
    write(root, 'src/x.ts', BAD);
    const oid = git(root, ['hash-object', '-w', 'src/x.ts']);
    git(root, ['update-index', '--index-info'], `120000 ${oid} 2\tsrc/x.ts\n100644 ${oid} 3\tsrc/x.ts\n`);
    expect(git(root, ['ls-files', '--stage', 'src/x.ts']).split('\n')).toHaveLength(2);

    expect(run(root)).toStrictEqual(green(0, 1));
  });

  test('kit-lesson-marker/AC-19: during a merge conflict each place comes once', () => {
    const root = repository({ 'src/x.ts': 'export const x = 1;\n' });
    commit(root, ['.']);
    git(root, ['switch', '-q', '-c', 'other']);
    write(root, 'src/x.ts', '// kit-lesson:#2\n');
    commit(root, ['src/x.ts']);
    git(root, ['switch', '-q', 'main']);
    write(root, 'src/x.ts', '// kit-lesson:#1\n');
    commit(root, ['src/x.ts']);
    expect(() => git(root, ['merge', '-q', 'other'])).toThrow();
    expect(git(root, ['ls-files', '--stage', 'src/x.ts']).split('\n')).toHaveLength(3);

    expect(run(root)).toStrictEqual(red(`src/x.ts:2: ${FORM}`, `src/x.ts:4: ${FORM}`));
  });
});

/** Red with exactly one place: the observer that the green run before it had too. */
function expectSeen(root: string, place: string): void {
  expect(run(root)).toStrictEqual(red(`${place}: ${FORM}`));
}

/** A file with the wrong marker outside every repository. */
function outsideFile(): string {
  const file = path.join(tempDir(), 'outside.ts');
  writeFileSync(file, BAD);
  return file;
}

/** `marker line`, spaces up to the offset, then one NUL. */
const nulAt = (offset: number): string => `${BAD}${' '.repeat(offset - BAD.length)}\0\n`;

describe('what is not read', () => {
  test.each(['kit', 'generated'])('kit-lesson-marker/AC-8: a file of class %s', (fileClass) => {
    const root = repository({ ...PLAIN, 'src/x.ts': BAD }, { 'src/x.ts': fileClass });
    expect(run(root)).toStrictEqual(green(0, 1));

    write(root, CLASS_FILE, classFile({ 'src/x.ts': 'seed' }));

    expectSeen(root, 'src/x.ts:1');
  });

  test.each(['docs/note.md', 'docs/NOTE.MD'])('kit-lesson-marker/AC-8: Markdown: %s', (file) => {
    const root = repository({ ...PLAIN, [file]: BAD });
    expect(run(root)).toStrictEqual(green(0, 1));

    git(root, ['mv', file, 'docs/note.txt']);

    expectSeen(root, 'docs/note.txt:1');
  });

  test('kit-lesson-marker/AC-8: a binary file, by a NUL in the first 8,000 bytes', () => {
    const root = repository({ ...PLAIN, 'src/x.bin': nulAt(7999) });
    expect(run(root)).toStrictEqual(green(0, 1));

    write(root, 'src/x.bin', nulAt(8000));

    expectSeen(root, 'src/x.bin:1');
  });

  test('kit-lesson-marker/AC-8: a symbolic link to a file outside the repository', () => {
    const root = repository(PLAIN);
    symlinkSync(outsideFile(), path.join(root, 'src/link.ts'));
    git(root, ['add', '-A']);
    expect(run(root)).toStrictEqual(green(0, 1));

    rmSync(path.join(root, 'src/link.ts'));
    write(root, 'src/link.ts', BAD);
    git(root, ['add', '-A']);

    expectSeen(root, 'src/link.ts:1');
  });

  test('kit-lesson-marker/AC-8: a link in the index that is a regular file in the worktree', () => {
    const root = repository(PLAIN);
    symlinkSync(outsideFile(), path.join(root, 'src/link.ts'));
    git(root, ['add', '-A']);
    rmSync(path.join(root, 'src/link.ts'));
    write(root, 'src/link.ts', BAD);
    expect(run(root)).toStrictEqual(green(0, 1));

    git(root, ['add', '-A']);

    expectSeen(root, 'src/link.ts:1');
  });

  test('kit-lesson-marker/AC-8: a tracked file that is a link only in the worktree', () => {
    const root = repository({ ...PLAIN, 'src/x.ts': 'export const x = 1;\n' });
    rmSync(path.join(root, 'src/x.ts'));
    symlinkSync(outsideFile(), path.join(root, 'src/x.ts'));
    expect(run(root)).toStrictEqual(green(0, 1));

    rmSync(path.join(root, 'src/x.ts'));
    write(root, 'src/x.ts', BAD);

    expectSeen(root, 'src/x.ts:1');
  });

  test('kit-lesson-marker/AC-8: a submodule', () => {
    const root = repository(PLAIN);
    git(root, ['update-index', '--add', '--cacheinfo', `160000,${'ab12'.repeat(10)},vendor/lib`]);
    write(root, 'vendor/lib/code.ts', BAD);
    expect(run(root)).toStrictEqual(green(0, 1));

    git(root, ['update-index', '--force-remove', 'vendor/lib']);
    git(root, ['add', 'vendor/lib/code.ts']);

    expectSeen(root, 'vendor/lib/code.ts:1');
  });

  test('kit-lesson-marker/AC-8: an untracked file', () => {
    const root = repository(PLAIN);
    write(root, 'src/new.ts', BAD);
    expect(run(root)).toStrictEqual(green(0, 1));

    git(root, ['add', '-A']);

    expectSeen(root, 'src/new.ts:1');
  });
});

/** The folder of `PATH` that holds the real git. */
function gitFolder(): string {
  const folders = (process.env['PATH'] ?? '').split(path.delimiter);
  const found = folders.find((folder) => path.isAbsolute(folder) && existsSync(path.join(folder, 'git')));
  if (found === undefined) throw new Error('no git on PATH');
  return found;
}

/** A `git` in `folder` that notes its start in `log` and then does `then`. */
function notingGit(folder: string, log: string, then: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'git'), `#!/bin/sh\necho started >> '${log}'\n${then}\n`);
  chmodSync(path.join(folder, 'git'), 0o755);
}

describe('which git starts', () => {
  test.each([
    ['a folder under node_modules', 'node_modules/.bin', true],
    ['a relative folder', 'tools', false],
  ])('kit-lesson-marker/AC-18: not the git in %s that stands first in PATH', (_what, folder, absolute) => {
    const root = repository(PLAIN);
    const logs = tempDir();
    const [skipped, started] = [path.join(logs, 'skipped'), path.join(logs, 'started')];
    notingGit(path.join(root, folder), skipped, 'exit 1');
    notingGit(path.join(logs, 'next'), started, `exec '${path.join(gitFolder(), 'git')}' "$@"`);
    const first = absolute ? path.join(root, folder) : folder;

    const ran = run(root, [first, path.join(logs, 'next'), process.env['PATH']].join(path.delimiter));

    expect(ran).toStrictEqual(green(0, 1));
    expect([existsSync(skipped), existsSync(started)]).toStrictEqual([false, true]);
  });
});

describe('a PATH without a folder to take git from', () => {
  test('kit-lesson-marker/AC-18: no git in the app or in a relative or node_modules folder starts', () => {
    const root = repository(PLAIN);
    const log = path.join(tempDir(), 'started');
    for (const folder of ['.', 'tools', 'node_modules/.bin']) notingGit(path.join(root, folder), log, 'exit 1');

    // What the run gives depends on the default path of the system, so only the note is judged.
    run(root, ['tools', path.join(root, 'node_modules/.bin')].join(path.delimiter));

    expect(existsSync(log)).toBe(false);
  });
});

/** Green as it stands, and after `spoil` the could-not-finish line and nothing else. */
function expectUnfinished(spoil: (root: string) => void): void {
  const root = repository(PLAIN);
  expect(run(root)).toStrictEqual(green(0, 1));

  spoil(root);

  expect(run(root)).toStrictEqual(red(UNFINISHED));
}

const spoilClassFile =
  (content: string) =>
  (root: string): void => {
    write(root, CLASS_FILE, content);
  };

describe('the check could not finish', () => {
  test('kit-lesson-marker/AC-11: no git repository', () => {
    expectUnfinished((root) => {
      rmSync(path.join(root, '.git'), { recursive: true });
    });
  });

  test('kit-lesson-marker/AC-11: no git on PATH', () => {
    const root = repository(PLAIN);
    expect(run(root)).toStrictEqual(green(0, 1));

    expect(run(root, tempDir())).toStrictEqual(red(UNFINISHED));
  });

  test('kit-lesson-marker/AC-11: a class file that is missing', () => {
    expectUnfinished((root) => {
      rmSync(path.join(root, CLASS_FILE));
    });
  });

  test('kit-lesson-marker/AC-11: a class file that is not tracked', () => {
    expectUnfinished((root) => {
      git(root, ['rm', '--cached', '-q', CLASS_FILE]);
    });
  });

  test.each([
    ['that is no JSON', '{ "classes": '],
    ['without classes', '{ "appMayAdd": {} }'],
    ['with a list as classes', '{ "classes": [] }'],
    ['with a text as classes', '{ "classes": "kit" }'],
    ['with an unknown class', classFile({ 'src/plain.ts': 'theirs' })],
    ['with a class that is no text', '{ "classes": { "src/plain.ts": 1 } }'],
  ])('kit-lesson-marker/AC-11: a class file %s', (_what, content) => {
    expectUnfinished(spoilClassFile(content));
  });

  test('kit-lesson-marker/AC-11: a tracked name that is not UTF-8', () => {
    expectUnfinished((root) => {
      const name = Buffer.concat([Buffer.from(`${root}/src/`), Buffer.from([0xff]), Buffer.from('.ts')]);
      writeFileSync(name, 'export const x = 1;\n');
      git(root, ['add', '-A']);
    });
  });
});

describe('a pipe in the place of a tracked file', () => {
  test('kit-lesson-marker/AC-20: a FIFO ends the run as could not finish', () => {
    const root = repository(PLAIN);
    expect(run(root)).toStrictEqual(green(0, 1));
    rmSync(path.join(root, 'src/plain.ts'));
    execFileSync('mkfifo', [path.join(root, 'src/plain.ts')]);

    // A read of the pipe would wait for a writer: the short limit turns that into a failure.
    expect(run(root, process.env['PATH'], 10_000)).toStrictEqual(red(unread('src/plain.ts')));
  });
});

// Each expected line is typed: `\\u{…}` is how `shown()` writes a character, and it cuts at 200.
const NAMES: [string, string, string][] = [
  ['a line end and a command', 'src/a\n::error::x.ts', 'src/a\\u{a}::error::x.ts'],
  ['the mark of a command', 'src/##[error].ts', 'src/#\\u{23}[error].ts'],
  ['an escape character', 'src/a\u001b[31m.ts', 'src/a\\u{1b}[31m.ts'],
  ['U+202E', 'src/a\u202ecod.ts', 'src/a\\u{202e}cod.ts'],
  ['300 characters', `src/${'a'.repeat(150)}/${'b'.repeat(142)}.ts`, `src/${'a'.repeat(150)}/${'b'.repeat(45)}…`],
];

describe('a name from the PR in the output', () => {
  test.each(NAMES)('kit-lesson-marker/AC-12: a file name with %s', (_what, file, printed) => {
    const root = repository({ [file]: BAD });

    expect(run(root)).toStrictEqual(red(`${printed}:1: ${FORM}`));
  });
});

/** The could-not-finish line for one file that is there and cannot be read; `file` as the output prints it. */
const unread = (file: string): string =>
  `the check could not finish, so nothing is proven: a tracked file is there but cannot be read here as a regular file. When a sandbox hides it, ask the user to run "pnpm lint" outside that sandbox; when something else took its place, restore it. Never skip the hook. File: ${file}`;

/** A folder in the place of a file: it is there and it is no regular file, also for root. */
function folderAt(root: string, file: string): void {
  rmSync(path.join(root, file));
  mkdirSync(path.join(root, file));
}

describe('the file it could not read', () => {
  test('kit-lesson-marker/AC-20: a folder in the place of a tracked file', () => {
    const root = repository(PLAIN);
    expect(run(root)).toStrictEqual(green(0, 1));
    folderAt(root, 'src/plain.ts');

    expect(run(root)).toStrictEqual(red(unread('src/plain.ts')));
  });

  test('kit-lesson-marker/AC-20: a folder in the place of the class file is named', () => {
    const root = repository(PLAIN);
    expect(run(root)).toStrictEqual(green(0, 1));

    folderAt(root, CLASS_FILE);

    expect(run(root)).toStrictEqual(red(unread(CLASS_FILE)));
  });

  test('kit-lesson-marker/AC-21: a socket that cannot be opened is named, without the error of the system', async () => {
    const root = repository(PLAIN);
    expect(run(root)).toStrictEqual(green(0, 1));
    const file = path.join(root, 'src/plain.ts');
    rmSync(file);
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject).listen(file, resolve);
    });

    try {
      expect(() => openSync(file, 'r')).toThrow('ENXIO');
      // The whole output: no `ENXIO`, no `open`, no absolute path of the repository.
      expect(run(root)).toStrictEqual(red(unread('src/plain.ts')));
    } finally {
      server.close();
    }
  });

  test.each(NAMES)('kit-lesson-marker/AC-22: one line for a file name with %s', (_what, file, printed) => {
    const root = repository({ [file]: BAD });
    expect(run(root)).toStrictEqual(red(`${printed}:1: ${FORM}`));

    folderAt(root, file);

    expect(run(root)).toStrictEqual(red(unread(printed)));
  });

  test('kit-lesson-marker/AC-23: only the first file that cannot be read, not the markers found before it', () => {
    const root = repository({ 'src/a.ts': BAD, 'src/m.ts': 'export {};\n', 'src/z.ts': 'export {};\n' });
    expect(run(root)).toStrictEqual(red(`src/a.ts:1: ${FORM}`));

    folderAt(root, 'src/m.ts');
    folderAt(root, 'src/z.ts');

    expect(run(root)).toStrictEqual(red(unread('src/m.ts')));
  });

  test('kit-lesson-marker/AC-23: the class file is named before a file whose path comes first', () => {
    const root = repository({ '.a.ts': 'export {};\n' });
    expect(run(root)).toStrictEqual(green(0, 1));
    expect(git(root, ['ls-files']).split('\n')[0]).toBe('.a.ts');

    folderAt(root, '.a.ts');
    folderAt(root, CLASS_FILE);

    expect(run(root)).toStrictEqual(red(unread(CLASS_FILE)));
  });

  test.each([
    ['of class kit', 'src/x.ts'],
    ['that is Markdown', 'docs/note.md'],
  ])('kit-lesson-marker/AC-24: a folder in the place of a file %s does not stop the run', (_what, file) => {
    const root = repository({ ...PLAIN, [file]: BAD }, { 'src/x.ts': 'kit' });
    expect(run(root)).toStrictEqual(green(0, 1));

    folderAt(root, file);

    expect(run(root)).toStrictEqual(green(0, 1));
  });
});
