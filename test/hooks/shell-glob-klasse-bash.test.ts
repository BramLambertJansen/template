import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { globKlasseRegex, globTekstRegex } from '../../rails/hooks/lib/shell.mjs';

// Differential: `globKlasseRegex` and the real path `globTekstRegex` against real bash (lessons #618/#622,
// rolhek-vooraf/AC-3, rolhek-vooraf/AC-2 (c)); the differential test checks `globTekstRegex`, via `codeRegex`.
// Requirement: every bash match is also a match of the code. The code may be stricter (more matches), never narrower: a
// glob that bash matches on `.git` and the code does not is a bypass. The code works under flag `i` on purpose.

// Bash runs under `LC_ALL=C`. Under UTF-8 with `globasciiranges` (default since bash 5) ranges for ASCII targets equal
// those under C, so the outcome for `.git` and `lefthook.yml` does not differ per locale.
const bashOmgeving = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', LC_ALL: 'C' };
const versie = spawnSync('bash', ['--version'], { env: bashOmgeving, encoding: 'utf8' });
const bashVersieregel = versie.status === 0 ? (versie.stdout.split('\n', 1)[0] ?? '') : '';
const bashHoofdversie = Number(/version (\d+)\./.exec(bashVersieregel)?.[1] ?? '0');
// The test uses `mapfile` (bash 4+); macOS ships bash 3.2 and so skips it.
const bashAanwezig = bashHoofdversie >= 4;

