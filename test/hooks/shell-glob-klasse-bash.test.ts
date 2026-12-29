import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { globClassRegex, globTextRegex } from '../../rails/hooks/lib/shell.mjs';

// Differential: `globKlasseRegex` and the real path `globTekstRegex` against real bash (lessons #618/#622,
// rolhek-vooraf/AC-3, rolhek-vooraf/AC-2 (c)); the differential test checks `globTekstRegex`, via `codeRegex`.
// Requirement: every bash match is also a match of the code. The code may be stricter (more matches), never narrower: a
// glob that bash matches on `.git` and the code does not is a bypass. The code works under flag `i` on purpose.

// Bash runs under `LC_ALL=C`. Under UTF-8 with `globasciiranges` (default since bash 5) ranges for ASCII targets equal
// those under C, so the outcome for `.git` and `lefthook.yml` does not differ per locale.
const bashEnv = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', LC_ALL: 'C' };
const version = spawnSync('bash', ['--version'], { env: bashEnv, encoding: 'utf8' });
const bashVersionLine = version.status === 0 ? (version.stdout.split('\n', 1)[0] ?? '') : '';
const bashMajorVersion = Number(/version (\d+)\./.exec(bashVersionLine)?.[1] ?? '0');
// The test uses `mapfile` (bash 4+); macOS ships bash 3.2 and so skips it.
const bashPresent = bashMajorVersion >= 4;

// Every group has a stem; the names are the stem plus one character or nothing, the patterns the stem plus a class.
const TRUNKS = ['.gi', 'lefthook.ym', 'g'];
const AFTER_TRUNK = [
  '',
  't',
  'T',
  'l',
  'L',
  'a',
  'z',
  'h',
  'H',
  '-',
  ']',
  '[',
  '^',
  '!',
  '.',
  ':',
  '=',
  '0',
  '5',
  ' ',
  'x',
];
const ATOMS = [
  'a',
  'z',
  'l',
  't',
  'L',
  '-',
  '!',
  '^',
  ']',
  '[',
  '.',
  '0',
  '9',
  '[:digit:]',
  '[:alpha:]',
  '[:upper:]',
  '[:lower:]',
  '[:punct:]',
  '[:foo:]',
  '[=a=]',
  '[=-=]',
  '[.a.]',
  '[.z.]',
  '[.-.]',
  '[.l.]',
];
// Group for the three-atom layer: only the deciding names, otherwise the test runs too long.
const THREE_ATOMS = TRUNKS.length;
// Group for names of two characters after the stem `.g` against patterns with two named parts. Reason for this corpus:
// bash 5.2 skips a character after a matched named part (the class then ends later or, at a `[`, earlier), bash 5.3 does
// not; the test checks the code, not a model of 5.2.
const TWO_PARTS = TRUNKS.length + 1;
const TWO_PARTS_TRUNK = '.g';
const TWO_PARTS_CHARS = ['i', 't', 'z', 'm', 'l', ']', '[', '='];
const TWO_PARTS_ATOMS = ['[=i=]', '[=z=]', '[:alpha:]', '[.i.]', '[=x=]'];
const TWO_PARTS_TAILS = ['', ']', '[t]', 'x]', '[x', ']]', '[=i=]', '[=z=]]'];
const THREE_ATOMS_NAMES = ['.git', '.GIT', '.gi]', '.gi-', '.gi!', '.gi^', '.gi['];
const POSIX_NAMES = [
  'alnum',
  'alpha',
  'ascii',
  'blank',
  'cntrl',
  'digit',
  'graph',
  'lower',
  'print',
  'punct',
  'space',
  'upper',
  'word',
  'xdigit',
];

function lengthUntil(length: number): string[] {
  let layer: string[] = [''];
  const all: string[] = [];
  for (let step = 0; step < length; step += 1) {
    layer = layer.flatMap((before) => ATOMS.map((atom) => before + atom));
    all.push(...layer);
  }
  return all;
}

