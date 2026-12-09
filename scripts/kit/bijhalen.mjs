// Brings in `main` or moves the branch forward with a fast-forward without writing protected paths (spec bijhalen,
// lesson #789 part b). Three modes: `main` puts a merge with origin/main in the index and MERGE_HEAD, `volg <ref>` moves
// the branch to a successor, `terug` aborts a running merge of `main`. Protected is what falls under the fixed list or
// turns out not writable beforehand; its new content goes under os.tmpdir()/bijhalen/<sha>/ and the agent takes it over
// with Edit. Order: checks, writable files, index, refs; when a step fails, the script restores everything.
// The script fetches nothing (the agent runs `git fetch` first). Without dependencies, so it runs on a bare Node.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonical } from '../../rails/hooks/lib/bilingual.mjs';

/**
 * @typedef {{ stand: 'main' } | { stand: 'volg', ref: string } | { stand: 'terug' }} BijhalenStand
 * @typedef {{ pad: string, inhoud: Buffer | null, uitvoerbaar: boolean }} WerkmapStap
 * @typedef {{
 *   lees: (pad: string) => { inhoud: Buffer, uitvoerbaar: boolean } | null,
 *   schrijf: (pad: string, inhoud: Buffer, uitvoerbaar: boolean) => void,
 *   verwijder: (pad: string) => void,
 * }} WerkmapIo
 * @typedef {{ pad: string, oudModus: string, nieuwModus: string, nieuwSha: string }} Wijziging
 * @typedef {{ sha: string, boom: string, wijzigingen: Wijziging[], refs: () => void, herstelRefs: () => void }} Plan
 */

export const GEBRUIK = 'Gebruik: node scripts/kit/bijhalen.mjs main | volg <ref> | terug';

const BESCHERMDE_MAPPEN = ['.claude/skills/', '.claude/agents/', '.claude/hooks/'];
const BESCHERMDE_BESTANDEN = ['.claude/settings.json', '.claude/settings.local.json'];
const GEEN = '000000';
const BIJZONDER = ['120000', '160000'];

/** A refusal or error with the lines the script reports literally. */
class Melding extends Error {
  /** @param {string[]} regels */
  constructor(regels) {
    super(regels[0] ?? '');
    this.regels = regels;
  }
}

/** @param {string} reden @returns {Melding} */
const geweigerd = (reden) => new Melding([`✗ bijhalen geweigerd: ${reden}`]);

/** @param {unknown} fout @returns {string} */
const reden = (fout) => (fout instanceof Error ? fout.message : String(fout));

/** @param {unknown} fout @returns {string} */
const foutcode = (fout) =>
  fout instanceof Error && 'code' in fout && typeof fout.code === 'string' ? fout.code : reden(fout);

/**
 * Does the path fall under the fixed list that the sandbox cannot write?
 * @param {string} pad path relative to the worktree root, with `/`
 * @returns {boolean}
 */
export function isSandboxBeschermd(pad) {
  return BESCHERMDE_BESTANDEN.includes(pad) || BESCHERMDE_MAPPEN.some((map) => pad.startsWith(map));
}

/**
 * Splits paths into writable and protected, keeping the order of the input.
 * @param {readonly string[]} paden
 * @param {(pad: string) => boolean} schrijfbaar
 * @returns {{ schrijven: string[], beschermd: string[] }}
 */
export function verdeelPaden(paden, schrijfbaar) {
  /** @type {string[]} */
  const schrijven = [];
  /** @type {string[]} */
  const beschermd = [];
  for (const pad of paden) (isSandboxBeschermd(pad) || !schrijfbaar(pad) ? beschermd : schrijven).push(pad);
  return { schrijven, beschermd };
}

/**
 * Reads the mode from the arguments; invalid input throws an Error with the usage message.
 * @param {readonly string[]} args
 * @returns {BijhalenStand}
 */
