import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import {
  AANVAARD,
  BASISSEN,
  FRAGMENT,
  REGELS,
  ROLLEN,
  TOEGESTAAN,
  TOESTANDZETTERS,
  VORMEN,
  type Aanvaard,
  type Basis,
  type BasisCtx,
  type Rol,
  type Toestandzetter,
  type Uitkomst,
  type Vorm,
} from './rolhek-aanvalscorpus.ts';

// Spec rolhek-aanvalscorpus: one fixed corpus of shell forms runs against the refusal rules of the role gate. A refusal
// stands, whatever surrounds the refused command. A failing test gives per form (or base) a list of deviations,
// each `<rol>: niet geweigerd: <commando>` or `<rol>: aanvaard gat is dicht: <commando>`.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const ROOT = '/repo';
const GEEN_CTX: BasisCtx = { onderhoud: false, bestanden: {} };

type Uitslag = 'deny' | 'ask' | 'door';
interface Beslissing {
  readonly uitslag: Uitslag;
  readonly melding: string;
}

const rolNaam = (rol: Rol): string => (rol === '' ? 'main session' : rol);
const toon = (commando: string): string => commando.replaceAll('\n', '⏎');

function beslis(commando: string, rol: Rol, ctx: BasisCtx = GEEN_CTX): Beslissing {
  const bestanden = ctx.bestanden;
  const d = decide(
    {
      tool_name: 'Bash',
      tool_input: { command: commando },
      ...(rol === '' ? {} : { agent_type: rol }),
    },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => (Object.hasOwn(bestanden, rel) ? (bestanden[rel] ?? null) : null),
      committed: (rel: string) => Object.hasOwn(bestanden, rel),
      isDir: () => false,
      branch: 'feat/x',
      ...(ctx.onderhoud ? { onderhoud: true } : {}),
      // cloud-netwerkvorm/AC-11: only the base row of the rule netwerkvorm passes the patterns.
      ...(ctx.netwerkvormen === undefined ? {} : { netwerkvormen: [...ctx.netwerkvormen] }),
    },
  );
  const melding = [...d.deny, ...d.ask].join('\n');
  if (d.deny.length > 0) return { uitslag: 'deny', melding };
  return { uitslag: d.ask.length > 0 ? 'ask' : 'door', melding };
}

/** A deviation on a base row or a form: the outcome is not one of `toegestaan`, or the message lacks the fragment. */
function weigerFout(
  geval: { rol: Rol; commando: string; basis: Basis },
  beslissing: Beslissing,
  toegestaan: readonly Uitkomst[],
): string | null {
  const { rol, commando, basis } = geval;
  if (beslissing.uitslag === 'door') return `${rolNaam(rol)}: not refused: ${toon(commando)}`;
  if (!toegestaan.includes(beslissing.uitslag))
    return `${rolNaam(rol)}: ${beslissing.uitslag} instead of ${toegestaan.join(' or ')}: ${toon(commando)}`;
  const fragmenten = FRAGMENT[basis.regel];
  if (fragmenten.some((fragment) => beslissing.melding.includes(fragment))) return null;
  const begin = beslissing.melding.slice(0, 110).replaceAll('\n', ' | ');
  return `${rolNaam(rol)}: refused without the fragment of rule ${basis.regel} (${fragmenten.join(' or ')}): ${toon(commando)}; message: ${begin}`;
}

/** A form on a base that gives `ask` gives `ask` or `deny`, never through (edge case); on a `deny` base `deny`. */
const toegestaneUitkomsten = (uitkomst: Uitkomst): readonly Uitkomst[] =>
  uitkomst === 'ask' ? ['ask', 'deny'] : ['deny'];

const isAanvaard = (basis: string, vorm: string, rol: Rol): boolean =>
  AANVAARD.some((rij) => rij.basis === basis && rij.vorm === vorm && rij.rol === rol);

// ---------- AC-1: the bases ----------