function patterns(): { group: number; pattern: string }[] {
  const list: { group: number; pattern: string }[] = [];
  const standalone = [
    '[',
    '[]',
    '[!]',
    '[^]',
    '[]]',
    '[!]]',
    '[]a]',
    '[]-a]',
    '[a-]',
    '[-a]',
    '[a-z]',
    '[z-a]',
    '[!z-a]',
    '[^z-a]',
    '[a-a]',
    '[[:alpha:]-z]',
    '[a-[:alpha:]]',
    '[[=a=]-z]',
    '[a-[=z=]]',
    '[[.a.]-z]',
    '[a-[.z.]]',
    '[[.a.]-[.z.]]',
    '[[.-.]]',
    '[[.-.]-z]',
    '[a-[.-.]]',
    '[[.].]]',
    '[[.[.]]',
    '[[:digit:]',
    '[[:digit:]]]',
    '[[:bogus:]]',
    '[[:',
    '[[:]',
    '[[.]',
    '[[=]',
    '[[=]=]]',
    '[[=ab=]]',
    '[[.ab.]]',
    '[[:digit:]-[:alpha:]]',
    '[!-]',
    '[--/]',
    '[+--]',
    '[a-c-e]',
    '[[.a.]-]',
    '[!]a]',
    '[!]]a]',
    '[\\]]',
    '[\\a]',
    '[a\\-z]',
    // Reason for these forms: bash 5.2 skips the next character after a matched `[=x=]` (the class closes only at a later
    // `]`), 5.3 does not. Same forms with `[:naam:]` and `[.x.]`, so this difference shows in CI (Ubuntu 24.04, bash 5.2).
    // Then malformed parts that swallow a `]` (review #622): bash 5.2 matches `.gi[t[=][x=]` on `.git`.
    '[t[=][x=]',
    '[t[:][x:]',
    '[t[.][x.]',
    '[[=][t]',
    '[[=t=]]x]',
    '[[=t=]]]',
    '[![=t=]]x]',
    '[[=t=]]x]y]',
    '[[:alpha:]]x]',
    '[[:alpha:]]]',
    '[![:alpha:]]x]',
    '[[:alpha:]]x]y]',
    '[[.t.]]x]',
    '[[.t.]]]',
    '[![.t.]]x]',
    '[[.t.]]x]y]',
  ];
  TRUNKS.forEach((trunk, group) => {
    for (const body of ['', ...lengthUntil(2)])
      for (const before of ['', '!', '^']) list.push({ group, pattern: `${trunk}[${before}${body}]` });
    for (const core of standalone) list.push({ group, pattern: trunk + core });
    for (const name of POSIX_NAMES) {
      list.push({ group, pattern: `${trunk}[[:${name}:]]` });
      list.push({ group, pattern: `${trunk}[![:${name}:]]` });
    }
  });
  // 3 atoms only for the stem that matters (`.git`) and against the deciding names (group DRIE_ATOMEN).
  for (const body of lengthUntil(3).filter((text) => text.length > 0)) {
    for (const before of ['', '!']) list.push({ group: THREE_ATOMS, pattern: `.gi[${before}${body}]` });
  }
  const paren = TWO_PARTS_ATOMS.flatMap((first) => TWO_PARTS_ATOMS.map((second) => first + second));
  for (const pair of paren) {
    for (const tail of TWO_PARTS_TAILS) {
      for (const before of ['', '!'])
        list.push({ group: TWO_PARTS, pattern: `${TWO_PARTS_TRUNK}[${before}${pair}${tail}` });
    }
  }
  return list;
}

function names(): { group: number; name: string }[] {
  const list: { group: number; name: string }[] = [];
  TRUNKS.forEach((trunk, group) => {
    for (const after of AFTER_TRUNK) list.push({ group, name: trunk + after });
  });
  // Upper case and the full names: `.git` and `gh` are already in stem plus character; `lefthook.yml` too (`l`).
  list.push({ group: 0, name: '.GIT' }, { group: 1, name: 'LEFTHOOK.YML' }, { group: 2, name: 'gH' });
  for (const name of THREE_ATOMS_NAMES) list.push({ group: THREE_ATOMS, name });
  list.push({ group: TWO_PARTS, name: TWO_PARTS_TRUNK });
  for (const one of TWO_PARTS_CHARS) {
    list.push({ group: TWO_PARTS, name: TWO_PARTS_TRUNK + one });
    for (const two of TWO_PARTS_CHARS) list.push({ group: TWO_PARTS, name: TWO_PARTS_TRUNK + one + two });
  }
  return list;
}

