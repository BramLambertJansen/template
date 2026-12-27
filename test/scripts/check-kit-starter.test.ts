import { existsSync, lstatSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';
import * as st from './check-kit-starter-fixture.ts';

// Spec check-kit-starter, "What is judged": a PR in the starter is green only when its result is the assembly of the tag.

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
afterAll(st.removeFixture);

const r050 = () => st.fixture().assemblies.r050;
const r060 = () => st.fixture().assemblies.r060;
const edited = (tree: fx.Tree, file: string): fx.Tree => ({ ...tree, [file]: `${fx.textOf(tree[file])}by hand\n` });

/** Everything that AC-2 changes by hand, one PR. */
function byHand(): fx.Tree {
  const tree = r050();
  const commit = st.fixture().commitOf('template-v0.5.0');
  return {
    ...fx.without(tree, 'old.txt'),
    'seed.txt': 'mine\n',
    'gen.txt': 'made by hand\n',
    'merged.toml': 'own = ["x"]\n',
    // The same bytes without the executable bit.
    'run.sh': '#!/bin/sh\n',
    'README.md': { link: 'seed.txt' },
    'tool.sh': { gitlink: commit },
    'vendor/kit': { gitlink: commit },
    'docs/own.md': 'own\n',
    'docs/.gitattributes': 'note.md -diff merge=ours\n',
    'docs/note.md': 'a note by hand\n',
    'debug.log': 'named by .gitignore\n',
  };
}

describe('a PR that changes files by hand', () => {
  test('check-kit-starter/AC-2: each edit, loss, bit, symlink, submodule and extra file is red with one line', () => {
    const { verdict, output } = st.judged({ pr: byHand() });

    expect(verdict, output).toEqual(
      st.red('template-v0.5.0', [
        'README.md: is a symlink',
        'debug.log: is not from the kit',
        'docs/.gitattributes: is not from the kit',
        'docs/note.md: edited',
        'docs/own.md: is not from the kit',
        'gen.txt: edited',
        'merged.toml: edited',
        'old.txt: missing',
        'run.sh: the executable bit changed',
        'seed.txt: edited',
        'tool.sh: is a submodule',
        'vendor/kit: is not from the kit',
      ]),
    );
  });

  test('check-kit-starter/AC-3: a PR that changes nothing is green with the number of files', () => {
    // By hand: check-kit.mjs, kit-card.mjs, kit-release.mjs, nine listed files of the kit, .kit/classes.json and the card.
    expect(Object.keys(r050())).toHaveLength(14);

    const { verdict, output } = st.judged({ pr: r050() });

    expect(verdict, output).toEqual(st.green('template-v0.5.0', r050()));
  });

  test('check-kit-starter/AC-3: it is green also when TMPDIR is a symlink to a folder', () => {
    const { base } = st.fixture().at;
    const linked = path.join(base, 'tmp-link');
    if (!existsSync(linked)) symlinkSync(path.join(base, 'tmp'), linked);
    expect(lstatSync(linked).isSymbolicLink()).toBe(true);
    st.propose({ pr: r050() });

    const { verdict, output } = st.check({ TMPDIR: linked });

    expect(verdict, output).toEqual(st.green('template-v0.5.0', r050()));
  });
});

describe('a release PR to a newer tag', () => {
  test('check-kit-starter/AC-4: with a file more, one changed, one gone and a changed bit it is green', () => {
    const changed = ['docs/added.md', 'docs/note.md', 'old.txt', 'tool.sh'];
    for (const file of changed) expect(r060()[file], file).not.toEqual(r050()[file]);

    const { verdict, output } = st.judged({ pr: r060() });

    expect(verdict, output).toEqual(st.green('template-v0.6.0', r060()));
  });

  test('check-kit-starter/AC-4: with one file edited by hand it is red with only that file', () => {
    const { verdict, output } = st.judged({ pr: edited(r060(), 'README.md') });

    expect(verdict, output).toEqual(st.red('template-v0.6.0', ['README.md: edited']));
  });

  test('check-kit-starter/AC-5: only the tag changed is red with the card and every file that the release changes', () => {
    const { verdict, output } = st.judged({ pr: st.toTag('template-v0.6.0') });

    expect(verdict, output).toEqual(
      st.red('template-v0.6.0', [
        '.kit/classes.json: edited',
        '.kit/owned.json: edited',
        'docs/added.md: missing',
        'docs/note.md: edited',
        'old.txt: is not from the kit',
        'tool.sh: the executable bit changed',
      ]),
    );
  });
});

describe('a main of the starter with a file edited by hand', () => {
  const deviating = () => edited(r050(), 'README.md');

  test('check-kit-starter/AC-6: a PR that does not touch it is red with that file', () => {
    const { verdict, output } = st.judged({ main: deviating(), pr: deviating() });

    expect(verdict, output).toEqual(st.red('template-v0.5.0', ['README.md: edited']));
  });

  test('check-kit-starter/AC-6: a PR that puts the file back is green', () => {
    const { verdict, output } = st.judged({ main: deviating(), pr: r050() });

    expect(verdict, output).toEqual(st.green('template-v0.5.0', r050()));
  });

  test('check-kit-starter/AC-6: the next release PR is green', () => {
    const { verdict, output } = st.judged({ main: deviating(), pr: r060() });

    expect(verdict, output).toEqual(st.green('template-v0.6.0', r060()));
  });
});

describe('a kit whose attributes would rewrite files', () => {
  test('check-kit-starter/AC-7: the release PR is green and the files keep the object ids of the kit', () => {
    const tree = st.fixture().assemblies.r070;
    expect(fx.textOf(tree['docs/crlf.txt'])).toContain('\r\n');
    expect(fx.textOf(tree['.gitattributes'])).toContain('eol=crlf ident filter=nope');
    expect(fx.textOf(tree['.gitattributes'])).toContain('docs/encoded.txt working-tree-encoding=UTF-16LE');
    st.propose({ pr: tree });
    // The PR holds the objects of the kit, so green says that the check made those too.
    const { at, kit } = st.fixture();
    const inKit = st.AWKWARD.map((file) => fx.git(at, kit, ['rev-parse', `template-v0.7.0:${file}`]));
    expect(st.AWKWARD.map((file) => st.git(['rev-parse', `${fx.PR}:${file}`]))).toEqual(inKit);

    const { verdict, output } = st.check();

    expect(verdict, output).toEqual(st.green('template-v0.7.0', tree));
  });
});

/** A PR whose tree is that of `main` with an empty folder entry more, which `ls-tree -r` does not show. */
function proposeEmptyFolder(): void {
  st.propose({ pr: r050() });
  const empty = st.git(['mktree'], '');
  const entries = st.git(['ls-tree', fx.MAIN]);
  const tree = st.git(['mktree'], `${entries}\n040000 tree ${empty}\tempty\n`);
  const commit = st.git(['commit-tree', tree, '-p', fx.MAIN, '-m', 'test: an empty folder']);
  st.git(['update-ref', fx.PR, commit]);
  // The result of landing it holds the entry, and the list of files does not show it.
  const result = st.git(['merge-tree', '--write-tree', fx.MAIN, fx.PR]).split('\n')[0] ?? '';
  expect(st.git(['ls-tree', result])).toContain('\tempty');
  expect(st.git(['ls-tree', '-r', result])).toBe(st.git(['ls-tree', '-r', fx.MAIN]));
}

describe('a tree that differs without a line', () => {
  test('check-kit-starter/AC-8: an empty folder entry is exit 1 as could not finish', () => {
    proposeEmptyFolder();

    const { verdict, output } = st.check();

    expect(verdict, output).toEqual(
      fx.refusal(
        'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".',
      ),
    );
  });
});

describe('a name that could speak to the runner', () => {
  const long = `own/${'a'.repeat(300)}`;

  test('check-kit-starter/AC-20: each extra file is one escaped line, and only the annotation starts with ::', () => {
    const names = ['own/1\n::error::x', 'own/2##[error]', 'own/3\u{1b}[31m', 'own/4%0A', long];
    const extra = Object.fromEntries(names.map((name) => [name, 'x\n']));

    const { verdict, output } = st.judged({ pr: { ...r050(), ...extra } });

    const shownAs = [
      'own/1\\u{a}::error::x',
      'own/2#\\u{23}[error]',
      'own/3\\u{1b}[31m',
      'own/4%0A',
      `own/${'a'.repeat(196)}…`,
    ];
    expect(verdict, output).toEqual(
      st.red(
        'template-v0.5.0',
        shownAs.map((name) => `${name}: is not from the kit`),
      ),
    );
    const commands = output.split('\n').filter((line) => line.startsWith('::'));
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatch(/^::error title=check%3Akit::check:kit: 5 differences/);
  });
});
