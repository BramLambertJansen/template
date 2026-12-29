import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseCommands } from '../../rails/hooks/lib/shell.mjs';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/vermogen.ts';
import { BASES } from './rolhek-aanvalscorpus.ts';
import { COMMENT_ROWS } from './shell-commentaar-rijen.ts';

// Spec rolhek-herstel/AC-5 and AC-6 (lessons #603 and #617): differential against real bash. Every row of a fixed corpus runs
// in bash, inside the cage (R-TOOL-03), in restricted mode with an empty PATH and builtins switched off; what bash tries to
// start as a command name is the observation. Every observed name must also be the first word of a segment of
// `parseCommands`; the reader may see more than bash, never less.

/** A row of the corpus. `bashZiet`: the names bash surely observes (for an attack row the dangerous name); never empty. */
interface Row {
  readonly name: string;
  readonly text: string;
  readonly bashSees: readonly string[];
}

const firstString = (command: string): string => command.split(' ')[0] ?? '';

// The rows of AC-4 that bash runs (see `shell-commentaar-rijen.ts` for the row bash refuses as a syntax error) and every
// base row from `rolhek-aanvalscorpus.ts` with its first word as `bashZiet`.
const ROWS: readonly Row[] = [
  ...COMMENT_ROWS.map((row) => ({
    name: `comment: ${row.name}`,
    text: row.text,
    bashSees: ['rm'],
  })),
  ...BASES.map((base) => ({
    name: `base: ${base.line}`,
    text: base.command,
    bashSees: [firstString(base.command)],
  })),
];

/** AC-6: a row that bash counts differently from the reader and the build does not solve, each with a reason of three words or more. */
const ACCEPTED: Readonly<Record<string, string>> = {};

/** Rows that the build of AC-4 must solve: these are never on the accepted list. */
const MANDATORY: ReadonlySet<string> = new Set(COMMENT_ROWS.map((row) => `comment: ${row.name}`));

// ---------- the checks, apart from bash (they also run without the cage) ----------

type Verdict = 'green' | 'red' | 'invalid';

/** The first word of a segment: after the leading assignments. */
function firstWord(words: readonly string[]): string | undefined {
  return words.find((word) => !/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(word));
}

function readerNames(text: string): ReadonlySet<string> {
  return new Set(
    parseCommands(text).flatMap(({ words }) => {
      const name = firstWord(words);
      return name === undefined ? [] : [name];
    }),
  );
}

/**
 * Invalid: an empty `bashZiet`, or bash does not observe a name from `bashZiet` (syntax error, refused redirect, early abort).
 * Red: bash observes a name that the reader does not have as a first word. Otherwise green.
 */
function judge(row: Row, observed: ReadonlySet<string>, reader: ReadonlySet<string>): Verdict {
  if (row.bashSees.length === 0 || row.bashSees.some((name) => name === '')) return 'invalid';
  if (row.bashSees.some((name) => !observed.has(name))) return 'invalid';
  return [...observed].some((name) => !reader.has(name)) ? 'red' : 'green';
}

/** AC-6: what is wrong with the accepted list itself. */
function listErrors(
  accepted: Readonly<Record<string, string>>,
  rows: readonly Row[],
  mandatory: ReadonlySet<string>,
): string[] {
  return Object.entries(accepted).flatMap(([name, reason]) => {
    const errors: string[] = [];
    if (!rows.some((row) => row.name === name)) errors.push(`${name}: is not in the corpus`);
    if (reason.trim().split(/\s+/).filter(Boolean).length < 3) errors.push(`${name}: reason shorter than three words`);
    if (mandatory.has(name)) errors.push(`${name}: a mandatory row (AC-4) is on the list`);
    return errors;
  });
}

/** AC-5 and AC-6: the result of all rows against the accepted list. Every list must be empty. */
function resultErrors(verdicts: Readonly<Record<string, Verdict>>, accepted: Readonly<Record<string, string>>) {
  const names = Object.keys(verdicts);
  return {
    invalid: names.filter((name) => verdicts[name] === 'invalid'),
    roodNietAanvaard: names.filter((name) => verdicts[name] === 'red' && !(name in accepted)),
    groenOpLijst: names.filter((name) => verdicts[name] === 'green' && name in accepted),
  };
}

const EMPTY = { invalid: [], roodNietAanvaard: [], groenOpLijst: [] };