export function bijhalenArgumenten(args) {
  const [woord, ref] = args;
  // `follow` and `back` read as `volg` and `terug` (spec english-conversion-expand, AC-19 and AC-35).
  const stand = woord === undefined ? undefined : (canonical('syncSubcommands', woord) ?? woord);
  if (args.length === 1 && stand === 'main') return { stand: 'main' };
  if (args.length === 1 && stand === 'terug') return { stand: 'terug' };
  if (args.length === 2 && stand === 'volg' && ref !== undefined && ref !== '' && !ref.startsWith('-'))
    return { stand: 'volg', ref };
  throw new Error(GEBRUIK);
}

/** @param {WerkmapStap} stap @param {WerkmapIo} io */
function zetStap(stap, io) {
  if (stap.inhoud === null) io.verwijder(stap.pad);
  else io.schrijf(stap.pad, stap.inhoud, stap.uitvoerbaar);
}

/** Restores recovery steps as well as possible; an error here does not displace the original error.
 * @param {readonly WerkmapStap[]} herstel @param {WerkmapIo} io */
function herstelStil(herstel, io) {
  for (const stap of herstel) {
    try {
      zetStap(stap, io);
    } catch {
      // Best effort: the original error takes precedence.
    }
  }
}

/**
 * Applies the steps to the worktree (`inhoud: null` is delete). When a step fails, the function restores the earlier
 * steps and rethrows the original error. Returns the recovery steps (newest first), with which the caller can restore
 * everything when a later step fails.
 * @param {readonly WerkmapStap[]} stappen
 * @param {WerkmapIo} io
 * @returns {WerkmapStap[]}
 */
export function pasWerkmapToe(stappen, io) {
  /** @type {WerkmapStap[]} */
  const herstel = [];
  for (const stap of stappen) {
    try {
      const oud = io.lees(stap.pad);
      herstel.unshift({ pad: stap.pad, inhoud: oud?.inhoud ?? null, uitvoerbaar: oud?.uitvoerbaar ?? false });
      zetStap(stap, io);
    } catch (fout) {
      herstelStil(herstel, io);
      throw fout;
    }
  }
  return herstel;
}

/** @returns {Record<string, string>} */
function omgevingZonderGit() {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [naam, waarde] of Object.entries(process.env))
    if (waarde !== undefined && !/^GIT_/i.test(naam)) env[naam] = waarde;
  return env;
}

const MAX_BUFFER = 512 * 1024 * 1024;

/** First non-empty line of an error output, without further explanation. @param {string} tekst @returns {string} */
const eersteRegel = (tekst) =>
  (
    tekst
      .split('\n')
      .map((regel) => regel.trim())
      .find((regel) => regel !== '') ?? ''
  ).replace(/\s+/g, ' ');

/**
 * Runs git without GIT_* variables of the caller (GIT_DIR, GIT_INDEX_FILE …). A non-zero status outside
 * `toegestaan` is an error with a short message, without a stack trace.
 * @param {string} root
 * @param {string[]} args
 * @param {number[]} [toegestaan]
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
function git(root, args, toegestaan = []) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: omgevingZonderGit(), maxBuffer: MAX_BUFFER });
  if (r.error !== undefined || r.status === null || (r.status !== 0 && !toegestaan.includes(r.status))) {
    throw new Error(`git ${args[0] ?? ''} faalt: ${eersteRegel(r.error?.message ?? r.stderr)}`);
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** @param {string} root @param {string} sha @returns {Buffer} */
function gitBlob(root, sha) {
  const r = spawnSync('git', ['cat-file', 'blob', sha], { cwd: root, env: omgevingZonderGit(), maxBuffer: MAX_BUFFER });
  if (r.error !== undefined || r.status !== 0)
    throw new Error(`git cat-file faalt: ${(r.error?.message ?? r.stderr.toString()).trim()}`);
  return r.stdout;
}

/** @param {string} root @param {string} naam @returns {string} */
const gitPad = (root, naam) => path.resolve(root, git(root, ['rev-parse', '--git-path', naam]).stdout.trim());

