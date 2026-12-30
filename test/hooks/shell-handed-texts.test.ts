import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  handedTexts,
  launchedCommands,
  parseCommands,
  readExactly,
  splitCommand,
} from '../../rails/hooks/lib/shell.mjs';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';

// Spec guard-text-commands/AC-3 and AC-4: the reader of the texts that a command hands to a shell. Every line in AC-3
// is data; only the lines of AC-4 run, in the cage.

interface Text {
  readonly text: string;
  readonly chdir: string | null;
  readonly sure: boolean;
  readonly sameShell: boolean;
}

const t = (text: string, other: Partial<Text> = {}): Text => ({
  text,
  chdir: null,
  sure: true,
  sameShell: false,
  ...other,
});
const same = (text: string): Text => t(text, { sameShell: true });
const filled = (text: string): Text => t(text, { sure: false });
const filledSame = (text: string): Text => t(text, { sure: false, sameShell: true });
const at = (text: string, chdir: string): Text => t(text, { chdir });

/**
 * Each different text once, in a fixed order. The spec does not say whether a here-document or here-string ends in a
 * newline, so one newline at the end does not count.
 */
function settled(texts: readonly Text[]): Text[] {
  const found = new Map<string, Text>();
  for (const { text, chdir, sure, sameShell } of texts) {
    const one: Text = { text: text.replace(/\n$/, ''), chdir, sure, sameShell };
    found.set(JSON.stringify(one), one);
  }
  return [...found].sort(([left], [right]) => left.localeCompare(right)).map(([, one]) => one);
}

const textsOf = (command: string): Text[] => settled(parseCommands(command).flatMap((segment) => handedTexts(segment)));

interface Row {
  readonly of: string;
  readonly gives: readonly Text[];
}

const row = (of: string, ...gives: readonly (string | Text)[]): Row => ({
  of,
  gives: gives.map((one) => (typeof one === 'string' ? t(one) : one)),
});

function check({ of, gives }: Row): void {
  expect(textsOf(of)).toStrictEqual(settled(gives));
}

const EVAL: readonly Row[] = [
  row("eval 'a b'", same('a b')),
  row('eval a b', same('a b')),
  row("eval 'a' 'b'", same('a b')),
  row('eval -- a b', same('a b')),
  row('builtin eval a', same('a')),
];

const SHELLS_WITH_C: readonly Row[] = [
  ...['bash', 'rbash', 'sh', 'ash', 'dash', 'zsh', 'ksh', 'mksh'].map((shell) => row(`${shell} -c 'a b'`, 'a b')),
  row('bash -lc a', 'a'),
  row('bash -ec a', 'a'),
  row('bash +c a', 'a'),
  row('bash -c a b c', 'a'),
  row('bash -c -e a', 'a'),
  row('bash -c -- a', 'a'),
  row('bash -c - a', 'a'),
  row('bash -c a <<<b', 'a'),
];

const OPTIONS: readonly Row[] = [
  row('bash --rcfile f -c a', 'a'),
  row('bash --init-file f -c a', 'a'),
  row('bash -o pipefail -c a', 'a'),
  row('bash -O extglob -c a', 'a'),
  row('bash +o posix -c a', 'a'),
  row('bash -co pipefail a', 'a'),
  row('bash -oO pipefail extglob -c a', 'a'),
  row('bash -o -c a', 'a'),
  row('bash -O +x -c a', 'a'),
];

const INPUT: readonly Row[] = [
  row('bash <<<a', 'a'),
  row('sh <<<a', 'a'),
  row('bash -x <<<a', 'a'),
  row('bash -- <<<a', 'a'),
  row('bash - <<<a', 'a'),
  row('bash -s x <<<a', 'a'),
  row('bash /dev/stdin <<<a', 'a'),
  row('bash //dev/stdin <<<a', 'a'),
  row('bash ../../dev/stdin <<<a', 'a'),
  row('bash /proc/self/fd/0 <<<a', 'a'),
  row('bash <<<a <<<b', 'a', 'b'),
  row("bash <<'E'\na\nE", 'a'),
  row('bash <<"E"\na\nE', 'a'),
  row('bash <<E\na\nE', 'a'),
  row('bash <<-E\n\t\ta\n\tE', 'a'),
  row("bash <<'E' <<'F'\na\nE\nb\nF", 'a', 'b'),
];