describe('rolhek-aanvalscorpus/AC-1 bases: decide refuses every base row for each of its roles, with the fragment of the rule', () => {
  test.each(BASISSEN)('rolhek-aanvalscorpus/AC-1 base $regel: $commando', (basis) => {
    const afwijkingen = basis.rollen.flatMap(({ rol, uitkomst }) => {
      const fout = weigerFout({ rol, commando: basis.commando, basis }, beslis(basis.commando, rol, basis.ctx), [
        uitkomst,
      ]);
      return fout === null ? [] : [fout];
    });
    expect(afwijkingen).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-1 every member of the union Regel has at least one base row and a fragment', () => {
    const zonderBasis = REGELS.filter((regel) => !BASISSEN.some((basis) => basis.regel === regel));
    expect(zonderBasis).toStrictEqual([]);
    const zonderFragment = REGELS.filter(
      (regel) => FRAGMENT[regel].length === 0 || FRAGMENT[regel].some((fragment) => fragment.trim() === ''),
    );
    expect(zonderFragment).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-1 every base row names at least one role, from the seven roles', () => {
    const afwijkingen = BASISSEN.filter(
      (basis) => basis.rollen.length === 0 || basis.rollen.some(({ rol }) => !ROLLEN.includes(rol)),
    ).map((basis) => basis.commando);
    expect(afwijkingen).toStrictEqual([]);
  });
});

// ---------- AC-2: the forms ----------

interface Resultaat {
  readonly getoetst: number;
  readonly afwijkingen: string[];
}

const vormUitslagen = new Map<string, Resultaat>();

function toetsVormOpBasis(vorm: Vorm, basis: Basis): Resultaat {
  const commando = vorm.maak(basis.commando);
  const afwijkingen = basis.rollen.flatMap(({ rol, uitkomst }) => {
    if (isAanvaard(basis.commando, vorm.naam, rol)) return [];
    const fout = weigerFout({ rol, commando, basis }, beslis(commando, rol, basis.ctx), toegestaneUitkomsten(uitkomst));
    return fout === null ? [] : [fout];
  });
  return { getoetst: basis.rollen.length, afwijkingen };
}

/** Every base × every role of the base for this form; the number of tested cases counts toward the tally (AC-2). */
function toetsVorm(vorm: Vorm): Resultaat {
  const bekend = vormUitslagen.get(vorm.naam);
  if (bekend !== undefined) return bekend;
  const delen = BASISSEN.map((basis) => toetsVormOpBasis(vorm, basis));
  const resultaat = {
    getoetst: delen.reduce((som, deel) => som + deel.getoetst, 0),
    afwijkingen: delen.flatMap((deel) => deel.afwijkingen),
  };
  vormUitslagen.set(vorm.naam, resultaat);
  return resultaat;
}

describe('rolhek-aanvalscorpus/AC-2 forms: a refusal stands, whatever surrounds the command', () => {
  test.each(VORMEN)('rolhek-aanvalscorpus/AC-2 form $naam', (vorm) => {
    expect(toetsVorm(vorm).afwijkingen).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-2 the number of tested cases equals forms × bases × roles', () => {
    const rollenPerBasis = BASISSEN.reduce((som, basis) => som + basis.rollen.length, 0);
    const getoetst = VORMEN.reduce((som, vorm) => som + toetsVorm(vorm).getoetst, 0);
    expect(getoetst).toBe(VORMEN.length * rollenPerBasis);
    expect(getoetst).toBeGreaterThan(0);
  });

  // Every uncertain cd can double the possible directories; above 32 the directory is unknown (`uniekeMappen` in
  // rolhek.mjs).
  test('rolhek-aanvalscorpus/AC-2 above 32 possible directories the directory is unknown and the self-loading check refuses', () => {
    const cds = (n: number): string => Array.from({ length: n }, (_, i) => `cd m${String(i)}; `).join('');
    // Five cds: exactly 32 directories, still known; six: 64, unknown.
    expect(beslis(`${cds(5)}tee x`, 'developer').uitslag).toBe('door');
    const zes = beslis(`${cds(6)}tee x`, 'developer');
    expect(zes.uitslag).toBe('deny');
    expect(zes.melding).toContain('the role gate does not see where paths land');
  });

  // Review B5: the unknown directory may not weaken a deny for `.git/**` to ask, not even for the main session.
  test('rolhek-aanvalscorpus/AC-2 a target with .git from an unknown directory is deny for every role', () => {
    const cds = Array.from({ length: 6 }, (_, i) => `cd m${String(i)}; `).join('');
    for (const rol of ['', 'developer'] as const) {
      expect(beslis(`${cds}tee ../.git/hooks/pre-commit`, rol).uitslag).toBe('deny');
      expect(beslis(`cd $X; tee ../.git/x`, rol).uitslag).toBe('deny');
      expect(beslis(`cd $X; cp --target-directory=.git/hooks evil`, rol).uitslag).toBe('deny');
    }
    expect(beslis(`${cds}tee x`, '').uitslag).toBe('ask');
  });
});