/** @param {string} root @param {string} ref @returns {string | null} */
function commitVan(root, ref) {
  const r = git(root, ['rev-parse', '--verify', '-q', `${ref}^{commit}`], [1, 128]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} root @param {string} a @param {string} b @returns {boolean} */
const isVoorouder = (root, a, b) => git(root, ['merge-base', '--is-ancestor', a, b], [1]).status === 0;

/**
 * Writable according to the file system: W_OK on the path itself, or else on the deepest existing ancestor.
 * @param {string} root @param {string} pad @returns {boolean}
 */
function schrijfbaar(root, pad) {
  let huidig = path.join(root, pad);
  for (;;) {
    try {
      accessSync(huidig, constants.W_OK);
      return true;
    } catch (fout) {
      const code = foutcode(fout);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return false;
    }
    const ouder = path.dirname(huidig);
    if (ouder === huidig) return false;
    huidig = ouder;
  }
}

/** @param {string} vol @returns {boolean} */
function bestaat(vol) {
  try {
    lstatSync(vol);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a worktree file through one fd: open without following a symlink, write and set the mode on the same fd, so
 * no path is looked up again between check and use.
 * @param {string} vol @param {{ inhoud: Buffer, uitvoerbaar: boolean }} staat
 */
function schrijfWerkmapBestand(vol, { inhoud, uitvoerbaar }) {
  mkdirSync(path.dirname(vol), { recursive: true });
  const fd = openSync(vol, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o666);
  try {
    writeFileSync(fd, inhoud);
    const modus = fstatSync(fd).mode & 0o777;
    fchmodSync(fd, uitvoerbaar ? modus | ((modus & 0o444) >> 2) : modus & ~0o111);
  } finally {
    closeSync(fd);
  }
}

/**
 * The base directory `<os.tmpdir()>/bijhalen`: a real directory (no symlink) of this user, for the owner only
 * (like veiligeBasismap() in pnpm-installeer.mjs). An own directory with too wide permissions is closed first.
 * @returns {string}
 */
function veiligeTmpBasis() {
  const basis = path.join(tmpdir(), 'bijhalen');
  mkdirSync(basis, { recursive: true, mode: 0o700 });
  const uid = process.getuid?.();
  const ruim = () => {
    const stat = lstatSync(basis);
    if (!stat.isDirectory()) throw new Error(`${basis} is geen gewone map`);
    if (uid !== undefined && stat.uid !== uid) throw new Error(`${basis} is van een andere gebruiker`);
    return (stat.mode & 0o077) !== 0;
  };
  if (ruim()) chmodSync(basis, 0o700);
  if (ruim()) throw new Error(`${basis} is toegankelijk voor anderen (verwacht mode 0700)`);
  return basis;
}

/**
 * Writes a new tmp file under the safe base directory: `wx` (never an existing file or symlink) and mode 0600,
 * or 0700 when the content is executable.
 * @param {string} vol @param {{ inhoud: Buffer, uitvoerbaar: boolean }} staat
 */
function schrijfTmpBestand(vol, { inhoud, uitvoerbaar }) {
  mkdirSync(path.dirname(vol), { recursive: true, mode: 0o700 });
  writeFileSync(vol, inhoud, { flag: 'wx', mode: uitvoerbaar ? 0o700 : 0o600 });
}

/** Deletes a file and then the empty directories above it, up to the root (like git). @param {string} root @param {string} pad */
function verwijderBestand(root, pad) {
  const vol = path.join(root, pad);
  rmSync(vol, { force: true });
  let map = path.dirname(vol);
  while (map !== root && map.startsWith(`${root}${path.sep}`)) {
    try {
      rmdirSync(map);
    } catch {
      return;
    }
    map = path.dirname(map);
  }
}

/**
 * Reads a file through one fd without following a symlink (ELOOP is an error). Absent (ENOENT, ENOTDIR) returns null.
 * @param {string} vol @returns {{ inhoud: Buffer, modus: number, gewoon: boolean } | null}
 */
function leesZonderSymlink(vol) {
  let fd;
  try {
    fd = openSync(vol, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (fout) {
    const code = foutcode(fout);
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw fout;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { inhoud: Buffer.alloc(0), modus: stat.mode, gewoon: false };
    return { inhoud: readFileSync(fd), modus: stat.mode, gewoon: true };
  } finally {
    closeSync(fd);
  }
}

/** @param {string} vol @returns {{ inhoud: Buffer, uitvoerbaar: boolean } | null} */
function leesBestand(vol) {
  const staat = leesZonderSymlink(vol);
  if (staat === null) return null;
  if (!staat.gewoon) throw new Error('geen gewoon bestand');
  return { inhoud: staat.inhoud, uitvoerbaar: (staat.modus & 0o100) !== 0 };
}

/** Content of a regular file, or null when it is missing. @param {string} vol @returns {Buffer | null} */
const inhoudOfNull = (vol) => leesBestand(vol)?.inhoud ?? null;

/**
 * @template T
 * @param {string} pad @param {() => T} actie @returns {T}
 */
function metPad(pad, actie) {
  try {
    return actie();
  } catch (fout) {
    throw new Error(`${pad}: ${foutcode(fout)}`, { cause: fout });
  }
}

/**
 * Is an existing directory between the root and the path a symlink? Then writing or deleting could end up outside the
 * worktree (R-TOOL-03).
 * @param {string} root @param {string} pad @returns {boolean}
 */
function heeftSymlinkVoorouder(root, pad) {
  let map = root;
  for (const deel of pad.split('/').slice(0, -1)) {
    map = path.join(map, deel);
    try {
      if (lstatSync(map).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** @param {string} root @param {string} pad */
function eisGeenSymlinkVoorouder(root, pad) {
  if (heeftSymlinkVoorouder(root, pad)) throw new Error('een map op het pad is een symlink');
}

/** The real worktree; writing and deleting never follow a symlink in an ancestor. @param {string} root @returns {WerkmapIo} */
function werkmapIo(root) {
  return {
    lees: (pad) => metPad(pad, () => leesBestand(path.join(root, pad))),
    schrijf: (pad, inhoud, uitvoerbaar) =>
      metPad(pad, () => {
        eisGeenSymlinkVoorouder(root, pad);
        schrijfWerkmapBestand(path.join(root, pad), { inhoud, uitvoerbaar });
      }),
    verwijder: (pad) =>
      metPad(pad, () => {
        eisGeenSymlinkVoorouder(root, pad);
        verwijderBestand(root, pad);
      }),
  };
}

/** Reads raw diff output with `-z`: `:<oud> <nieuw> <oudsha> <nieuwsha> <status>\0<pad>\0`. @param {string} uit @returns {Wijziging[]} */
function leesRaw(uit) {
  const delen = uit.split('\0');
  /** @type {Wijziging[]} */
  const lijst = [];
  for (let i = 0; i + 1 < delen.length; i += 2) {
    const [oudModus = '', nieuwModus = '', , nieuwSha = ''] = (delen[i] ?? '').slice(1).split(' ');
    lijst.push({ pad: delen[i + 1] ?? '', oudModus, nieuwModus, nieuwSha });
  }
  return lijst;
}

/** @param {string} root @param {string[]} args @returns {Wijziging[]} */
const wijzigingen = (root, args) =>
  leesRaw(git(root, [...args.slice(0, 1), '-r', '-z', '--no-renames', '--no-abbrev', ...args.slice(1)]).stdout);

/** @param {string} kop @param {string[]} paden @returns {Melding} */
const lijstMelding = (kop, paden) => new Melding([kop, ...paden]);

/**
 * Is the untracked file on the path of the change a regular file with exactly the content of the target? Anything else
 * (other bytes, a symlink, a directory, unreadable) counts as different. Writing the target over it loses nothing.
 * @param {string} root @param {Wijziging} w @returns {boolean}
 */
function isGelijkAanDoel(root, w) {
  try {
    const vol = path.join(root, w.pad);
    // lstat first: opening a FIFO would block until a writer appears.
    if (!lstatSync(vol).isFile()) return false;
    const staat = leesBestand(vol);
    return staat !== null && staat.inhoud.equals(gitBlob(root, w.nieuwSha));
  } catch {
    return false;
  }
}

/**
 * Checks on the writable paths of the plan: symlinks or submodules, and untracked files that the target adds. An
 * untracked file that is byte for byte equal to its target is not an obstacle (a failed `git merge` in a sandbox leaves
 * those behind); the function returns those paths so the caller can report them.
 * @param {string} root @param {readonly Wijziging[]} gewoon @returns {string[]}
 */
function controleerGewoon(root, gewoon) {
  const bijzonder = gewoon.filter((w) => BIJZONDER.includes(w.oudModus) || BIJZONDER.includes(w.nieuwModus));
  if (bijzonder.length > 0)
    throw lijstMelding(
      '✗ bijhalen geweigerd: symlink of submodule op een gewijzigd pad:',
      bijzonder.map((w) => w.pad),
    );
  const viaSymlink = gewoon.filter((w) => heeftSymlinkVoorouder(root, w.pad));
  if (viaSymlink.length > 0)
    throw lijstMelding(
      '✗ bijhalen geweigerd: een map op het pad is een symlink:',
      viaSymlink.map((w) => w.pad),
    );
  const ongetrackt = gewoon.filter((w) => w.oudModus === GEEN && bestaat(path.join(root, w.pad)));
  const afwijkend = ongetrackt.filter((w) => !isGelijkAanDoel(root, w));
  if (afwijkend.length > 0)
    throw lijstMelding(
      '✗ bijhalen geweigerd: ongetrackte bestanden zouden overschreven worden:',
      afwijkend.map((w) => w.pad),
    );
  return ongetrackt.map((w) => w.pad);
}

/** @param {readonly string[]} paden @returns {string[]} */
const overgenomenBlok = (paden) =>
  paden.length === 0 ? [] : ['Overgenomen (ongetrackt, byte voor byte gelijk aan het doel):', ...paden];

/** @param {string} pad @returns {string} */
const shellPad = (pad) => (/^[\w./@+-]+$/.test(pad) ? pad : `'${pad.replaceAll("'", "'\\''")}'`);

/**
 * Writes the new content of the protected paths to `<os.tmpdir()>/bijhalen/<sha>/` (emptied first) and returns the
 * block for the agent.
 * @param {string} root @param {string} sha @param {readonly Wijziging[]} beschermd @returns {string[]}
 */
function bewaarBeschermd(root, sha, beschermd) {
  const basis = path.join(veiligeTmpBasis(), sha);
  rmSync(basis, { recursive: true, force: true });
  if (beschermd.length === 0) return [];
  const regels = beschermd.map((w) => {
    if (w.nieuwModus === GEEN) return `${w.pad} verwijderen (eigenaar)`;
    const doel = path.join(basis, w.pad);
    schrijfTmpBestand(doel, { inhoud: gitBlob(root, w.nieuwSha), uitvoerbaar: w.nieuwModus === '100755' });
    return `${w.pad} ← ${doel}`;
  });
  const paden = beschermd.map((w) => shellPad(w.pad)).join(' ');
  const kop = `Beschermd, bijwerken met Edit (eigenaarakkoord); daarna moet git diff --quiet -- ${paden} slagen en mag geen verwijderd pad nog bestaan:`;
  return [kop, ...regels];
}

/** @param {string} root @param {Wijziging} w @returns {WerkmapStap} */
const stapVoor = (root, w) => ({
  pad: w.pad,
  inhoud: w.nieuwModus === GEEN ? null : gitBlob(root, w.nieuwSha),
  uitvoerbaar: w.nieuwModus === '100755',
});

/**
 * Runs a plan in the fixed order: checks, writable files, index, refs. When the index or a ref fails, worktree and index
 * go back to the state from before the files. Returns the block with protected paths.
 * @param {string} root @param {Plan} plan @returns {string[]}
 */
function voerUit(root, plan) {
  const { beschermd } = verdeelPaden(
    plan.wijzigingen.map((w) => w.pad),
    (pad) => schrijfbaar(root, pad),
  );
  const isBeschermd = new Set(beschermd);
  const gewoon = plan.wijzigingen.filter((w) => !isBeschermd.has(w.pad));
  const overgenomen = controleerGewoon(root, gewoon);
  const stappen = gewoon.map((w) => stapVoor(root, w));
  const blok = bewaarBeschermd(
    root,
    plan.sha,
    plan.wijzigingen.filter((w) => isBeschermd.has(w.pad)),
  );
  const io = werkmapIo(root);
  const voor = { bestanden: stappen.map((stap) => huidigeStap(io, stap.pad)), index: leesIndex(root) };
  try {
    pasWerkmapToe(stappen, io);
  } catch (fout) {
    throw herstelMelding(`schrijven faalt (${reden(fout)})`, nietHersteld(voor.bestanden, io));
  }
  try {
    git(root, ['read-tree', plan.boom]);
    plan.refs();
  } catch (fout) {
    throw herstelMelding(reden(fout), herstelAlles(plan, voor, io));
  }
  try {
    git(root, ['update-index', '-q', '--refresh'], [1]);
  } catch {
    // Only stat information; the steps succeeded (K1).
  }
  return [...blok, ...overgenomenBlok(overgenomen)];
}

/** @param {WerkmapIo} io @param {string} pad @returns {WerkmapStap} */
function huidigeStap(io, pad) {
  const staat = io.lees(pad);
  return { pad, inhoud: staat?.inhoud ?? null, uitvoerbaar: staat?.uitvoerbaar ?? false };
}

/** Paths that are not (or no longer) in their old state. @param {readonly WerkmapStap[]} voor @param {WerkmapIo} io @returns {string[]} */
function nietHersteld(voor, io) {
  return voor
    .filter((oud) => {
      try {
        const nu = huidigeStap(io, oud.pad);
        if (oud.inhoud === null || nu.inhoud === null) return oud.inhoud !== nu.inhoud;
        return !oud.inhoud.equals(nu.inhoud) || oud.uitvoerbaar !== nu.uitvoerbaar;
      } catch {
        return true;
      }
    })
    .map((oud) => oud.pad);
}

/** @param {string} root @returns {{ vol: string, inhoud: Buffer | null }} */
function leesIndex(root) {
  const vol = gitPad(root, 'index');
  return { vol, inhoud: inhoudOfNull(vol) };
}

/** Restores the index file byte for byte when it changed. @param {{ vol: string, inhoud: Buffer | null }} index */
function herstelIndex({ vol, inhoud }) {
  const nu = inhoudOfNull(vol);
  if (inhoud === null || nu === null ? inhoud === nu : inhoud.equals(nu)) return;
  if (inhoud === null) {
    rmSync(vol, { force: true });
    return;
  }
  const tijdelijk = `${vol}.bijhalen-herstel`;
  rmSync(tijdelijk, { force: true });
  writeFileSync(tijdelijk, inhoud, { flag: 'wx' });
  renameSync(tijdelijk, vol);
}

/**
 * Restores refs, worktree and index after an error in step 3 or 4; returns what could not be restored.
 * @param {Plan} plan
 * @param {{ bestanden: WerkmapStap[], index: { vol: string, inhoud: Buffer | null } }} voor
 * @param {WerkmapIo} io
 * @returns {string[]}
 */
function herstelAlles(plan, voor, io) {
  /** @type {string[]} */
  const mislukt = [];
  try {
    plan.herstelRefs();
  } catch (fout) {
    mislukt.push(`refs (${reden(fout)})`);
  }
  herstelStil(voor.bestanden, io);
  mislukt.push(...nietHersteld(voor.bestanden, io));
  try {
    herstelIndex(voor.index);
  } catch (fout) {
    mislukt.push(`index (${reden(fout)})`);
  }
  return mislukt;
}

/** @param {string} tekst @param {string[]} mislukt @returns {Melding} */
function herstelMelding(tekst, mislukt) {
  if (mislukt.length === 0) return new Melding([`✗ bijhalen: ${tekst}; alles is teruggezet`]);
  return lijstMelding(`✗ bijhalen: ${tekst}; niet teruggezet:`, mislukt);
}

/**
 * Checks beforehand for `main` and `volg`: no running merge, HEAD on a branch, clean worktree and index.
 * @param {string} root @returns {{ branchRef: string, branch: string, head: string }}
 */
function controleerSchoon(root) {
  if (existsSync(gitPad(root, 'MERGE_HEAD')))
    throw geweigerd(
      'er loopt al een merge (MERGE_HEAD); rond die af met git commit -F <bestand> of breek af met bijhalen.mjs terug',
    );
  const ref = git(root, ['symbolic-ref', '-q', 'HEAD'], [1]);
  if (ref.status !== 0) throw geweigerd('HEAD staat niet op een branch');
  const vuil =
    git(root, ['diff', '--quiet'], [1]).status !== 0 ||
    git(root, ['diff', '--cached', '--quiet', 'HEAD'], [1]).status !== 0;
  if (vuil) throw geweigerd('werkmap of index heeft wijzigingen; commit of herstel die eerst');
  const branchRef = ref.stdout.trim();
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  return { branchRef, branch: branchRef.replace(/^refs\/heads\//, ''), head };
}

/**
 * The combined tree of HEAD and the target via `git merge-tree --write-tree -z --name-only`.
 * @param {string} root @param {string} head @param {string} doel @returns {string}
 */
function mergeBoom(root, head, doel) {
  const args = ['merge-tree', '--write-tree', '-z', '--name-only', head, doel];
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: omgevingZonderGit(), maxBuffer: MAX_BUFFER });
  const delen = (r.stdout ?? '').split('\0');
  if (r.status === 0) return delen[0] ?? '';
  if (r.status === 1) {
    const eind = delen.indexOf('', 1);
    const paden = [...new Set(delen.slice(1, eind < 0 ? undefined : eind))];
    throw lijstMelding(`✗ bijhalen: conflict in ${String(paden.length)} bestand(en); er is niets veranderd:`, paden);
  }
  const tekst = (r.error?.message ?? r.stderr ?? '').trim().replace(/\s+/g, ' ');
  throw new Melding([`✗ bijhalen: git merge-tree faalt: ${tekst}; er is niets veranderd`]);
}

/** @param {string} root @param {string} doel @param {string} branch @returns {Pick<Plan, 'refs' | 'herstelRefs'>} */
function mergeRefs(root, doel, branch) {
  const mergeHead = gitPad(root, 'MERGE_HEAD');
  const mergeMsg = gitPad(root, 'MERGE_MSG');
  const geraakt = { head: false, msg: false };
  /** @type {Buffer | null} */
  let oudMsg = null;
  return {
    refs: () => {
      // One fd without following a symlink; a symlink or anything other than a regular file is an error.
      oudMsg = metPad('MERGE_MSG', () => inhoudOfNull(mergeMsg));
      // `wx`: a MERGE_HEAD that was already there (also a symlink) is never overwritten.
      metPad('MERGE_HEAD', () => writeFileSync(mergeHead, `${doel}\n`, { flag: 'wx' }));
      geraakt.head = true;
      geraakt.msg = true;
      const bericht = Buffer.from(`Merge remote-tracking branch 'origin/main' into ${branch}\n`);
      metPad('MERGE_MSG', () => schrijfWerkmapBestand(mergeMsg, { inhoud: bericht, uitvoerbaar: false }));
    },
    herstelRefs: () => {
      if (geraakt.head) rmSync(mergeHead, { force: true });
      if (!geraakt.msg) return;
      if (oudMsg === null) rmSync(mergeMsg, { force: true });
      else schrijfWerkmapBestand(mergeMsg, { inhoud: oudMsg, uitvoerbaar: false });
    },
  };
}

/** @param {string} root @returns {string[]} */
function standMain(root) {
  const { branch, head } = controleerSchoon(root);
  const doel = commitVan(root, 'refs/remotes/origin/main');
  if (doel === null) throw geweigerd('origin/main is geen commit');
  if (doel === head || isVoorouder(root, doel, head)) return ['✓ niets bij te halen'];
  if (isVoorouder(root, head, doel))
    throw geweigerd('HEAD loopt alleen achter op origin/main; gebruik bijhalen.mjs volg origin/main');
  const boom = mergeBoom(root, head, doel);
  const plan = {
    sha: doel,
    boom,
    wijzigingen: wijzigingen(root, ['diff-tree', head, boom]),
    ...mergeRefs(root, doel, branch),
  };
  const blok = voerUit(root, plan);
  return [
    `✓ merge staat in de index (MERGE_HEAD ${doel}); werk de beschermde bestanden bij en rond af met git commit -F <bestand>`,
    ...blok,
  ];
}

/** @param {string} root @param {string} ref @returns {string[]} */
function standVolg(root, ref) {
  const { branchRef, branch, head } = controleerSchoon(root);
  const doel = commitVan(root, ref);
  if (doel === null) throw geweigerd(`${ref} is geen commit`);
  if (doel === head) return ['✓ niets bij te halen'];
  if (!isVoorouder(root, head, doel)) throw geweigerd(`${ref} is geen opvolger van HEAD; gebruik bijhalen.mjs main`);
  const plan = {
    sha: doel,
    boom: doel,
    wijzigingen: wijzigingen(root, ['diff-tree', head, doel]),
    refs: () => void git(root, ['update-ref', '-m', `bijhalen: volg ${ref}`, branchRef, doel, head]),
    herstelRefs: () => undefined,
  };
  const blok = voerUit(root, plan);
  return [`✓ ${branch} staat op ${doel}`, ...blok];
}

/** @param {string} root @returns {Pick<Plan, 'refs' | 'herstelRefs'>} */
function terugRefs(root) {
  const bewaard = ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE'].map((naam) => {
    const vol = gitPad(root, naam);
    return { vol, inhoud: metPad(naam, () => inhoudOfNull(vol)) };
  });
  return {
    refs: () => {
      for (const { vol } of bewaard) rmSync(vol, { force: true });
    },
    herstelRefs: () => {
      // The files were just deleted; `wx` never follows a symlink that was placed there meanwhile.
      for (const { vol, inhoud } of bewaard) if (inhoud !== null) writeFileSync(vol, inhoud, { flag: 'wx' });
    },
  };
}

/** @param {string} uit @returns {string[]} */
const nulPaden = (uit) => uit.split('\0').filter((pad) => pad !== '');

/** @param {string} root @returns {string[]} */
function standTerug(root) {
  if (!existsSync(gitPad(root, 'MERGE_HEAD'))) throw geweigerd('er loopt geen merge; niets terug te zetten');
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  // Own work after `main`: the worktree differs from the index, or the index from the tree that `main` put in it.
  const boom = mergeBoom(root, head, git(root, ['rev-parse', 'MERGE_HEAD']).stdout.trim());
  const afwijkend = new Set([
    ...nulPaden(git(root, ['diff', '--name-only', '-z']).stdout),
    ...nulPaden(git(root, ['diff-index', '--cached', '--name-only', '-z', boom]).stdout),
  ]);
  const { schrijven } = verdeelPaden([...afwijkend], (pad) => schrijfbaar(root, pad));
  if (schrijven.length > 0)
    throw lijstMelding(
      '✗ bijhalen geweigerd: deze bestanden zijn na bijhalen gewijzigd; commit, herstel of bewaar ze eerst:',
      schrijven,
    );
  // -R: from the index to HEAD, so the new side is HEAD.
  const plan = {
    sha: head,
    boom: head,
    wijzigingen: wijzigingen(root, ['diff-index', '--cached', '-R', head]),
    ...terugRefs(root),
  };
  const blok = voerUit(root, plan);
  return ['✓ merge afgebroken; index en schrijfbare bestanden staan weer op HEAD', ...blok];
}

/** @param {string} root @param {BijhalenStand} stand @returns {string[]} */
function voerStandUit(root, stand) {
  switch (stand.stand) {
    case 'main':
      return standMain(root);
    case 'volg':
      return standVolg(root, stand.ref);
    case 'terug':
      return standTerug(root);
  }
}

/** @returns {number} */
function uitvoeren() {
  /** @type {BijhalenStand} */
  let stand;
  try {
    stand = bijhalenArgumenten(process.argv.slice(2));
  } catch {
    console.error(GEBRUIK);
    return 1;
  }
  try {
    const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).stdout.trim();
    console.log(voerStandUit(root, stand).join('\n'));
    return 0;
  } catch (fout) {
    console.error(fout instanceof Melding ? fout.regels.join('\n') : `✗ bijhalen: ${reden(fout)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = uitvoeren();