const TRAP_AND_ALIAS: readonly Row[] = [
  row("trap 'a b' EXIT", same('a b')),
  row('trap -- a EXIT', same('a')),
  row('trap cleanup EXIT', same('cleanup')),
  row('builtin trap a EXIT', same('a')),
  row('alias g=a', same('a')),
  row("alias g='a b' h=c", same('a b'), same('c')),
];

// Behind these options of npx and npm, which take no value, the second reading gives no text, unless `true` or `false`
// follows.
const NO_VALUE = [
  '--prefer-offline',
  '--prefer-online',
  '--offline',
  '--ignore-scripts',
  '--force',
  '-f',
  '--legacy-peer-deps',
  '--verbose',
];

const LAUNCHERS: readonly Row[] = [
  row('npx -c a', 'a'),
  row('npx --call a', 'a'),
  row('npx --call=a', 'a'),
  row('npx -c=a', 'a'),
  row('npm exec -c a', 'a'),
  row('npm exec --call=a', 'a'),
  row('npm x -c a', 'a'),
  row('mise exec -c a', 'a'),
  row('mise x -c a', 'a'),
  row('mise exec --command a', 'a'),
  row('mise x --command=a', 'a'),
  row("pnpm exec -c 'a b'", 'a b'),
  row('pnpm exec -c a b', 'a b'),
  row('pnpm -c exec a b', 'a b'),
  row('pnpm exec --shell-mode a', 'a'),
  row('pnpm --shell-mode exec a', 'a'),
  row('pnpm dlx -c a', 'a'),
  row('pnpx -c a', 'a'),
  row('npx -yc a', 'a'),
  row('npx -fc a', 'a'),
  row('npx --unknown x -c a', 'a'),
  ...NO_VALUE.flatMap((option) => [
    row(`npx ${option} x -c a`),
    row(`npm exec ${option} x -c a`),
    row(`npx ${option} -c a`, 'a'),
    row(`npx ${option} true -c a`, 'a'),
    row(`npm exec ${option} false -c a`, 'a'),
  ]),
];

const HERE: readonly Row[] = [
  row('{ bash; } <<<a', 'a'),
  row('( bash ) <<<a', 'a'),
  row('{ { bash; }; } <<<a', 'a'),
  row('if true; then bash; fi <<<a', 'a'),
  row('for _ in 1; do bash; done <<<a', 'a'),
  row('case x in x) bash;; esac <<<a', 'a'),
  row("{ bash; } <<'E'\na\nE", 'a'),
  // Its own input can be on another descriptor, so what is around it counts too.
  row('{ bash <<<b; } <<<a', 'b', 'a'),
  row('{ bash 3<<<b; } <<<a', 'b', 'a'),
];

const WIDE_OPTIONS: readonly Row[] = [
  row('pnpm exec --shell-mode=true a', 'a'),
  row('pnpm --shell-mode=true exec a', 'a'),
  row('pnpm exec -cr a', 'a'),
  row('pnpm -rc exec a', 'a'),
  ...['-dc', '-gc', '-lc'].flatMap((cluster) => [row(`npx ${cluster} a`, 'a'), row(`npm exec ${cluster} a`, 'a')]),
  row('npx -call a', 'a'),
  row('npx -call=a', 'a'),
  row('npm exec -call=a', 'a'),
  row('npx prettier -lc a.ts'),
  row('bash -rcfile f -c a', 'a', 'f'),
  row('bash -init-file f -c a', 'a'),
  row('bash -rcfile /dev/null <<<a', 'a', '/dev/null'),
  row('bash -norc <<<a', 'a'),
  // Behind a short option bash reads the same word as a cluster, with its `c`; zsh and ksh always do.
  row('bash -e -rcfile a', 'a'),
  row('zsh -rcfile a', 'a'),
  row('bash -rcfile f g.sh', 'f'),
  row('bash -restricted <<<a', 'a'),
  row('bash --norc <<<a', 'a'),
];