// Every group has a stem; the names are the stem plus one character or nothing, the patterns the stem plus a class.
const STAMMEN = ['.gi', 'lefthook.ym', 'g'];
const NA_STAM = [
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
const ATOMEN = [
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
const DRIE_ATOMEN = STAMMEN.length;
// Group for names of two characters after the stem `.g` against patterns with two named parts. Reason for this corpus:
// bash 5.2 skips a character after a matched named part (the class then ends later or, at a `[`, earlier), bash 5.3 does
// not; the test checks the code, not a model of 5.2.
const TWEE_DELEN = STAMMEN.length + 1;
const TWEE_DELEN_STAM = '.g';
const TWEE_DELEN_TEKENS = ['i', 't', 'z', 'm', 'l', ']', '[', '='];
const TWEE_DELEN_ATOMEN = ['[=i=]', '[=z=]', '[:alpha:]', '[.i.]', '[=x=]'];
const TWEE_DELEN_STAARTEN = ['', ']', '[t]', 'x]', '[x', ']]', '[=i=]', '[=z=]]'];
const DRIE_ATOMEN_NAMEN = ['.git', '.GIT', '.gi]', '.gi-', '.gi!', '.gi^', '.gi['];
const POSIX_NAMEN = [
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

function lengteTot(lengte: number): string[] {
  let laag: string[] = [''];
  const alle: string[] = [];
  for (let stap = 0; stap < lengte; stap += 1) {
    laag = laag.flatMap((voor) => ATOMEN.map((atoom) => voor + atoom));
    alle.push(...laag);
  }
  return alle;
}

function patronen(): { groep: number; patroon: string }[] {
  const lijst: { groep: number; patroon: string }[] = [];
  const zelfstandig = [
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
  STAMMEN.forEach((stam, groep) => {
    for (const body of ['', ...lengteTot(2)])
      for (const voor of ['', '!', '^']) lijst.push({ groep, patroon: `${stam}[${voor}${body}]` });
    for (const kern of zelfstandig) lijst.push({ groep, patroon: stam + kern });
    for (const naam of POSIX_NAMEN) {
      lijst.push({ groep, patroon: `${stam}[[:${naam}:]]` });
      lijst.push({ groep, patroon: `${stam}[![:${naam}:]]` });
    }
  });
  // 3 atoms only for the stem that matters (`.git`) and against the deciding names (group DRIE_ATOMEN).
  for (const body of lengteTot(3).filter((tekst) => tekst.length > 0)) {
    for (const voor of ['', '!']) lijst.push({ groep: DRIE_ATOMEN, patroon: `.gi[${voor}${body}]` });
  }
  const paren = TWEE_DELEN_ATOMEN.flatMap((eerste) => TWEE_DELEN_ATOMEN.map((tweede) => eerste + tweede));
  for (const paar of paren) {
    for (const staart of TWEE_DELEN_STAARTEN) {
      for (const voor of ['', '!'])
        lijst.push({ groep: TWEE_DELEN, patroon: `${TWEE_DELEN_STAM}[${voor}${paar}${staart}` });
    }
  }
  return lijst;
}

function namen(): { groep: number; naam: string }[] {
  const lijst: { groep: number; naam: string }[] = [];
  STAMMEN.forEach((stam, groep) => {
    for (const na of NA_STAM) lijst.push({ groep, naam: stam + na });
  });
  // Upper case and the full names: `.git` and `gh` are already in stem plus character; `lefthook.yml` too (`l`).
  lijst.push({ groep: 0, naam: '.GIT' }, { groep: 1, naam: 'LEFTHOOK.YML' }, { groep: 2, naam: 'gH' });
  for (const naam of DRIE_ATOMEN_NAMEN) lijst.push({ groep: DRIE_ATOMEN, naam });
  lijst.push({ groep: TWEE_DELEN, naam: TWEE_DELEN_STAM });
  for (const een of TWEE_DELEN_TEKENS) {
    lijst.push({ groep: TWEE_DELEN, naam: TWEE_DELEN_STAM + een });
    for (const twee of TWEE_DELEN_TEKENS) lijst.push({ groep: TWEE_DELEN, naam: TWEE_DELEN_STAM + een + twee });
  }
  return lijst;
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

function bashGroep(map: string, patronen: string[], namenLijst: string[]): Set<number>[] {
  writeFileSync(path.join(map, 'p.txt'), patronen.join('\n') + '\n');
  writeFileSync(path.join(map, 'n.txt'), namenLijst.join('\n') + '\n');
  writeFileSync(path.join(map, 'run.sh'), BASH_SCRIPT);
  const uit = spawnSync('bash', [path.join(map, 'run.sh'), path.join(map, 'p.txt'), path.join(map, 'n.txt')], {
    env: bashOmgeving,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (uit.status !== 0) throw new Error(`bash failed: ${uit.stderr}`);
  return uit.stdout
    .split('\n')
    .slice(0, patronen.length)
    .map(
      (regel) =>
        new Set(
          regel
            .split(',')
            .filter((deel) => deel !== '')
            .map(Number),
        ),
    );
}

/** Per pattern the indexes (in `nms`) of the names that bash matches the pattern on. */
function bashTreffers(
  pats: { groep: number; patroon: string }[],
  nms: { groep: number; naam: string }[],
): Set<string>[] {
  const map = mkdtempSync(path.join(tmpdir(), 'glob-klasse-'));
  try {
    const uit: Set<string>[] = pats.map(() => new Set<string>());
    for (const groep of new Set(pats.map((item) => item.groep))) {
      const patIdx = pats.flatMap((item, index) => (item.groep === groep ? [index] : []));
      const naamIdx = nms.flatMap((item, index) => (item.groep === groep ? [index] : []));
      const treffers = bashGroep(
        map,
        patIdx.map((index) => pats[index]?.patroon ?? ''),
        naamIdx.map((index) => nms[index]?.naam ?? ''),
      );
      treffers.forEach((set, lokaal) => {
        const doel = uit[patIdx[lokaal] ?? 0];
        for (const lokaleNaam of set) doel?.add(String(naamIdx[lokaleNaam]));
      });
    }
    return uit;
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * The whole glob word as a regex via `globTekstRegex`, with the same options as `stukRegex` (zelfladend.mjs: `teken` for `*`,
 * `?` and literal; `elk` `[^/]`; `alles` `[\s\S]*`; `ruim: false`), but without the `(?!\.)` prefix. So the test checks the
 * real path and not `globKlasseRegex` alone.
 */
function codeRegex(patroon: string): RegExp {
  const teken = (char: string): string => {
    if (char === '*') return '[^/]*';
    if (char === '?') return '[^/]';
    return char.replace(/[.+^${}()|\\[\]]/g, '\\$&');
  };
  const { regex } = globTekstRegex(patroon, { teken, elk: '[^/]', alles: '[\\s\\S]*', ruim: false });
  return new RegExp(`^${regex}$`, 'i');
}

describe.skipIf(!bashAanwezig)(
  'globTekstRegex (the real path) and globKlasseRegex against bash: the code is never narrower than bash',
  () => {
    beforeAll(() => {
      expect(bashVersieregel).toMatch(/^GNU bash, version \d+\.\d+\.\d+\b/);
      // The default Vitest reporter hides console output for passing tests.
      process.stdout.write(`${bashVersieregel}\n`);
    });

    const pats = patronen();
    const nms = namen();

    test('every bash match is also a match of the code', () => {
      const treffers = bashTreffers(pats, nms);
      const mis: string[] = [];
      let bashJa = 0;
      pats.forEach((item, index) => {
        const regex = codeRegex(item.patroon);
        for (const naamIndex of treffers[index] ?? []) {
          bashJa += 1;
          const naam = nms[Number(naamIndex)]?.naam ?? '';
          if (!regex.test(naam))
            mis.push(`pattern ${JSON.stringify(item.patroon)} name ${JSON.stringify(naam)}: bash yes, code no`);
        }
      });
      expect(bashJa).toBeGreaterThan(1000);
      const paren = pats.reduce((som, item) => som + nms.filter((naam) => naam.groep === item.groep).length, 0);
      expect(paren).toBeGreaterThan(300_000);
      const patronenMis = [...new Set(mis.map((regel) => regel.split(' name ')[0]))];
      expect(patronenMis).toEqual([]);
      expect(mis).toEqual([]);
    }, 120_000);

    test('the bash outcome for the bypass routes from the reviews is as expected (check on the corpus itself)', () => {
      const eigen = [
        { groep: 0, patroon: '.gi[a-[.z.]]' },
        { groep: 0, patroon: '.gi[[.a.]-z]' },
        { groep: 1, patroon: 'lefthook.ym[a-[:digit:]l]' },
        { groep: 0, patroon: '.g[[=i=][=z=][t]' },
        { groep: 1, patroon: 'lefthook.y[[=m=][=z=][l]' },
      ];
      const lijst = [
        { groep: 0, naam: '.git' },
        { groep: 1, naam: 'lefthook.yml' },
      ];
      const [een, twee, drie, vier, vijf] = bashTreffers(eigen, lijst);
      expect([...(een ?? [])]).toEqual(['0']);
      expect([...(twee ?? [])]).toEqual(['0']);
      expect([...(drie ?? [])]).toEqual([]);
      // Bash 5.2 (CI) matches this: after a matched `[=i=]` the `[` of `[=z=]` is skipped and the class closes at `=]`;
      // the rest `[t]` is a new class. Bash 5.3 (local) probably not. So bash yes or no; the code says yes in both cases.
      for (const bash of [vier, vijf]) expect(bash?.size ?? 0).toBeLessThanOrEqual(1);
      expect(codeRegex('.g[[=i=][=z=][t]').test('.git')).toBe(true);
      expect(codeRegex('lefthook.y[[=m=][=z=][l]').test('lefthook.yml')).toBe(true);
    });

    // Pairs from the CI failure list (bash 5.2 on 165c57b): bash yes, so the code must say yes, on every bash version
    // (owner decision 7 November 2026: a class with a named part fails closed).
    test.each([
      ['.gi[![=a=]]^]', '.git'],
      ['.gi[[=a=]]]', '.gi]'],
    ])('the code says yes for %s with %s (CI failure list)', (patroon, naam) => {
      expect(codeRegex(patroon).test(naam)).toBe(true);
    });

    // Malformed named part that swallows the last `]` (review #622): bash 5.2 matches `.gi[t[=][x=]` on `.git`; the code
    // must say yes on every bash version.
    test.each([
      ['.gi[t[=][x=]', '.git'],
      ['.gi[t[:][x:]', '.git'],
      ['.gi[t[.][x.]', '.git'],
    ])('the code says yes for %s with %s (malformed part swallows a ])', (patroon, naam) => {
      expect(codeRegex(patroon).test(naam)).toBe(true);
    });

    // `globKlasseRegex` itself: the class covers at least the bash 5.3 reading (`[[=a=]]` plus the rest as literal).
    test('globKlasseRegex gives for `.gi[[=a=]]]` and `.gi[![=a=]]x]` a class that covers at least the bash 5.3 reading', () => {
      const een = globKlasseRegex('.gi[[=a=]]]', 3);
      const twee = globKlasseRegex('.gi[![=a=]]x]', 3);
      // 5.3: class `[[=a=]]` (end 8) and negation `[![=a=]]` (end 9); a class that reaches further covers that too.
      expect(een?.eind).toBeGreaterThanOrEqual(8);
      expect(twee?.eind).toBeGreaterThanOrEqual(9);
      expect(new RegExp(`^${een?.regex ?? '(?!)'}$`, 'i').test('a')).toBe(true);
      expect(new RegExp(`^${twee?.regex ?? '(?!)'}$`, 'i').test('t')).toBe(true);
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

      test.each(RUWE_STAMMEN)(
        '$naam: every raw word that bash matches is deny for the developer',
        ({ stam, naam, commando }) => {
          const woorden = ruweKlassen().map((klasse) => stam + klasse);
          const treffers = bashRuwTreffers(naam, woorden);
          expect(treffers.size).toBeGreaterThan(100);
          const mis = [...treffers]
            .map((index) => woorden[index] ?? '')
            .filter((woord) => !deny(commando(woord)))
            .map((woord) => `${commando(woord)}: bash matches ${naam}, no deny`);
          expect(mis).toEqual([]);
        },
        60_000,
      );

      test('the bash outcome for the B3 routes is as expected (check on the corpus itself)', () => {
        const woorden = [".gi[a'\\'-u]", '.gi[a\\]t]', '.gi[\\!t]'];
        expect([...bashRuwTreffers('.git', woorden)]).toEqual([0, 1, 2]);
      });
    });
  },
);

// Raw words for the test above; the bash side is in `bashRuwTreffers`.
const RUWE_ATOMEN = [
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
const EXTRA_RUWE_KLASSEN = ['[a\\]t]', "[a'\\'-u]", '[\\!t]', '[!\\t]', '[\\^t]', '[a\\-u]'];
const RUWE_STAMMEN = [
  { stam: '.gi', naam: '.git', commando: (woord: string) => `echo x > ${woord}/config` },
  { stam: 'lefthook.ym', naam: 'lefthook.yml', commando: (woord: string) => `echo x > ${woord}` },
];

function ruweKlassen(): string[] {
  let laag = [''];
  const klassen = new Set<string>(EXTRA_RUWE_KLASSEN);
  for (let stap = 0; stap < 3; stap += 1) {
    laag = laag.flatMap((voor) => RUWE_ATOMEN.map((atoom) => voor + atoom));
    for (const body of laag) klassen.add(`[${body}]`);
  }
  return [...klassen];
}

/** Indexes of the words on which bash matches `naam` (the word stands raw in a `[[ ]]`, as in a command). */
function bashRuwTreffers(naam: string, woorden: string[]): Set<number> {
  const map = mkdtempSync(path.join(tmpdir(), 'glob-klasse-ruw-'));
  try {
    const script =
      woorden.map((woord, index) => `[[ $1 == ${woord} ]] && echo ${String(index)}`).join('\n') + '\nexit 0\n';
    writeFileSync(path.join(map, 'run.sh'), script);
    const uit = spawnSync('bash', [path.join(map, 'run.sh'), naam], {
      env: bashOmgeving,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (uit.status !== 0) throw new Error(`bash failed: ${uit.stderr}`);
    return new Set(
      uit.stdout
        .split('\n')
        .filter((regel) => regel !== '')
        .map(Number),
    );
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}