// One bash run per group (patterns and names of that group), so bash does not run over names of other groups.
const BASH_SCRIPT = `
mapfile -t P < "$1"
mapfile -t N < "$2"
for pi in "\${!P[@]}"; do
  patroon=\${P[pi]}
  uit=
  for ni in "\${!N[@]}"; do
    if [[ \${N[ni]} == $patroon ]]; then uit+="$ni,"; fi
  done
  printf '%s\\n' "$uit"
done
`;

function bashGroup(map: string, patterns: string[], namesList: string[]): Set<number>[] {
  writeFileSync(path.join(map, 'p.txt'), patterns.join('\n') + '\n');
  writeFileSync(path.join(map, 'n.txt'), namesList.join('\n') + '\n');
  writeFileSync(path.join(map, 'run.sh'), BASH_SCRIPT);
  const out = spawnSync('bash', [path.join(map, 'run.sh'), path.join(map, 'p.txt'), path.join(map, 'n.txt')], {
    env: bashEnv,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (out.status !== 0) throw new Error(`bash failed: ${out.stderr}`);
  return out.stdout
    .split('\n')
    .slice(0, patterns.length)
    .map(
      (line) =>
        new Set(
          line
            .split(',')
            .filter((part) => part !== '')
            .map(Number),
        ),
    );
}

/** Per pattern the indexes (in `nms`) of the names that bash matches the pattern on. */
function bashHits(pats: { group: number; pattern: string }[], nms: { group: number; name: string }[]): Set<string>[] {
  const map = mkdtempSync(path.join(tmpdir(), 'glob-klasse-'));
  try {
    const out: Set<string>[] = pats.map(() => new Set<string>());
    for (const group of new Set(pats.map((item) => item.group))) {
      const patIdx = pats.flatMap((item, index) => (item.group === group ? [index] : []));
      const nameIdx = nms.flatMap((item, index) => (item.group === group ? [index] : []));
      const hits = bashGroup(
        map,
        patIdx.map((index) => pats[index]?.pattern ?? ''),
        nameIdx.map((index) => nms[index]?.name ?? ''),
      );
      hits.forEach((set, local) => {
        const target = out[patIdx[local] ?? 0];
        for (const localName of set) target?.add(String(nameIdx[localName]));
      });
    }
    return out;
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * The whole glob word as a regex via `globTekstRegex`, with the same options as `stukRegex` (zelfladend.mjs: `teken` for `*`,
 * `?` and literal; `elk` `[^/]`; `alles` `[\s\S]*`; `ruim: false`), but without the `(?!\.)` prefix. So the test checks the
 * real path and not `globKlasseRegex` alone.
 */
function codeRegex(pattern: string): RegExp {
  const char = (char: string): string => {
    if (char === '*') return '[^/]*';
    if (char === '?') return '[^/]';
    return char.replace(/[.+^${}()|\\[\]]/g, '\\$&');
  };
  const { regex } = globTextRegex(pattern, { char, each: '[^/]', wildcard: '[\\s\\S]*', clean: false });
  return new RegExp(`^${regex}$`, 'i');
}

describe.skipIf(!bashPresent)(
  'globTekstRegex (the real path) and globKlasseRegex against bash: the code is never narrower than bash',
  () => {
    beforeAll(() => {
      expect(bashVersionLine).toMatch(/^GNU bash, version \d+\.\d+\.\d+\b/);
      // The default Vitest reporter hides console output for passing tests.
      process.stdout.write(`${bashVersionLine}\n`);
    });

    const pats = patterns();
    const nms = names();

    test('every bash match is also a match of the code', () => {
      const hits = bashHits(pats, nms);
      const failed: string[] = [];
      let bashYes = 0;
      pats.forEach((item, index) => {
        const regex = codeRegex(item.pattern);
        for (const nameIndex of hits[index] ?? []) {
          bashYes += 1;
          const name = nms[Number(nameIndex)]?.name ?? '';
          if (!regex.test(name))
            failed.push(`pattern ${JSON.stringify(item.pattern)} name ${JSON.stringify(name)}: bash yes, code no`);
        }
      });
      expect(bashYes).toBeGreaterThan(1000);
      const paren = pats.reduce((sum, item) => sum + nms.filter((name) => name.group === item.group).length, 0);
      expect(paren).toBeGreaterThan(300_000);
      const patternsWrong = [...new Set(failed.map((line) => line.split(' name ')[0]))];
      expect(patternsWrong).toEqual([]);
      expect(failed).toEqual([]);
    }, 120_000);

    test('the bash outcome for the bypass routes from the reviews is as expected (check on the corpus itself)', () => {
      const own = [
        { group: 0, pattern: '.gi[a-[.z.]]' },
        { group: 0, pattern: '.gi[[.a.]-z]' },
        { group: 1, pattern: 'lefthook.ym[a-[:digit:]l]' },
        { group: 0, pattern: '.g[[=i=][=z=][t]' },
        { group: 1, pattern: 'lefthook.y[[=m=][=z=][l]' },
      ];
      const list = [
        { group: 0, name: '.git' },
        { group: 1, name: 'lefthook.yml' },
      ];
      const [one, two, three, four, five] = bashHits(own, list);
      expect([...(one ?? [])]).toEqual(['0']);
      expect([...(two ?? [])]).toEqual(['0']);
      expect([...(three ?? [])]).toEqual([]);
      // Bash 5.2 (CI) matches this: after a matched `[=i=]` the `[` of `[=z=]` is skipped and the class closes at `=]`;
      // the rest `[t]` is a new class. Bash 5.3 (local) probably not. So bash yes or no; the code says yes in both cases.
      for (const bash of [four, five]) expect(bash?.size ?? 0).toBeLessThanOrEqual(1);
      expect(codeRegex('.g[[=i=][=z=][t]').test('.git')).toBe(true);
      expect(codeRegex('lefthook.y[[=m=][=z=][l]').test('lefthook.yml')).toBe(true);
    });

    // Pairs from the CI failure list (bash 5.2 on 165c57b): bash yes, so the code must say yes, on every bash version
    // (owner decision 7 November 2026: a class with a named part fails closed).
    test.each([
      ['.gi[![=a=]]^]', '.git'],
      ['.gi[[=a=]]]', '.gi]'],
    ])('the code says yes for %s with %s (CI failure list)', (pattern, name) => {
      expect(codeRegex(pattern).test(name)).toBe(true);
    });

    // Malformed named part that swallows the last `]` (review #622): bash 5.2 matches `.gi[t[=][x=]` on `.git`; the code
    // must say yes on every bash version.
    test.each([
      ['.gi[t[=][x=]', '.git'],
      ['.gi[t[:][x:]', '.git'],
      ['.gi[t[.][x.]', '.git'],
    ])('the code says yes for %s with %s (malformed part swallows a ])', (pattern, name) => {
      expect(codeRegex(pattern).test(name)).toBe(true);
    });

    // `globKlasseRegex` itself: the class covers at least the bash 5.3 reading (`[[=a=]]` plus the rest as literal).
    test('globKlasseRegex gives for `.gi[[=a=]]]` and `.gi[![=a=]]x]` a class that covers at least the bash 5.3 reading', () => {
      const one = globClassRegex('.gi[[=a=]]]', 3);
      const two = globClassRegex('.gi[![=a=]]x]', 3);
      // 5.3: class `[[=a=]]` (end 8) and negation `[![=a=]]` (end 9); a class that reaches further covers that too.
      expect(one?.end).toBeGreaterThanOrEqual(8);
      expect(two?.end).toBeGreaterThanOrEqual(9);
      expect(new RegExp(`^${one?.regex ?? '(?!)'}$`, 'i').test('a')).toBe(true);
      expect(new RegExp(`^${two?.regex ?? '(?!)'}$`, 'i').test('t')).toBe(true);
    });

    // At command level (review B3): the tokenizer removes escapes and quotes before the conversion, bash reads them as
    // class characters. Raw words with escapes and quotes in a class, against `[[ naam == <ruw woord> ]]` in bash. Fails
    // only when bash matches a self-loading name and `decide` gives no deny for the developer. Falls under the skip above.
    describe('role gate (decide): a class with an escape or quote that bash lets match a self-loading name', () => {
      const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
      const ctx = {
        root: '/repo',
        cwd: '/repo',
        config,
        read: () => null,
        committed: () => false,
        isDir: () => false,
        branch: 'feat/x',
      };
      const deny = (command: string): boolean =>
        decide({ tool_name: 'Bash', tool_input: { command }, agent_type: 'developer' }, ctx).deny.length > 0;

      test.each(RAW_TRUNKS)(
        '$naam: every raw word that bash matches is deny for the developer',
        ({ trunk, name, command }) => {
          const words = rawClasses().map((className) => trunk + className);
          const hits = bashRawHits(name, words);
          expect(hits.size).toBeGreaterThan(100);
          const failed = [...hits]
            .map((index) => words[index] ?? '')
            .filter((word) => !deny(command(word)))
            .map((word) => `${command(word)}: bash matches ${name}, no deny`);
          expect(failed).toEqual([]);
        },
        60_000,
      );

      test('the bash outcome for the B3 routes is as expected (check on the corpus itself)', () => {
        const words = [".gi[a'\\'-u]", '.gi[a\\]t]', '.gi[\\!t]'];
        expect([...bashRawHits('.git', words)]).toEqual([0, 1, 2]);
      });
    });
  },
);

// Raw words for the test above; the bash side is in `bashRuwTreffers`.
const RAW_ATOMS = [
  't',
  'a',
  'u',
  '!',
  '^',
  ']',
  '-',
  '\\!',
  '\\^',
  '\\]',
  '\\-',
  "'\\'",
  '"\\\\"',
  "'-'",
  "'!'",
  "'^'",
  "']'",
  '\\t',
];
const EXTRA_RAW_CLASSES = ['[a\\]t]', "[a'\\'-u]", '[\\!t]', '[!\\t]', '[\\^t]', '[a\\-u]'];
const RAW_TRUNKS = [
  { trunk: '.gi', name: '.git', command: (word: string) => `echo x > ${word}/config` },
  { trunk: 'lefthook.ym', name: 'lefthook.yml', command: (word: string) => `echo x > ${word}` },
];

function rawClasses(): string[] {
  let layer = [''];
  const classes = new Set<string>(EXTRA_RAW_CLASSES);
  for (let step = 0; step < 3; step += 1) {
    layer = layer.flatMap((before) => RAW_ATOMS.map((atom) => before + atom));
    for (const body of layer) classes.add(`[${body}]`);
  }
  return [...classes];
}

/** Indexes of the words on which bash matches `naam` (the word stands raw in a `[[ ]]`, as in a command). */
function bashRawHits(name: string, words: string[]): Set<number> {
  const map = mkdtempSync(path.join(tmpdir(), 'glob-klasse-ruw-'));
  try {
    const script = words.map((word, index) => `[[ $1 == ${word} ]] && echo ${String(index)}`).join('\n') + '\nexit 0\n';
    writeFileSync(path.join(map, 'run.sh'), script);
    const out = spawnSync('bash', [path.join(map, 'run.sh'), name], {
      env: bashEnv,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (out.status !== 0) throw new Error(`bash failed: ${out.stderr}`);
    return new Set(
      out.stdout
        .split('\n')
        .filter((line) => line !== '')
        .map(Number),
    );
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}