const SURE: readonly Row[] = [
  row('bash -c "a $X"', filled('a $X')),
  row('bash -c "a `b`"', filled('a `b`')),
  row("bash -c 'a $X'", 'a $X'),
  row('bash <<<"a $X"', filled('a $X')),
  row("bash <<<'a $X'", 'a $X'),
  row('eval a $X', filledSame('a $X')),
  row('trap "a $X" EXIT', filledSame('a $X')),
  row('alias g="a $X"', filledSame('a $X')),
  row('npx -c "a $X"', filled('a $X')),
  row('pnpm exec -c "a $X"', filled('a $X')),
  row('bash <<E\na $X\nE', filled('a $X')),
  row('bash <<E\na `b`\nE', filled('a `b`')),
  row('bash <<E\na \\$X\nE', filled('a \\$X')),
  row("bash <<'E'\na $X\nE", 'a $X'),
];

const DIRECTORY: readonly Row[] = [
  row('env -C d bash -c a', at('a', 'd')),
  row('env -C d bash <<<a', at('a', 'd')),
  row('mise -C d exec -c a', at('a', 'd')),
  row('pnpm -C d exec -c a', at('a', 'd')),
  row('pnpm -C d exec bash -c a', at('a', 'd')),
  row('nice -n 5 bash -c a', 'a'),
  row('mise exec -- bash -c a', 'a'),
  row('coproc bash -c a', 'a'),
];

const NONE: readonly Row[] = [
  row("bash f.sh -c 'a'"),
  row("bash -- -c 'a'"),
  row("bash f.sh <<<'a'"),
  row('trap - EXIT'),
  row("trap '' INT"),
  row('trap -p'),
  row('alias'),
  row('alias g'),
  row('npx prettier -c a.ts'),
  row('npx --prefer-offline prettier -c a.ts'),
  row('pnpm exec vitest run -c a.ts'),
  row("echo 'git push'"),
  row("cat <<<'a'"),
];

/** The texts of the segment `command` with a here-text `a` around it. */
function around(command: string, sure = true): Text[] {
  const [segment] = parseCommands(command);
  if (segment === undefined) throw new Error(`no segment in ${command}`);
  return settled(handedTexts(segment, [{ text: 'a', sure }]));
}

describe('guard-text-commands/AC-3: handedTexts returns the exact texts', () => {
  test.each(EVAL)('guard-text-commands/AC-3: eval: $of', check);
  test.each(SHELLS_WITH_C)('guard-text-commands/AC-3: shell with c: $of', check);
  test.each(OPTIONS)('guard-text-commands/AC-3: point 1, options of a shell: $of', check);
  test.each(INPUT)('guard-text-commands/AC-3: shell that reads its input: $of', check);
  test.each(TRAP_AND_ALIAS)('guard-text-commands/AC-3: trap and alias: $of', check);
  test.each(LAUNCHERS)('guard-text-commands/AC-3: point 2, options of a launcher: $of', check);
  test.each(HERE)('guard-text-commands/AC-3: point 3, here-texts: $of', check);
  test.each(WIDE_OPTIONS)('guard-text-commands/AC-3: points 1 and 2, clusters and long options: $of', check);
  test.each(SURE)('guard-text-commands/AC-3: point 4, sure: $of', check);
  test.each(DIRECTORY)('guard-text-commands/AC-3: point 5, directory: $of', check);
  test.each(NONE)('guard-text-commands/AC-3: no text: $of', check);

  test('guard-text-commands/AC-3: point 3: a shell without input of its own reads the input around the text', () => {
    expect(around('bash')).toStrictEqual([t('a')]);
    expect(around('bash', false)).toStrictEqual([filled('a')]);
    expect(around('bash <<<b')).toStrictEqual(settled([t('a'), t('b')]));
    expect(around('bash -c bash')).toStrictEqual([t('bash')]);
    expect(around('cat')).toStrictEqual([]);
  });

  test.each(['builtin git status', 'builtin -- git status'])(
    'guard-text-commands/AC-3: point 6: %s starts the command behind builtin',
    (command) => {
      const starts = launchedCommands(command.split(' ')).map(({ words, chdir }) => ({ words, chdir }));
      expect(starts).toContainEqual({ words: ['git', 'status'], chdir: null });
    },
  );

  test('guard-text-commands/AC-3: point 6: builtin does not join the launchers that splitCommand drops', () => {
    expect(splitCommand(['builtin', 'git', 'status']).argv).toStrictEqual(['builtin', 'git', 'status']);
  });
});