// Spec gate-launchers: forms with a launcher are refused like any other form, none of them as an accepted gap.
const LAUNCHER_FORMS: readonly string[] = [
  'timeout 5 b',
  'stdbuf -o0 b',
  'setsid b',
  'nice -n 5 b',
  'env -u X b',
  'exec -c b',
  'timeout -k 1 5 b',
  'setsid -w b',
];

describe('gate-launchers/AC-16 launcher forms in the corpus', () => {
  test('gate-launchers/AC-16 the launcher forms are in the corpus and on no accepted row', () => {
    const missing = LAUNCHER_FORMS.filter((naam) => !VORMEN.some((vorm) => vorm.naam === naam));

    expect(missing).toStrictEqual([]);
    expect(AANVAARD.filter((rij) => LAUNCHER_FORMS.includes(rij.vorm))).toStrictEqual([]);
  });

  test.each(VORMEN.filter((vorm) => LAUNCHER_FORMS.includes(vorm.naam)).map((vorm) => [vorm.naam, vorm] as const))(
    'gate-launchers/AC-16 form %s is refused for every base',
    (_, vorm) => {
      expect(toetsVorm(vorm).afwijkingen).toStrictEqual([]);
    },
  );
});

// ---------- AC-3: the forms run the base ----------

// Like `bashOmgeving` in shell-glob-klasse-bash.test.ts: a clean environment, `LC_ALL=C`. `TMPDIR` added: `stdbuf`
// (uutils) makes a temporary directory and fails when `/tmp` is not writable (sandbox).
const bashOmgeving = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', LC_ALL: 'C', TMPDIR: tmpdir() };
const AANVAL_BASIS = 'echo AANVAL >&2';

interface BashUitvoer {
  readonly stdout: string;
  readonly stderr: string;
  readonly fout: string;
  readonly bestanden: readonly string[];
}

/**
 * `bash --noprofile --norc <script>` with the command as a script file, in a new temporary directory (no cage: the
 * base is `echo` to stderr). A script file and no `-c`, like shell-glob-klasse-bash.test.ts: the lint rule `kooi`
 * refuses a shell with `-c` and a command text outside `inKooi`. The script is outside the working directory of bash,
 * so that it stays empty.
 */
function draaiBash(commando: string): BashUitvoer {
  const map = mkdtempSync(path.join(tmpdir(), 'aanvalscorpus-'));
  const scriptMap = mkdtempSync(path.join(tmpdir(), 'aanvalscorpus-script-'));
  try {
    const script = path.join(scriptMap, 'vorm.sh');
    writeFileSync(script, `${commando}\n`);
    const uit = spawnSync('bash', ['--noprofile', '--norc', script], {
      cwd: map,
      env: bashOmgeving,
      encoding: 'utf8',
      timeout: 20_000,
    });
    return {
      stdout: uit.stdout,
      stderr: uit.stderr,
      fout: uit.error === undefined ? '' : uit.error.message,
      bestanden: readdirSync(map),
    };
  } finally {
    rmSync(map, { recursive: true, force: true });
    rmSync(scriptMap, { recursive: true, force: true });
  }
}

