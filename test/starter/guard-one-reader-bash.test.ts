import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { parseBash } from '../../starter/hooks/guard.mjs';
import { capability } from '../setup/capability.ts';

// Spec guard-one-reader, AC-9: `parseBash` of the guard of an app against the real bash. Every command of every row is
// `printf '[%s]'`; the rows run only inside the cage (R-TOOL-03), each in a folder of its own that holds `in`.

/** `args`: what bash hands to printf behind the format, per command in order. `files`: the files that bash makes. */
interface Row {
  readonly text: string;
  readonly args: readonly string[];
  readonly files: readonly string[];
}

const row = (text: string, args: readonly string[], files: readonly string[] = []): Row => ({
  text: `printf '[%s]' ${text}`,
  args,
  files,
});

const ROWS: readonly Row[] = [
  row('a b', ['a', 'b']),
  row('"a b" c', ['a b', 'c']),
  row('"a \'b\' c"', ["a 'b' c"]),
  row('\'a "b" c\'', ['a "b" c']),
  row('"a"\'b\'c', ['abc']),
  row('a\\ b c', ['a b', 'c']),
  row('a\\\nb', ['ab']),
  row('a \\\n b', ['a', 'b']),
  row('"a\\\nb"', ['ab']),
  row('a#b c', ['a#b', 'c']),
  row('a # b c', ['a']),
  row("a # it's\nprintf '[%s]' b", ['a', 'b']),
  row('{a,b}', ['a', 'b']),
  row('x{a,b}"{c,d}"', ['xa{c,d}', 'xb{c,d}']),
  row('"" \'\' a', ['', '', 'a']),
  row('a 2>&1<in', ['a']),
  row('a >& 1<in b', ['a', 'b']),
  row("'>&' 2>o", ['>&'], ['o']),
  row('a >o b', ['a', 'b'], ['o']),
  row('a >"o p" 2>q', ['a'], ['o p', 'q']),
  row('a >o#p', ['a'], ['o#p']),
  row('"2" >o', ['2'], ['o']),
  row("a <<E\nit's \"b\nE\nprintf '[%s]' c", ['a', 'c']),
  row("a <<'E'\n$(x) `y` it's\nE\nprintf '[%s]' c", ['a', 'c']),
  row("a <<-E\n\tit's\n\tE\nprintf '[%s]' c", ['a', 'c']),
  row("a; printf '[%s]' b && printf '[%s]' c | cat", ['a', 'b', 'c']),
  row("a\n(printf '[%s]' b)", ['a', 'b']),
];

/** What the guard reads of a row: the arguments of printf behind the format, and the targets of its output redirects. */
function guardReads(text: string): { unparsable: string | null; args: string[]; outs: string[] } {
  const { cmds, unparsable } = parseBash(text);
  return {
    unparsable,
    args: cmds.filter(({ program }) => program === 'printf').flatMap((cmd) => cmd.args.slice(1).map(({ t }) => t)),
    outs: cmds.flatMap(({ outs }) => outs.map(({ t }) => t)).sort(),
  };
}

describe('guard-one-reader/AC-9 what the guard reads of each row', () => {
  test('guard-one-reader/AC-9 the list holds at least 20 texts', () => {
    expect(new Set(ROWS.map(({ text }) => text)).size).toBeGreaterThanOrEqual(20);
  });

  test.each(ROWS)('guard-one-reader/AC-9 $text', ({ text, args, files }) => {
    expect(guardReads(text)).toStrictEqual({ unparsable: null, args: [...args], outs: [...files].sort() });
  });
});

const bashVersion = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash unknown';
const bashMajor = Number(/version (\d+)\./.exec(bashVersion)?.[1] ?? '0');

const nameOf = (index: number): string => `r${String(index).padStart(3, '0')}`;

/** Each row in its own folder; what it prints, what bash says and how it ends stand beside that folder. */
function driver(dir: string): string {
  return [
    `for row in ${dir}/rows/*; do`,
    '  cd "$row/work" && bash --noprofile --norc ../script.sh > ../stdout 2> ../stderr < /dev/null',
    '  echo $? > ../status',
    'done',
    'exit 0',
  ].join('\n');
}

/** The arguments of printf, from what it printed: `[a][b]`. */
const printed = (text: string): string[] => text.split(/(?<=\])(?=\[)/).map((part) => part.slice(1, -1));

/** What bash made of one row. What printf wrote to a redirect stands in a file, so the files count as output too. */
function outcome(folder: string) {
  const file = (name: string): string => readFileSync(path.join(folder, name), 'utf8');
  const files = readdirSync(path.join(folder, 'work'))
    .filter((name) => name !== 'in')
    .sort();
  const output = [file('stdout'), ...files.map((name) => file(path.join('work', name)))].join('');
  const invalid = file('stderr').includes('syntax error') || file('status') !== '0\n';
  return { invalid, args: printed(output), files };
}

function bashMakes(rows: readonly Row[]): ReturnType<typeof outcome>[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-one-reader-'));
  try {
    const folders = rows.map((_, index) => path.join(dir, 'rows', nameOf(index)));
    for (const [index, folder] of folders.entries()) {
      mkdirSync(path.join(folder, 'work'), { recursive: true });
      writeFileSync(path.join(folder, 'work', 'in'), '');
      writeFileSync(path.join(folder, 'script.sh'), `${rows[index]?.text ?? ''}\n`);
    }
    inKooi(driver(dir), { worktree: dir, timeout: 60_000 });
    return folders.map(outcome);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('guard-one-reader/AC-9 against real bash (cage)', () => {
  // Why the guard refuses such a target: bash 5.2 takes the quotes off and expands it once more, bash 5.3 does not, and the
  // guard does not know which one runs. So the name of the file depends on the version.
  test(`guard-one-reader/AC-9 the file behind >& depends on the version of bash (${bashVersion})`, (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    ctx.skip(bashMajor < 5, `bash older than version 5 (${bashVersion})`);
    const [made] = bashMakes([row("x >&'a\\b'", ['x'])]);

    expect([
      { invalid: false, args: ['x'], files: ['ab'] },
      { invalid: false, args: ['x'], files: ['a\\b'] },
    ]).toContainEqual(made);
  }, 90_000);

  test(`guard-one-reader/AC-9 bash hands over the words and makes the files that the guard reads (${bashVersion})`, (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    ctx.skip(bashMajor < 5, `bash older than version 5 (${bashVersion})`);
    const made = bashMakes(ROWS);

    const seen = ROWS.map(({ text }, index) => ({ text, ...made[index] }));
    expect(seen).toStrictEqual(
      ROWS.map(({ text }) => {
        const { args, outs } = guardReads(text);
        return { text, invalid: false, args, files: outs };
      }),
    );
  }, 90_000);
});
