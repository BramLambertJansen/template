import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { launchedCommands, parseCommands, splitCommand } from '../../rails/hooks/lib/shell.mjs';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';

// Spec guard-package-launchers/AC-3 and AC-4: the reader of the commands that a package launcher starts. Every line
// here is data, split on spaces into words; only the coproc rows of AC-4 run, in the cage.

/** A start as one line: its words, and its directory when a launcher names one. */
type Start = readonly [words: string, chdir: string | null];

const split = (text: string): string[] => text.split(' ').filter((word) => word !== '');

const startsOf = (words: readonly string[]) =>
  launchedCommands(words).map(({ words: tail, chdir }) => ({ words: tail, chdir }));

interface Row {
  readonly of: string;
  readonly gives: readonly Start[];
}

/** Each row is `line → its starts`; a string alone is a start without a directory. */
const row = (of: string, ...gives: readonly (string | Start)[]): Row => ({
  of,
  gives: gives.map((start): Start => (typeof start === 'string' ? [start, null] : start)),
});

function check({ of, gives }: Row): void {
  const expected = gives.map(([words, chdir]) => ({ words: split(words), chdir }));
  expect(startsOf(split(of))).toStrictEqual(expected);
}

// ---------- the table of launchers: a form per option that fails without it and in the other column ----------

/** `pnpm <flag> a b`: without the flag two starts, as an option with a value only `b`. */
const PNPM_FLAGS = [
  '-s',
  '--silent',
  '-y',
  '--yes',
  '--bail',
  '--no-bail',
  '--if-present',
  '-r',
  '--recursive',
  '-w',
  '--workspace-root',
];

/** `pnpm <option> a b c`: without the option or as a flag, `a` starts too. */
const PNPM_VALUES = [
  '-F',
  '--filter',
  '--filter-prod',
  '--reporter',
  '--loglevel',
  '--workspace-concurrency',
  '--test-pattern',
  '--changed-files-ignore-pattern',
  '--package',
];

const NPX_FLAGS = ['-y', '--yes', '--no', '--no-install', '-q', '--quiet', '-s', '--silent'];
const NPX_VALUES = ['-p', '--package', '-w', '--workspace', '-C', '--prefix', '--registry', '--loglevel'];
const YARN_FLAGS = ['-s', '--silent'];
const YARN_VALUES = ['-p', '--package', '--registry'];
const BUNX_FLAGS = ['--bun', '--no-install', '--silent', '--verbose'];
const BUNX_VALUES = ['-p', '--package', '--registry', '--env-file'];
const MISE_FLAGS = ['-q', '--quiet', '-v', '--verbose', '-y', '--yes', '--silent'];
const MISE_VALUES = ['-E', '--env', '-j', '--jobs'];

const flagRows = (launcher: string, options: readonly string[]): Row[] =>
  options.map((option) => row(`${launcher} ${option} a b`, 'a b'));

const valueRows = (launcher: string, options: readonly string[]): Row[] =>
  options.map((option) => row(`${launcher} ${option} a b c`, 'b c'));

const COLUMNS: readonly Row[] = [
  ...flagRows('pnpm', PNPM_FLAGS),
  ...valueRows('pnpm', PNPM_VALUES),
  ...flagRows('pnpx', PNPM_FLAGS),
  ...valueRows('pnpx', PNPM_VALUES),
  ...flagRows('npx', NPX_FLAGS),
  ...valueRows('npx', NPX_VALUES),
  ...flagRows('npm exec', NPX_FLAGS),
  ...valueRows(
    'npm exec',
    NPX_VALUES.filter((option) => option !== '-p'),
  ),
  ...flagRows('yarn', YARN_FLAGS),
  ...valueRows('yarn', YARN_VALUES),
  ...flagRows('bunx', BUNX_FLAGS),
  ...valueRows('bunx', BUNX_VALUES),
  // mise: a flag read as an option with a value takes `exec`; a flag outside the table reads `install` as its value.
  ...MISE_FLAGS.map((option) => row(`mise ${option} exec -- b c`, 'b c')),
  ...MISE_FLAGS.map((option) => row(`mise ${option} install exec -- b`)),
  // mise: a value read as a flag makes `dev` the command; outside the table it makes `x` the command `exec`.
  ...MISE_VALUES.map((option) => row(`mise ${option} dev exec -- b c`, 'b c')),
  ...MISE_VALUES.map((option) => row(`mise ${option} x ls -- b`)),
];