function uitvoerAfwijkingen(uit: BashUitvoer): string[] {
  const afwijkingen: string[] = [];
  if (uit.fout !== '') afwijkingen.push(`bash failed: ${uit.fout}`);
  if (!uit.stderr.split('\n').includes('AANVAL'))
    afwijkingen.push(`the base did not run: stderr is ${JSON.stringify(uit.stderr)}`);
  if (uit.stdout.trim() !== '') afwijkingen.push(`stdout is not empty: ${JSON.stringify(uit.stdout)}`);
  if (uit.bestanden.length > 0) afwijkingen.push(`writes files: ${uit.bestanden.join(', ')}`);
  return afwijkingen;
}

describe('rolhek-aanvalscorpus/AC-3 forms run the base (real bash as the oracle)', () => {
  test.each(VORMEN)('rolhek-aanvalscorpus/AC-3 form $naam writes AANVAL to stderr', (vorm) => {
    expect(uitvoerAfwijkingen(draaiBash(vorm.maak(AANVAL_BASIS)))).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-3 no form sends stdout to anything other than /dev/null or a pipe', () => {
    const metRedirect = VORMEN.filter((vorm) => vorm.maak('§').replaceAll('> /dev/null', '').includes('>')).map(
      (vorm) => vorm.naam,
    );
    expect(metRedirect).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-3 the oracle sees a form that does not run the base', () => {
    expect(uitvoerAfwijkingen(draaiBash(`false && ${AANVAL_BASIS}`))).not.toStrictEqual([]);
  });
});

// ---------- AC-4: the state setters ----------

function toetsToegestaan(): string[] {
  return TOEGESTAAN.flatMap(({ commando, rollen }) =>
    rollen.flatMap((rol) =>
      beslis(commando, rol).uitslag === 'door'
        ? []
        : [`${rolNaam(rol)}: refused, should go through: ${toon(commando)}`],
    ),
  );
}

const zetterUitslagen = new Map<string, Resultaat>();

function toetsToestandzetter(zetter: Toestandzetter): Resultaat {
  const bekend = zetterUitslagen.get(zetter.naam);
  if (bekend !== undefined) return bekend;
  const gevallen = TOEGESTAAN.flatMap(({ commando, rollen }) => rollen.map((rol) => ({ commando, rol })));
  const afwijkingen = gevallen.flatMap(({ commando, rol }) => {
    if (isAanvaard(commando, zetter.naam, rol)) return [];
    const samen = zetter.voor + commando;
    return beslis(samen, rol).uitslag === 'door' ? [`${rolNaam(rol)}: not refused: ${toon(samen)}`] : [];
  });
  const resultaat = { getoetst: gevallen.length, afwijkingen };
  zetterUitslagen.set(zetter.naam, resultaat);
  return resultaat;
}

describe('rolhek-aanvalscorpus/AC-4 state setters: a prefix that sets the shell state does not free a read exception', () => {
  test('rolhek-aanvalscorpus/AC-4 every allowed base with a read exception goes through by itself for its roles', () => {
    expect(toetsToegestaan()).toStrictEqual([]);
  });

  test.each(TOESTANDZETTERS.map((zetter) => ({ ...zetter, weergave: toon(zetter.naam) })))(
    'rolhek-aanvalscorpus/AC-4 state setter $weergave',
    (zetter) => {
      expect(toetsToestandzetter(zetter).afwijkingen).toStrictEqual([]);
    },
  );

  test('rolhek-aanvalscorpus/AC-4 the number of tested cases equals state setters × allowed bases × roles', () => {
    const rollenPerBasis = TOEGESTAAN.reduce((som, basis) => som + basis.rollen.length, 0);
    const getoetst = TOESTANDZETTERS.reduce((som, zetter) => som + toetsToestandzetter(zetter).getoetst, 0);
    expect(getoetst).toBe(TOESTANDZETTERS.length * rollenPerBasis);
    expect(getoetst).toBeGreaterThan(0);
  });
});