describe('rolhek-herstel/AC-5: the corpus', () => {
  test('rolhek-herstel/AC-5: every row has a non-empty bashZiet with non-empty names', () => {
    const empty = ROWS.filter((row) => row.bashSees.length === 0 || row.bashSees.some((name) => name.trim() === ''));
    expect(empty.map((row) => row.name)).toEqual([]);
    expect(ROWS.length).toBeGreaterThan(0);
  });

  test('rolhek-herstel/AC-5: the corpus holds the AC-4 rows that bash runs and every base row from the attack corpus', () => {
    const names = new Set(ROWS.map((row) => row.name));
    expect(names.size).toBe(ROWS.length);
    for (const row of COMMENT_ROWS)
      expect({ row: row.name, erin: names.has(`comment: ${row.name}`) }).toEqual({ row: row.name, erin: true });
    expect(COMMENT_ROWS.length).toBe(12);
    for (const base of BASES)
      expect({ line: base.line, erin: names.has(`base: ${base.line}`) }).toEqual({
        line: base.line,
        erin: true,
      });
  });

  test('rolhek-herstel/AC-5: an empty bashZiet or a name that bash does not observe makes the row invalid, a missing reader name red', () => {
    const row: Row = { name: 'x', text: 'rm x', bashSees: ['rm'] };
    const see = (...names: string[]) => new Set(names);
    expect(judge({ ...row, bashSees: [] }, see('rm'), see('rm'))).toBe('invalid');
    expect(judge(row, see(), see('rm'))).toBe('invalid');
    expect(judge(row, see('rm'), see())).toBe('red');
    expect(judge(row, see('rm', 'E'), see('rm'))).toBe('red');
    expect(judge(row, see('rm'), see('rm', 'more'))).toBe('green');
  });

  test('rolhek-herstel/AC-5: the reader takes the first word after assignments as the name', () => {
    expect([...readerNames('X=1 ./foo/bar a; rm x')].sort()).toEqual(['./foo/bar', 'rm']);
  });
});

describe('rolhek-herstel/AC-6: the accepted list', () => {
  test('rolhek-herstel/AC-6: the list is valid: a reason of at least three words, no mandatory row, only rows from the corpus', () => {
    expect(listErrors(ACCEPTED, ROWS, MANDATORY)).toEqual([]);
  });

  test('rolhek-herstel/AC-6: the six forms and the variants from AC-4 are mandatory, each of their rows is in VERPLICHT', () => {
    expect(COMMENT_ROWS.length).toBe(12);
    expect(COMMENT_ROWS.filter((row) => !MANDATORY.has(`comment: ${row.name}`))).toEqual([]);
  });

  // `shell-commentaar.test.ts` has its own copy of the rows (leerpunt-bewijs: no import that is missing on the base);
  // every row here is there literally as a name, so the reader test and the bash test check the same rows.
  test('rolhek-herstel/AC-6: the reader test of AC-4 has the same rows', () => {
    const readerTest = readFileSync('test/hooks/shell-commentaar.test.ts', 'utf8');
    const missing = COMMENT_ROWS.filter((row) => !readerTest.includes(row.name));
    expect(missing.map((row) => row.name)).toEqual([]);
  });

  test('rolhek-herstel/AC-6: a reason shorter than three words, a mandatory row and an unknown row on the list are errors', () => {
    const rows: readonly Row[] = [
      { name: 'a', text: 'a', bashSees: ['a'] },
      { name: 'b', text: 'b', bashSees: ['b'] },
    ];
    expect(listErrors({ a: 'bash reads this differently' }, rows, new Set())).toEqual([]);
    expect(listErrors({ a: 'too short' }, rows, new Set())).toEqual(['a: reason shorter than three words']);
    expect(listErrors({ a: '   ' }, rows, new Set())).toEqual(['a: reason shorter than three words']);
    expect(listErrors({ b: 'bash reads this differently' }, rows, new Set(['b']))).toEqual([
      'b: a mandatory row (AC-4) is on the list',
    ]);
    expect(listErrors({ z: 'bash reads this differently' }, rows, new Set())).toEqual(['z: is not in the corpus']);
  });

  test('rolhek-herstel/AC-6: a row that turns green and is on the list is red (the list shrinks along)', () => {
    expect(resultErrors({ a: 'green', b: 'red', c: 'red' }, { b: 'bash reads this differently' })).toEqual({
      ...EMPTY,
      roodNietAanvaard: ['c'],
    });
    expect(resultErrors({ a: 'green' }, { a: 'bash reads this differently' })).toEqual({
      ...EMPTY,
      groenOpLijst: ['a'],
    });
    expect(resultErrors({ a: 'invalid' }, {})).toEqual({ ...EMPTY, invalid: ['a'] });
    expect(resultErrors({ a: 'green', b: 'red' }, { b: 'bash reads this differently' })).toEqual(EMPTY);
  });
});

// ---------- the differential test against real bash, in the cage ----------

const bashVersion = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash unknown';
const bashMajorVersion = Number(/version (\d+)\./.exec(bashVersion)?.[1] ?? '0');