const DIRECTORIES: readonly Row[] = [
  row('pnpm -C d b', ['b', 'd']),
  row('pnpm --dir d b', ['b', 'd']),
  row('pnpm -Cd exec b', ['b', 'd']),
  row('pnpm --dir=d exec b', ['b', 'd']),
  row('pnpm exec -C d b', ['b', 'd']),
  row('pnpm exec --dir d b', ['b', 'd']),
  row('pnpx -C d b', ['b', 'd']),
  row('pnpx --dir d b', ['b', 'd']),
  row('yarn --cwd d b', ['b', 'd']),
  row('yarn --cwd=d exec b', ['b', 'd']),
  row('yarn exec --cwd d b', ['b', 'd']),
  row('bunx --cwd d b', ['b', 'd']),
  row('bunx --cwd=d b', ['b', 'd']),
  row('mise -C d exec -- b', ['b', 'd']),
  row('mise --cd d exec -- b', ['b', 'd']),
  row('mise --cd=d x -- b', ['b', 'd']),
  row('mise exec -C d -- b', ['b', 'd']),
  row('mise exec --cd d -- b', ['b', 'd']),
  // npx and npm name no directory: -C is the prefix there.
  row('npx -C d b', 'b'),
  row('npx --prefix d b', 'b'),
  row('npm --prefix d exec b', 'b'),
  row('npx -w d b', 'b'),
  row('pnpm --filter d exec b', 'b'),
  row('pnpm -r exec b', 'b'),
];

const FORMS: readonly Row[] = [
  row('pnpm a b', 'a b'),
  row('pnpm exec a b', 'a b'),
  row('pnpm dlx a b', 'a b'),
  row('pnpm run a b', 'a b'),
  row('pnpm run-script a b', 'a b'),
  row('pnpm -s run a', 'a'),
  row('pnpm run -s a', 'a'),
  row('pnpm exec -s a', 'a'),
  row('pnpm -- a', 'a'),
  row('pnpm exec -- a b', 'a b'),
  row('pnpx a b', 'a b'),
  row('npx a b', 'a b'),
  row('npx -- a', 'a'),
  row('npx exec a', 'exec a'),
  row('npm exec a b', 'a b'),
  row('npm x a', 'a'),
  row('npm exec -- a', 'a'),
  row('npm -y exec a', 'a'),
  row('npm -w d x a', 'a'),
  row('yarn a b', 'a b'),
  row('yarn exec a', 'a'),
  row('yarn dlx a', 'a'),
  row('yarn run a', 'a'),
  row('yarn run-script a', 'a'),
  row('yarn exec -- a', 'a'),
  row('bunx a b', 'a b'),
  row('bunx -- a', 'a'),
  row('bunx exec a', 'exec a'),
  row('mise exec -- a b', 'a b'),
  row('mise x -- a', 'a'),
  row('mise exec node@22 python@3 -- a', 'a'),
  row('mise --env=dev exec -- a', 'a'),
  row('npx --package=x a', 'a'),
  row('npx -px a', 'a'),
  row('env -C d pnpm exec b', ['b', 'd']),
  row('X=1 pnpm exec b', 'b'),
];

const KEYWORDS: readonly Row[] = [
  row('coproc a b', 'a b'),
  row('coproc N b', 'N b'),
  row('coproc { a', '{ a'),
  row('coproc N { a', '{ a'),
  row('coproc N if a', 'if a'),
  row('coproc N while a', 'while a'),
  row('coproc N until a', 'until a'),
];

const UNKNOWN: readonly Row[] = [
  row('npx --unknown x b', 'x b', 'b'),
  row('npx --x=y b', 'b'),
  row('pnpm --unknown x b', 'x b', 'b'),
  row('pnpm exec --unknown x b', 'x b', 'b'),
  row('pnpm --unknown=x exec b', 'b'),
  row('yarn --unknown x b', 'x b', 'b'),
  row('yarn -y x b', 'x b', 'b'),
  row('yarn exec -q x b', 'x b', 'b'),
  row('yarn exec --quiet x b', 'x b', 'b'),
  row('npm exec -p x b', 'x b', 'b'),
  row('bunx --unknown x b', 'x b', 'b'),
  row('mise --unknown v exec -- b', 'b'),
  row('mise --unknown=v exec -- b', 'b'),
];

const NESTED: readonly Row[] = [
  row('pnpm exec mise exec -- b', 'mise exec -- b', 'b'),
  row('npx mise exec -- b', 'mise exec -- b', 'b'),
  row('nice pnpm exec b', 'b'),
  row('pnpm exec nice -n 5 b', 'nice -n 5 b'),
  row('pnpm exec env -C a b', 'env -C a b'),
  row('pnpm -C a exec -C b c', ['c', 'b']),
  row('pnpm -C a -C b c', ['c', 'b']),
  row('pnpm -C a exec mise -C b exec -- c', ['mise -C b exec -- c', 'a'], ['c', 'a/b']),
  row('pnpm -C a exec mise -C /b exec -- c', ['mise -C /b exec -- c', 'a'], ['c', '/b']),
  row('env -C a pnpm -C b exec c', ['c', 'a/b']),
  // The second reading of `--x` takes `bunx`, and `--cwd` is outside the table of npx; `b` keeps the directory of the
  // first reading.
  row('npx --x bunx --cwd a b', 'bunx --cwd a b', 'a b', ['b', 'a']),
];