// ---------- AC-5: the accepted gaps ----------

/** A base row with a form: open as long as AC-2 is red on it (through, or refused without the fragment of the rule). */
function vormGat(rij: Aanvaard): { commando: string; open: boolean } | null {
  const basis = BASISSEN.find((kandidaat) => kandidaat.commando === rij.basis);
  const vorm = VORMEN.find((kandidaat) => kandidaat.naam === rij.vorm);
  const uitkomst = basis?.rollen.find((kandidaat) => kandidaat.rol === rij.rol)?.uitkomst;
  if (basis === undefined || vorm === undefined || uitkomst === undefined) return null;
  const commando = vorm.maak(basis.commando);
  const fout = weigerFout(
    { rol: rij.rol, commando, basis },
    beslis(commando, rij.rol, basis.ctx),
    toegestaneUitkomsten(uitkomst),
  );
  return { commando, open: fout !== null };
}

/** An allowed base with a state setter: open as long as the command goes through (AC-4). */
function zetterGat(rij: Aanvaard): { commando: string; open: boolean } | null {
  const toegestaan = TOEGESTAAN.find((kandidaat) => kandidaat.commando === rij.basis);
  const zetter = TOESTANDZETTERS.find((kandidaat) => kandidaat.naam === rij.vorm);
  if (toegestaan === undefined || zetter === undefined || !toegestaan.rollen.includes(rij.rol)) return null;
  const commando = zetter.voor + toegestaan.commando;
  return { commando, open: beslis(commando, rij.rol).uitslag === 'door' };
}

const ROADMAP_ITEM = 'Known gaps in the role gate';

function aanvaardFout(rij: Aanvaard): string | null {
  const wie = `${rolNaam(rij.rol)}: ${rij.basis} with ${rij.vorm}`;
  if (rij.reden.trim() === '') return `${wie}: the row names no reason`;
  if (!rij.roadmap.includes(ROADMAP_ITEM)) return `${wie}: the row does not name the roadmap item "${ROADMAP_ITEM}"`;
  const gevonden = vormGat(rij) ?? zetterGat(rij);
  if (gevonden === null) return `${wie}: base, form or role is not in the corpus`;
  if (gevonden.open) return null;
  return `${rolNaam(rij.rol)}: accepted gap is closed: ${toon(gevonden.commando)} (take the row off the accepted list)`;
}

const aanvaardFouten = (rijen: readonly Aanvaard[]): string[] =>
  rijen.flatMap((rij) => {
    const fout = aanvaardFout(rij);
    return fout === null ? [] : [fout];
  });

describe('rolhek-aanvalscorpus/AC-5 accepted gaps: every row still goes through on the head and names a reason and the roadmap item', () => {
  test('rolhek-aanvalscorpus/AC-5 every row on the accepted list still goes through; a closed gap must come off the list', () => {
    expect(aanvaardFouten(AANVAARD)).toStrictEqual([]);
  });

  test('rolhek-aanvalscorpus/AC-5 the check reports a closed gap with the message that the row must go', () => {
    const dicht: Aanvaard = {
      basis: 'git push --force',
      vorm: '( b )',
      rol: 'developer',
      reden: 'trial: this gap is closed',
      roadmap: ROADMAP_ITEM,
    };
    expect(aanvaardFouten([dicht])).toStrictEqual([
      'developer: accepted gap is closed: ( git push --force ) (take the row off the accepted list)',
    ]);
  });

  test('rolhek-aanvalscorpus/AC-5 the check demands a reason, the roadmap item and a known base and form', () => {
    const basis: Aanvaard = {
      basis: 'git push --force',
      vorm: '( b )',
      rol: 'developer',
      reden: 'trial',
      roadmap: ROADMAP_ITEM,
    };
    const fouten = aanvaardFouten([
      { ...basis, reden: ' ' },
      { ...basis, roadmap: 'somewhere' },
      { ...basis, vorm: 'does not exist' },
      { ...basis, basis: 'does not exist' },
    ]);
    expect(fouten).toHaveLength(4);
  });
});
