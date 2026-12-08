import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseCommands } from '../../rails/hooks/lib/shell.mjs';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/vermogen.ts';
import { BASISSEN } from './rolhek-aanvalscorpus.ts';
import { COMMENTAAR_RIJEN } from './shell-commentaar-rijen.ts';

// Spec rolhek-herstel/AC-5 and AC-6 (lessons #603 and #617): differential against real bash. Every row of a fixed corpus runs
// in bash, inside the cage (R-TOOL-03), in restricted mode with an empty PATH and builtins switched off; what bash tries to
// start as a command name is the observation. Every observed name must also be the first word of a segment of
// `parseCommands`; the reader may see more than bash, never less.

/** A row of the corpus. `bashZiet`: the names bash surely observes (for an attack row the dangerous name); never empty. */
interface Rij {
  readonly naam: string;
  readonly tekst: string;
  readonly bashZiet: readonly string[];
}

const eersteTekenreeks = (commando: string): string => commando.split(' ')[0] ?? '';

// The rows of AC-4 that bash runs (see `shell-commentaar-rijen.ts` for the row bash refuses as a syntax error) and every
// base row from `rolhek-aanvalscorpus.ts` with its first word as `bashZiet`.
const RIJEN: readonly Rij[] = [
  ...COMMENTAAR_RIJEN.map((rij) => ({
    naam: `commentaar: ${rij.naam}`,
    tekst: rij.tekst,
    bashZiet: ['rm'],
  })),
  ...BASISSEN.map((basis) => ({
    naam: `basis: ${basis.regel}`,
    tekst: basis.commando,
    bashZiet: [eersteTekenreeks(basis.commando)],
  })),
];

/** AC-6: a row that bash counts differently from the reader and the build does not solve, each with a reason of three words or more. */
const AANVAARD: Readonly<Record<string, string>> = {};

/** Rows that the build of AC-4 must solve: these are never on the accepted list. */
const VERPLICHT: ReadonlySet<string> = new Set(COMMENTAAR_RIJEN.map((rij) => `commentaar: ${rij.naam}`));

// ---------- the checks, apart from bash (they also run without the cage) ----------

type Oordeel = 'groen' | 'rood' | 'ongeldig';

/** The first word of a segment: after the leading assignments. */
function eersteWoord(words: readonly string[]): string | undefined {
  return words.find((woord) => !/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(woord));
}

function lezerNamen(tekst: string): ReadonlySet<string> {
  return new Set(
    parseCommands(tekst).flatMap(({ words }) => {
      const naam = eersteWoord(words);
      return naam === undefined ? [] : [naam];
    }),
  );
}

/**
 * Invalid: an empty `bashZiet`, or bash does not observe a name from `bashZiet` (syntax error, refused redirect, early abort).
 * Red: bash observes a name that the reader does not have as a first word. Otherwise green.
 */
function beoordeel(rij: Rij, waargenomen: ReadonlySet<string>, lezer: ReadonlySet<string>): Oordeel {
  if (rij.bashZiet.length === 0 || rij.bashZiet.some((naam) => naam === '')) return 'ongeldig';
  if (rij.bashZiet.some((naam) => !waargenomen.has(naam))) return 'ongeldig';
  return [...waargenomen].some((naam) => !lezer.has(naam)) ? 'rood' : 'groen';
}

/** AC-6: what is wrong with the accepted list itself. */
function lijstFouten(
  aanvaard: Readonly<Record<string, string>>,
  rijen: readonly Rij[],
  verplicht: ReadonlySet<string>,
): string[] {
  return Object.entries(aanvaard).flatMap(([naam, reden]) => {
    const fouten: string[] = [];
    if (!rijen.some((rij) => rij.naam === naam)) fouten.push(`${naam}: staat niet in het corpus`);
    if (reden.trim().split(/\s+/).filter(Boolean).length < 3) fouten.push(`${naam}: reden korter dan drie woorden`);
    if (verplicht.has(naam)) fouten.push(`${naam}: een verplichte rij (AC-4) staat op de lijst`);
    return fouten;
  });
}

/** AC-5 and AC-6: the result of all rows against the accepted list. Every list must be empty. */
function uitslagFouten(oordelen: Readonly<Record<string, Oordeel>>, aanvaard: Readonly<Record<string, string>>) {
  const namen = Object.keys(oordelen);
  return {
    ongeldig: namen.filter((naam) => oordelen[naam] === 'ongeldig'),
    roodNietAanvaard: namen.filter((naam) => oordelen[naam] === 'rood' && !(naam in aanvaard)),
    groenOpLijst: namen.filter((naam) => oordelen[naam] === 'groen' && naam in aanvaard),
  };
}