const UNREADABLE_DIRECTORIES: readonly Row[] = [
  row('pnpm -C $D exec b', 'b'),
  row('pnpm -C `d` exec b', 'b'),
  row('pnpm -C d* exec b', 'b'),
  row('pnpm -C d? exec b', 'b'),
  row('pnpm -C d[1] exec b', 'b'),
  row('pnpm -C ~/d exec b', 'b'),
  row('pnpm -C a exec mise -C $D exec -- c', ['mise -C $D exec -- c', 'a'], ['c', 'a']),
  row('env -C a pnpm --filter x exec c', ['c', 'a']),
];

/** `pnpm`'s own commands with the name of another program; behind `run` every word is the name of a script. */
const OWN = ['env', 'install', 'link', 'ln', 'rm', 'unlink'];

const NAMES: readonly Row[] = [
  ...['pnpm', 'yarn'].flatMap((launcher) =>
    OWN.flatMap((name) => [
      row(`${launcher} ${name} x`),
      row(`${launcher} run ${name} x`, `${name} x`),
      row(`${launcher} exec ${name} x`, `${name} x`),
    ]),
  ),
  row('pnpm run-script rm x', 'rm x'),
  row('pnpm env use 22'),
];

const NONE: readonly Row[] = [
  row('pnpm $X'),
  row('yarn $X'),
  row('pnpm `x`'),
  row('mise install'),
  row('mise exec node@22'),
  row('mise exec a'),
  row('mise run -- a'),
  row('npm install x'),
  row('npm run x'),
  row('npm git push'),
  row('pnpm exec'),
  row('echo pnpm exec b'),
  row('git push'),
];

describe('guard-package-launchers/AC-3: launchedCommands returns the exact starts', () => {
  test.each(COLUMNS)('guard-package-launchers/AC-3: column: $of', check);
  test.each(DIRECTORIES)('guard-package-launchers/AC-3: directory: $of', check);
  test.each(FORMS)('guard-package-launchers/AC-3: form: $of', check);
  test.each(KEYWORDS)('guard-package-launchers/AC-3: coproc: $of', check);
  test.each(UNKNOWN)('guard-package-launchers/AC-3: option outside the table: $of', check);
  test.each(NESTED)('guard-package-launchers/AC-3: launcher in a launcher: $of', check);
  test.each(UNREADABLE_DIRECTORIES)('guard-package-launchers/AC-3: directory left out: $of', check);
  test.each(NAMES)('guard-package-launchers/AC-3: own command: $of', check);
  test.each(NONE)('guard-package-launchers/AC-3: no start: $of', check);

  test.each([
    { times: 2000, piece: 'pnpm exec --x' },
    { times: 200, piece: 'pnpm -C a exec' },
    { times: 500, piece: 'npx --x bunx --cwd a' },
  ])('guard-package-launchers/AC-3: $times times $piece gives at most one start per position', ({ times, piece }) => {
    const words = Array.from({ length: times }, () => split(piece)).flat();
    const starts = launchedCommands(words);
    expect(starts.length).toBeLessThanOrEqual(words.length);
    // A start is a tail of the words, so its length is its position.
    expect(new Set(starts.map((start) => start.words.length)).size).toBe(starts.length);
  });
});

// ---------- AC-4: the real bash runs what the reader finds ----------

const COPROCESSES = ['coproc m1', 'coproc { m1; }', 'coproc N { m1; }', 'coproc N if m1; then :; fi'];

/** Whether one of the starts in any segment of `text` has `m1` as its command word. */
const readerFinds = (text: string): boolean =>
  parseCommands(text)
    .flatMap(({ words }) => launchedCommands(words))
    .some((start) => splitCommand(start.words).argv[0] === 'm1');

/** Whether the real bash, in the cage, runs the marker `m1` for this line. */
function bashRuns(text: string): boolean {
  const map = mkdtempSync(path.join(tmpdir(), 'coproc-'));
  try {
    const bin = path.join(map, 'bin');
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'm1'), `#!/bin/sh\necho ran > '${map}/ran'\n`, { mode: 0o755 });
    writeFileSync(path.join(map, 'row.sh'), `${text}\nwait\n`);
    inKooi(`PATH='${bin}':/usr/bin:/bin bash --noprofile --norc '${map}/row.sh'`, { worktree: map });
    return existsSync(path.join(map, 'ran'));
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

describe('guard-package-launchers/AC-4: coproc in the real bash (cage)', () => {
  test('guard-package-launchers/AC-4: without the marker in the line, nothing is seen to run', (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    expect(bashRuns('coproc true')).toBe(false);
  });

  // Apart from the cage, so that the reader is also checked where there is none.
  test.each(COPROCESSES)('guard-package-launchers/AC-4: the reader finds m1 in %s', (text) => {
    expect(readerFinds(text)).toBe(true);
  });

  test.for(COPROCESSES)('guard-package-launchers/AC-4: the real bash runs m1 in %s', (text, ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    expect(bashRuns(text)).toBe(true);
  });
});