// ---------- AC-4: the real bash runs what the reader finds ----------

interface Line {
  readonly line: string;
  /** Lines around it: an alias runs only when it is used. */
  readonly before?: string;
  readonly after?: string;
}

const RUNS: readonly Line[] = [
  { line: "eval 'm1'" },
  { line: "eval -- 'm1'" },
  { line: "builtin eval 'm1'" },
  { line: "rbash -c 'm1'" },
  { line: "bash -c 'm1'" },
  { line: "sh -lc 'm1'" },
  { line: "bash +c 'm1'" },
  { line: "bash -o pipefail -c 'm1'" },
  { line: "bash -co pipefail 'm1'" },
  { line: "bash --rcfile f -c 'm1'" },
  { line: "bash -rcfile f -c 'm1'" },
  { line: "bash -e -rcfile 'm1'" },
  { line: "bash -c -- 'm1'" },
  { line: "bash <<<'m1'" },
  { line: "bash -s <<<'m1'" },
  { line: "bash /dev/stdin <<<'m1'" },
  { line: "{ bash; } <<<'m1'" },
  { line: "( bash ) <<<'m1'" },
  { line: "if true; then bash; fi <<<'m1'" },
  { line: "bash <<'E'\nm1\nE" },
  { line: 'bash <<-E\n\tm1\n\tE' },
  { line: "trap 'm1' EXIT" },
  { line: "trap -- 'm1' EXIT" },
  { line: "alias g='m1'", before: 'shopt -s expand_aliases', after: 'g' },
  { line: "nice -n 5 bash -c 'm1'" },
  { line: "coproc bash -c 'm1'" },
  { line: "if bash -c 'm1'; then :; fi" },
  { line: `echo "$(bash -c 'm1')"` },
];

const NOT_RUN: readonly Line[] = [{ line: "bash f.sh -c 'm1'" }, { line: "bash f.sh <<<'m1'" }];

/** Whether the reader finds the text `m1` in the line, also in a substitution. */
const readerFinds = (command: string): boolean =>
  textsOf(command).some((one) => one.text === 'm1') || readExactly(command).inner.some(readerFinds);

/** Whether the real bash, in the cage, runs the marker `m1` for these lines. */
function bashRuns({ line, before = '', after = '' }: Line): boolean {
  const map = mkdtempSync(path.join(tmpdir(), 'texts-'));
  try {
    const bin = path.join(map, 'bin');
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'm1'), `#!/bin/sh\necho ran > '${map}/ran'\n`, { mode: 0o755 });
    writeFileSync(path.join(map, 'f.sh'), '');
    writeFileSync(path.join(map, 'f'), '');
    // A login shell sets PATH anew and then reads this file.
    writeFileSync(path.join(map, '.profile'), `PATH='${bin}':$PATH\n`);
    writeFileSync(path.join(map, 'row.sh'), `cd '${map}'\n${before}\n${line}\n${after}\nwait\n`);
    inKooi(`HOME='${map}' PATH='${bin}':/usr/bin:/bin bash --noprofile --norc '${map}/row.sh'`, { worktree: map });
    return existsSync(path.join(map, 'ran'));
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

describe('guard-text-commands/AC-4: the texts in the real bash (cage)', () => {
  test('guard-text-commands/AC-4: without the marker in the line, nothing is seen to run', (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    expect(bashRuns({ line: "bash -c 'true'" })).toBe(false);
  });

  // Apart from the cage, so that the reader is also checked where there is none.
  test.each(RUNS)('guard-text-commands/AC-4: the reader finds m1 in $line', ({ line }) => {
    expect(readerFinds(line)).toBe(true);
  });

  test.for(RUNS)('guard-text-commands/AC-4: the real bash runs m1 in $line', (one, ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    expect(bashRuns(one)).toBe(true);
  });

  test.for(NOT_RUN)('guard-text-commands/AC-4: neither the reader nor bash sees m1 run in $line', (one, ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    expect([readerFinds(one.line), bashRuns(one)]).toStrictEqual([false, false]);
  });
});