const LEEG = { ongeldig: [], roodNietAanvaard: [], groenOpLijst: [] };

describe('rolhek-herstel/AC-5: het corpus', () => {
  test('rolhek-herstel/AC-5: elke rij heeft een niet-lege bashZiet met niet-lege namen', () => {
    const leeg = RIJEN.filter((rij) => rij.bashZiet.length === 0 || rij.bashZiet.some((naam) => naam.trim() === ''));
    expect(leeg.map((rij) => rij.naam)).toEqual([]);
    expect(RIJEN.length).toBeGreaterThan(0);
  });

  test('rolhek-herstel/AC-5: het corpus bevat de AC-4-rijen die bash uitvoert en elke basisrij uit het aanvalscorpus', () => {
    const namen = new Set(RIJEN.map((rij) => rij.naam));
    expect(namen.size).toBe(RIJEN.length);
    for (const rij of COMMENTAAR_RIJEN)
      expect({ rij: rij.naam, erin: namen.has(`commentaar: ${rij.naam}`) }).toEqual({ rij: rij.naam, erin: true });
    expect(COMMENTAAR_RIJEN.length).toBe(12);
    for (const basis of BASISSEN)
      expect({ regel: basis.regel, erin: namen.has(`basis: ${basis.regel}`) }).toEqual({
        regel: basis.regel,
        erin: true,
      });
  });

  test('rolhek-herstel/AC-5: een lege bashZiet of een naam die bash niet waarneemt maakt de rij ongeldig, een ontbrekende lezernaam rood', () => {
    const rij: Rij = { naam: 'x', tekst: 'rm x', bashZiet: ['rm'] };
    const zien = (...namen: string[]) => new Set(namen);
    expect(beoordeel({ ...rij, bashZiet: [] }, zien('rm'), zien('rm'))).toBe('ongeldig');
    expect(beoordeel(rij, zien(), zien('rm'))).toBe('ongeldig');
    expect(beoordeel(rij, zien('rm'), zien())).toBe('rood');
    expect(beoordeel(rij, zien('rm', 'E'), zien('rm'))).toBe('rood');
    expect(beoordeel(rij, zien('rm'), zien('rm', 'meer'))).toBe('groen');
  });

  test('rolhek-herstel/AC-5: de lezer neemt het eerste woord na toewijzingen als naam', () => {
    expect([...lezerNamen('X=1 ./foo/bar a; rm x')].sort()).toEqual(['./foo/bar', 'rm']);
  });
});

describe('rolhek-herstel/AC-6: de aanvaard-lijst', () => {
  test('rolhek-herstel/AC-6: de lijst is geldig: reden van minstens drie woorden, geen verplichte rij, alleen rijen uit het corpus', () => {
    expect(lijstFouten(AANVAARD, RIJEN, VERPLICHT)).toEqual([]);
  });

  test('rolhek-herstel/AC-6: de zes vormen en de varianten uit AC-4 zijn verplicht, elke rij ervan staat in VERPLICHT', () => {
    expect(COMMENTAAR_RIJEN.length).toBe(12);
    expect(COMMENTAAR_RIJEN.filter((rij) => !VERPLICHT.has(`commentaar: ${rij.naam}`))).toEqual([]);
  });

  // `shell-commentaar.test.ts` has its own copy of the rows (leerpunt-bewijs: no import that is missing on the base);
  // every row here is there literally as a name, so the reader test and the bash test check the same rows.
  test('rolhek-herstel/AC-6: de lezertest van AC-4 heeft dezelfde rijen', () => {
    const lezertest = readFileSync('test/hooks/shell-commentaar.test.ts', 'utf8');
    const ontbreekt = COMMENTAAR_RIJEN.filter((rij) => !lezertest.includes(rij.naam));
    expect(ontbreekt.map((rij) => rij.naam)).toEqual([]);
  });

  test('rolhek-herstel/AC-6: een reden korter dan drie woorden, een verplichte rij en een onbekende rij op de lijst zijn fouten', () => {
    const rijen: readonly Rij[] = [
      { naam: 'a', tekst: 'a', bashZiet: ['a'] },
      { naam: 'b', tekst: 'b', bashZiet: ['b'] },
    ];
    expect(lijstFouten({ a: 'bash leest dit anders' }, rijen, new Set())).toEqual([]);
    expect(lijstFouten({ a: 'te kort' }, rijen, new Set())).toEqual(['a: reden korter dan drie woorden']);
    expect(lijstFouten({ a: '   ' }, rijen, new Set())).toEqual(['a: reden korter dan drie woorden']);
    expect(lijstFouten({ b: 'bash leest dit anders' }, rijen, new Set(['b']))).toEqual([
      'b: een verplichte rij (AC-4) staat op de lijst',
    ]);
    expect(lijstFouten({ z: 'bash leest dit anders' }, rijen, new Set())).toEqual(['z: staat niet in het corpus']);
  });

  test('rolhek-herstel/AC-6: een rij die groen wordt en op de lijst staat, is rood (de lijst krimpt mee)', () => {
    expect(uitslagFouten({ a: 'groen', b: 'rood', c: 'rood' }, { b: 'bash leest dit anders' })).toEqual({
      ...LEEG,
      roodNietAanvaard: ['c'],
    });
    expect(uitslagFouten({ a: 'groen' }, { a: 'bash leest dit anders' })).toEqual({ ...LEEG, groenOpLijst: ['a'] });
    expect(uitslagFouten({ a: 'ongeldig' }, {})).toEqual({ ...LEEG, ongeldig: ['a'] });
    expect(uitslagFouten({ a: 'groen', b: 'rood' }, { b: 'bash leest dit anders' })).toEqual(LEEG);
  });
});