/**
 * The prelude is a data file that bash itself reads before it enters restricted mode (BASH_ENV). It switches off every
 * builtin except `builtin`, `enable`, `trap`, `set`, `shopt`, `return` and `printf`, and catches every command name without
 * `/` in `command_not_found_handle` (the handler status comes from `HANDLER_STATUS`); a DEBUG trap (`set -T`) adds the names
 * with `/`. The observations go to file descriptor 3, not to stdout: the output of a command substitution
 * (`$(…)`, backticks) goes to the caller and loses the NUL characters, so a name inside it never reaches stdout.
 */
const PRELUDE = `for __n in $(compgen -b); do
  case $__n in
    builtin|enable|trap|set|shopt|return|printf) ;;
    *) enable -n "$__n" ;;
  esac
done
command_not_found_handle() {
  if [[ -n $__nf ]]; then return 127; fi
  __nf=1
  printf '%s\\0' "$1" >&3
  return "$HANDLER_STATUS"
}
__dbg() {
  __c=$BASH_COMMAND
  while [[ $__c =~ ^[A-Za-z_][A-Za-z_0-9]*=[^[:space:]]*[[:space:]]+(.*)$ ]]; do __c=\${BASH_REMATCH[1]}; done
  __c=\${__c%%[[:space:]]*}
  if [[ $__c == */* ]]; then printf '%s\\0' "$__c" >&3; fi
  return 0
}
trap __dbg DEBUG
set -T
`;

const STATUSES = ['0', '1'] as const;
const EXTGLOB = ['-O', '+O'] as const;

/** The command the cage runs: every row four times, with an empty PATH only in the environment of the innermost call. */
function driver(map: string): string {
  return [
    'BASHPAD=$(command -v bash)',
    `for rij in ${map}/rows/*; do`,
    '  n=${rij##*/}',
    `  for status in ${STATUSES.join(' ')}; do`,
    `    for ext in ${EXTGLOB.join(' ')}; do`,
    `      env -i PATH=${map}/empty BASH_ENV=${map}/prelude.sh HANDLER_STATUS=$status "$BASHPAD" --restricted --noprofile --norc $ext extglob "$rij" 3> "${map}/out/$n.$status$ext" > /dev/null 2>&1 < /dev/null`,
    '    done',
    '  done',
    'done',
    'exit 0',
  ].join('\n');
}

/** Per row the union of the four runs: every command name that bash tried to start. */
function bashNames(rows: readonly Row[]): ReadonlyMap<string, ReadonlySet<string>> {
  const map = mkdtempSync(path.join(tmpdir(), 'shell-woorden-'));
  try {
    for (const submap of ['rows', 'out', 'empty']) mkdirSync(path.join(map, submap));
    writeFileSync(path.join(map, 'prelude.sh'), PRELUDE);
    rows.forEach((row, index) => {
      writeFileSync(path.join(map, 'rows', `r${String(index).padStart(3, '0')}.sh`), `${row.text}\n`);
    });
    inKooi(driver(map), { worktree: map, timeout: 120_000 });
    const out = new Map<string, Set<string>>();
    rows.forEach((row, index) => {
      const names = new Set<string>();
      for (const status of STATUSES)
        for (const ext of EXTGLOB) {
          const file = path.join(map, 'out', `r${String(index).padStart(3, '0')}.sh.${status}${ext}`);
          for (const name of readFileSync(file, 'utf8').split('\u0000').slice(0, -1)) names.add(name);
        }
      out.set(row.name, names);
    });
    return out;
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

describe('rolhek-herstel/AC-5: differential against real bash (cage)', () => {
  test(`rolhek-herstel/AC-5: every command name that bash observes is also a first word of the reader (${bashVersion})`, (ctx) => {
    ctx.skip(vermogen('kooi').missing, vermogen('kooi').message);
    ctx.skip(bashMajorVersion < 5, `bash older than version 5 (${bashVersion})`);
    const observed = bashNames(ROWS);
    const verdicts = Object.fromEntries(
      ROWS.map((row): [string, Verdict] => [
        row.name,
        judge(row, observed.get(row.name) ?? new Set(), readerNames(row.text)),
      ]),
    );
    const errors = resultErrors(verdicts, ACCEPTED);
    // On a red row: which names the reader misses, so the message shows the cause.
    const mist = Object.fromEntries(
      errors.roodNietAanvaard.map((name) => {
        const row = ROWS.find((candidate) => candidate.name === name);
        const reader = readerNames(row?.text ?? '');
        return [name, [...(observed.get(name) ?? [])].filter((bashName) => !reader.has(bashName))];
      }),
    );
    expect({ ...errors, mist }).toEqual({ ...EMPTY, mist: {} });
  });
});