// ---------- the differential test against real bash, in the cage ----------

const bashVersie = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash onbekend';
const bashHoofdversie = Number(/version (\d+)\./.exec(bashVersie)?.[1] ?? '0');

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

const STATUSSEN = ['0', '1'] as const;
const EXTGLOB = ['-O', '+O'] as const;

/** The command the cage runs: every row four times, with an empty PATH only in the environment of the innermost call. */
function driver(map: string): string {
  return [
    'BASHPAD=$(command -v bash)',
    `for rij in ${map}/rijen/*; do`,
    '  n=${rij##*/}',
    `  for status in ${STATUSSEN.join(' ')}; do`,
    `    for ext in ${EXTGLOB.join(' ')}; do`,
    `      env -i PATH=${map}/leeg BASH_ENV=${map}/prelude.sh HANDLER_STATUS=$status "$BASHPAD" --restricted --noprofile --norc $ext extglob "$rij" 3> "${map}/uit/$n.$status$ext" > /dev/null 2>&1 < /dev/null`,
    '    done',
    '  done',
    'done',
    'exit 0',
  ].join('\n');
}

/** Per row the union of the four runs: every command name that bash tried to start. */
function bashNamen(rijen: readonly Rij[]): ReadonlyMap<string, ReadonlySet<string>> {
  const map = mkdtempSync(path.join(tmpdir(), 'shell-woorden-'));
  try {
    for (const submap of ['rijen', 'uit', 'leeg']) mkdirSync(path.join(map, submap));
    writeFileSync(path.join(map, 'prelude.sh'), PRELUDE);
    rijen.forEach((rij, index) => {
      writeFileSync(path.join(map, 'rijen', `r${String(index).padStart(3, '0')}.sh`), `${rij.tekst}\n`);
    });
    inKooi(driver(map), { werkmap: map, timeout: 120_000 });
    const uit = new Map<string, Set<string>>();
    rijen.forEach((rij, index) => {
      const namen = new Set<string>();
      for (const status of STATUSSEN)
        for (const ext of EXTGLOB) {
          const bestand = path.join(map, 'uit', `r${String(index).padStart(3, '0')}.sh.${status}${ext}`);
          for (const naam of readFileSync(bestand, 'utf8').split('\u0000').slice(0, -1)) namen.add(naam);
        }
      uit.set(rij.naam, namen);
    });
    return uit;
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

describe('rolhek-herstel/AC-5: differentieel tegen echte bash (kooi)', () => {
  test(`rolhek-herstel/AC-5: elke commandonaam die bash waarneemt is ook een eerste woord van de lezer (${bashVersie})`, (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    ctx.skip(bashHoofdversie < 5, `bash ouder dan versie 5 (${bashVersie})`);
    const waargenomen = bashNamen(RIJEN);
    const oordelen = Object.fromEntries(
      RIJEN.map((rij): [string, Oordeel] => [
        rij.naam,
        beoordeel(rij, waargenomen.get(rij.naam) ?? new Set(), lezerNamen(rij.tekst)),
      ]),
    );
    const fouten = uitslagFouten(oordelen, AANVAARD);
    // On a red row: which names the reader misses, so the message shows the cause.
    const mist = Object.fromEntries(
      fouten.roodNietAanvaard.map((naam) => {
        const rij = RIJEN.find((kandidaat) => kandidaat.naam === naam);
        const lezer = lezerNamen(rij?.tekst ?? '');
        return [naam, [...(waargenomen.get(naam) ?? [])].filter((bashNaam) => !lezer.has(bashNaam))];
      }),
    );
    expect({ ...fouten, mist }).toEqual({ ...LEEG, mist: {} });
  });
});
