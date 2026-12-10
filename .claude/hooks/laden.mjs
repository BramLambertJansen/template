// Shared loader for the hook stubs (ADR 0045 point 3): runs `rails/hooks/<naam>.mjs` as it is on main of the remote, never
// the version from the worktree, the branch or a bent local `origin/main`. Anchor and cache are in `.claude/hooks/.cache/`,
// a directory the Claude Code sandbox cannot write: `main` (the commit SHA of the remote, refreshed at the start of a
// session) and per tree oid the unpacked version, checked against the blob hashes before every run. The role gate and the
// workflow fail closed, also when the script crashes (except workflow session-start, which lets it through on purpose).
// `werkstraat toolchain-herstel` (ADR 0112) refreshes the anchor like session-start and reports a loader error on stdout
// with exit 0.
// Before the first git call the loader moves a planted `.git/commondir` in a main checkout aside (ADR 0083 point 1): git
// would otherwise follow config and hooks from elsewhere. That rename is the only, deliberate exception to "the hook puts
// nothing back".
// After `werkstraat session-start` the loader cleans up old unpacked versions in its own cache (`ruimOp`), never before
// or during this hook.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const GIT_DIR = path.resolve(HIER, '..', '..', '.git');
const CACHE = path.join(HIER, '.cache');
const ANKER = path.join(CACHE, 'main');
const COMPLEET = '.compleet';
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
// No replace objects (otherwise `git replace` forges the unpacked content) and never ask for credentials.
const GIT_ENV = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };

/** @param {string[]} args @param {number} [timeout] */
function git(args, timeout) {
  return execFileSync('git', args, { cwd: HIER, encoding: 'utf8', env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'], timeout });
}

/** @param {string} oid */
function blob(oid) {
  return execFileSync('git', ['cat-file', 'blob', oid], { cwd: HIER, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** @param {string} sha */
function heeftCommit(sha) {
  try {
    git(['cat-file', '-e', `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function leesAnker() {
  try {
    const sha = readFileSync(ANKER, 'utf8').trim();
    return OID.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Asks the remote for the SHA of main, fetches the object if needed and records it as the anchor; null on an error. */
function ververs() {
  try {
    const sha = git(['ls-remote', 'origin', 'refs/heads/main'], 4000).split('\t')[0]?.trim() ?? '';
    if (!OID.test(sha)) return null;
    if (!heeftCommit(sha)) git(['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 4000);
    if (!heeftCommit(sha)) return null;
    mkdirSync(CACHE, { recursive: true });
    const tijdelijk = `${ANKER}.tmp-${String(process.pid)}`;
    writeFileSync(tijdelijk, sha);
    renameSync(tijdelijk, ANKER);
    return sha;
  } catch {
    return null;
  }
}

/** Git oid of an object (sha1 or sha256, by the length of the expected oid). @param {string} soort @param {Uint8Array} data @param {number} lengte */
function objectOid(soort, data, lengte) {
  return createHash(lengte === 64 ? 'sha256' : 'sha1')
    .update(`${soort} ${String(data.length)}\0`)
    .update(data)
    .digest('hex');
}

/**
 * The raw content of an object, only if it matches its oid. Git does not check that on a plain read, and `.git/objects` is
 * writable for the sandbox: a loose, forged object under the anchor would otherwise unpack a tree of its own.
 * @param {string} soort @param {string} oid
 */
function gecontroleerd(soort, oid) {
  const data = execFileSync('git', ['cat-file', soort, oid], { cwd: HIER, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
  if (objectOid(soort, data, oid.length) !== oid) throw new Error(`object ${oid} does not match its hash`);
  return data;
}

/** Entries of a checked tree. @param {string} oid @returns {{ modus: string, naam: string, oid: string }[]} */
function entries(oid) {
  const data = gecontroleerd('tree', oid);
  const breedte = oid.length / 2;
  const lijst = [];
  for (let i = 0; i < data.length; ) {
    const spatie = data.indexOf(0x20, i);
    const nul = data.indexOf(0, spatie);
    if (spatie < 0 || nul < 0) throw new Error(`tree ${oid} is unreadable`);
    const id = data.subarray(nul + 1, nul + 1 + breedte).toString('hex');
    lijst.push({ modus: data.subarray(i, spatie).toString(), naam: data.subarray(spatie + 1, nul).toString(), oid: id });
    i = nul + 1 + breedte;
  }
  return lijst;
}

/** Tree oid of `rails/hooks` in the commit if `<naam>.mjs` is in it, otherwise null; every object on the path checked. @param {string | null} sha @param {string} naam */
function boomVan(sha, naam) {
  if (sha === null) return null;
  try {
    let oid = /^tree ([0-9a-f]+)\n/.exec(gecontroleerd('commit', sha).toString())?.[1];
    for (const deel of ['rails', 'hooks'])
      oid = oid === undefined ? undefined : entries(oid).find((entry) => entry.naam === deel && entry.modus === '40000')?.oid;
    return oid !== undefined && entries(oid).some((entry) => entry.naam === `${naam}.mjs`) ? oid : null;
  } catch {
    return null;
  }
}

/**
 * The anchor; refreshed without an anchor, when the hook is not in it, or at the start of a session. The role gate never
 * uses the network: when its timeout of 10 s expires, `onFailure: "block"` stops the call (ADR 0045 point 3).
 * Its anchor is recorded by `werkstraat session-start`.
 * @param {string} naam @param {boolean} sessieStart
 */
function bron(naam, sessieStart) {
  const anker = leesAnker();
  const huidig = sessieStart ? null : paar(anker, naam);
  // The role gate and the status line (which runs often) never via the network; a new status line comes with session-start.
  if (huidig !== null || naam === 'rolhek' || naam === 'statusregel') return huidig;
  return paar(ververs(), naam) ?? paar(anker, naam);
}

/** @param {string | null} sha @param {string} naam @returns {{ sha: string, boom: string } | null} */
function paar(sha, naam) {
  const boom = boomVan(sha, naam);
  return sha === null || boom === null ? null : { sha, boom };
}

/** All files under a checked tree. @param {string} boom @param {string} [voor] @returns {{ pad: string, oid: string }[]} */
function inhoud(boom, voor = '') {
  return entries(boom).flatMap(({ modus, naam, oid }) => {
    if (modus === '40000') return inhoud(oid, `${voor}${naam}/`);
    if (modus !== '100644' && modus !== '100755') throw new Error(`rails/hooks/${voor}${naam} is not a regular file on main`);
    return [{ pad: `${voor}${naam}`, oid }];
  });
}

/** Exactly the files of the tree (plus the marker), with the right content, without symlinks or extras. @param {string} map @param {{ pad: string, oid: string }[]} lijst */
function intact(map, lijst) {
  try {
    const items = readdirSync(map, { recursive: true, withFileTypes: true });
    if (items.some((item) => !item.isFile() && !item.isDirectory())) return false;
    const op = items
      .filter((item) => item.isFile())
      .map((item) => path.relative(map, path.join(item.parentPath, item.name)).split(path.sep).join('/'));
    const verwacht = new Set([...lijst.map(({ pad }) => pad), COMPLEET]);
    if (op.length !== verwacht.size || op.some((pad) => !verwacht.has(pad))) return false;
    return lijst.every(({ pad, oid }) => objectOid('blob', readFileSync(path.join(map, pad)), oid.length) === oid);
  } catch {
    return false;
  }
}

/** @param {{ pad: string, oid: string }[]} lijst @param {string} doel @param {string} boom */
function schrijf(lijst, doel, boom) {
  for (const { pad, oid } of lijst) {
    const bestand = path.join(doel, pad);
    mkdirSync(path.dirname(bestand), { recursive: true });
    writeFileSync(bestand, blob(oid));
  }
  writeFileSync(path.join(doel, COMPLEET), boom);
}

/**
 * Sets the mtime of a reused version to now, so that `ruimOp` measures "not used for more than a day" and not "unpacked
 * long ago". It swallows an error: then only the moment of unpacking counts.
 * @param {string} map
 */
function markeerGebruik(map) {
  try {
    const nu = new Date();
    utimesSync(map, nu, nu);
  } catch {
    // Cannot be marked: the version runs as usual.
  }
}

/**
 * Moves a target directory that is not intact aside under a name that matches `OPRUIMBAAR`, so that `ruimOp` cleans it up
 * later. A directory that is not there (any more), or that a parallel run meanwhile put down intact, is left alone: an
 * intact directory is never deleted while another hook loads it (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {string} doel @param {{ pad: string, oid: string }[]} lijst @param {string} opzij
 */
function zetOpzij(doel, lijst, opzij) {
  try {
    lstatSync(doel);
  } catch {
    return;
  }
  if (intact(doel, lijst)) return;
  try {
    renameSync(doel, opzij);
  } catch {
    // Gone or replaced by a parallel run: the check after unpacking decides.
  }
}

/** Reuses an intact cache; otherwise unpacks again, atomically via a temporary directory. @param {string} boom */
function uitpakken(boom) {
  const lijst = inhoud(boom);
  const doel = path.join(CACHE, boom);
  if (intact(doel, lijst)) {
    markeerGebruik(doel);
    return doel;
  }
  const tijd = Date.now();
  zetOpzij(doel, lijst, `${doel}.tmp-${String(process.pid)}-${String(tijd)}`);
  // A different time than the directory moved aside, so the two names never coincide.
  const tijdelijk = `${doel}.tmp-${String(process.pid)}-${String(tijd + 1)}`;
  try {
    schrijf(lijst, tijdelijk, boom);
    renameSync(tijdelijk, doel);
  } catch (error) {
    rmSync(tijdelijk, { recursive: true, force: true });
    if (!intact(doel, lijst)) throw error;
  }
  if (!intact(doel, lijst)) throw new Error('the unpacked version does not match main');
  return doel;
}

const DAG_MS = 24 * 60 * 60 * 1000;
// A tree oid, or a temporary directory that `uitpakken` left behind (`<tree-oid>.tmp-<pid>-<tijd>`).
const OPRUIMBAAR = /^[0-9a-f]{40}(?:[0-9a-f]{24})?(?:\.tmp-\d+-\d+)?$/;

/**
 * Cleans up old unpacked versions: every real directory directly under the cache with a name fit for cleanup, except the
 * current one, if it has not been used for more than a day (`markeerGebruik`). That margin spares a version that another
 * session still uses. The anchor, symlinks and other names stay; every error is swallowed and the cleanup only comes after
 * the hook, so output and exit code do not change. If a version is still deleted while a hook loads it, the role gate
 * fails closed and the next call unpacks again.
 * @param {string} huidig tree oid of the version that just ran @param {number} nu
 */
function ruimOp(huidig, nu) {
  let namen;
  try {
    namen = readdirSync(CACHE);
  } catch {
    return;
  }
  for (const naam of namen) {
    if (naam === huidig || !OPRUIMBAAR.test(naam)) continue;
    const pad = path.join(CACHE, naam);
    try {
      const info = lstatSync(pad);
      if (info.isDirectory() && nu - info.mtimeMs > DAG_MS) rmSync(pad, { recursive: true, force: true });
    } catch {
      // Cannot be deleted (permissions, just gone): leave it, the next session start tries again.
    }
  }
}

function leesStdin() {
  try {
    return readFileSync(0);
  } catch {
    return new Uint8Array();
  }
}

/**
 * The path `.git/commondir` if something is on it in a main checkout (file, symlink, directory) or `lstat` gives an error
 * other than ENOENT; null in a worktree (`.git` is a file there) and if the path does not exist.
 */
function geplantPad() {
  try {
    if (!lstatSync(GIT_DIR).isDirectory()) return null;
  } catch {
    return null;
  }
  const pad = path.join(GIT_DIR, 'commondir');
  try {
    lstatSync(pad);
    return pad;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT' ? null : pad;
  }
}

/** Block where the event knows it, report where it only gives context, stay silent for metrics and status line. @param {string} naam @param {string | undefined} event */
function uitkomstBijGeplant(naam, event) {
  if (naam === 'meting' || naam === 'statusregel') return 'zwijgt';
  if (naam === 'melding' || (naam === 'werkstraat' && (event === 'session-start' || event === 'toolchain-herstel')))
    return 'meldt';
  if (naam === 'effect' && (event === 'subagent-start' || event === 'post-failure')) return 'meldt';
  return 'blokkeert';
}

/**
 * The message when the rename fails. Hooks of one event run in parallel: ENOENT means another hook moved the file aside
 * just before; every other error asks the owner to remove it outside Claude Code.
 * @param {string} pad @param {unknown} error
 */
function meldingBijRename(pad, error) {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
    return `a planted ${pad} was already moved aside by another hook of this event as ${pad}.geplant-*`;
  const reden = error instanceof Error ? error.message : String(error);
  return (
    `a planted ${pad} could not be moved aside (${reden}); remove it yourself outside Claude Code, for example with ` +
    '`mv .git/commondir .git/commondir.geplant` in a terminal of your own'
  );
}

/**
 * ADR 0083 point 1 (lesson #553): a main checkout never has `.git/commondir`; if it is there, it redirects git to config
 * and hooks from elsewhere. Without a git call the loader moves it aside as `commondir.geplant-<tijd>` and stops. If the
 * rename fails, the owner removes it outside Claude Code and the outcome per event stays the same. Returns true if the
 * loader must stop.
 * @param {string} naam
 */
function geplantCommondir(naam) {
  const pad = geplantPad();
  if (pad === null) return false;
  const nieuw = `${pad}.geplant-${String(Date.now())}`;
  let melding;
  try {
    renameSync(pad, nieuw);
    melding = `a planted ${pad} was moved aside as ${nieuw}`;
  } catch (error) {
    melding = meldingBijRename(pad, error);
  }
  const soort = uitkomstBijGeplant(naam, process.argv[2]);
  const tekst = `hook ${naam} (ADR 0083 point 1): ${melding}; the hook made no git call`;
  if (soort === 'blokkeert') process.stderr.write(`${tekst}; the hook fails closed\n`);
  else if (soort === 'meldt') process.stdout.write(`${tekst}\n`);
  process.exitCode = soort === 'blokkeert' ? 2 : 0;
  return true;
}

// Events in which the workflow is a gate: there a crash (exit 1) would otherwise pass in Claude Code (lesson #995).
const POORTEN = new Set(['post-edit', 'stop', 'subagent-stop']);

/** `werkstraat toolchain-herstel` (ADR 0112): refreshes the anchor and reports a loader error on stdout with exit 0. @param {string} naam */
const isHerstel = (naam) => naam === 'werkstraat' && process.argv[2] === 'toolchain-herstel';

/**
 * An error of the loader. For `werkstraat toolchain-herstel` one line on stdout and exit 0: SessionStart stops nothing, and
 * that way the line lands in the context of the start (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {string} naam @param {boolean} dicht @param {string} reden
 */
function weiger(naam, dicht, reden) {
  if (isHerstel(naam)) {
    process.stdout.write(`! toolchain-herstel not started (ADR 0045): ${reden}\n`);
    process.exitCode = 0;
    return;
  }
  process.stderr.write(`hook ${naam} (ADR 0045): ${reden}${dicht ? '; the hook fails closed' : ''}\n`);
  process.exitCode = dicht ? 2 : 0;
}

/**
 * Outcome of `werkstraat toolchain-herstel`: the script always ends with exit 0 and at most one line. If it stopped without
 * an exit code, or with another code without anything on stdout (a crash before its own try), then the `!` line of `weiger`
 * with exit 0; otherwise output and exit code pass through (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {import('node:child_process').SpawnSyncReturns<Buffer>} result @param {string} naam
 */
function naHerstel(result, naam) {
  const uitvoer = result.stdout.toString();
  if (result.status === null || (result.status !== 0 && uitvoer === '')) {
    const hoe = result.status === null ? 'without an exit code' : `with exit code ${String(result.status)}`;
    return weiger(naam, false, `rails/hooks/${naam}.mjs stopped ${hoe}`);
  }
  process.stdout.write(uitvoer);
  process.exitCode = result.status;
}

/** The role gate and the workflow gates know only exit 0 and 2. @param {string} naam */
const isPoort = (naam) => naam === 'rolhek' || (naam === 'werkstraat' && POORTEN.has(process.argv[2] ?? ''));

/**
 * The anchor and the unpacked, checked directory of the hook; null after `weiger`.
 * @param {string} naam @param {boolean} dicht @param {boolean} verversen
 * @returns {{ map: string, anker: string } | null}
 */
function laad(naam, dicht, verversen) {
  try {
    const gevonden = bron(naam, verversen);
    if (gevonden !== null) return { map: uitpakken(gevonden.boom), anker: gevonden.sha };
    weiger(naam, dicht, `no valid anchor with rails/hooks/${naam}.mjs; a new session with network records it`);
  } catch (error) {
    weiger(naam, dicht, error instanceof Error ? error.message : String(error));
  }
  return null;
}

/**
 * Runs `rails/hooks/<naam>.mjs` of main with the same args, stdin, env and cwd, and passes on output and exit code. The
 * role gate and the workflow gates (`POORTEN`) know only 0 and 2: every other exit code of the script (also a crash)
 * becomes 2 there.
 * @param {string} naam
 * @param {boolean} dicht true: a loader error is exit 2 (role gate, workflow); false: exit 0 (metrics)
 */
export function draai(naam, dicht) {
  const invoer = leesStdin();
  if (geplantCommondir(naam)) return;
  const sessieStart = naam === 'werkstraat' && process.argv[2] === 'session-start';
  // In the cloud toolchain-herstel refreshes the anchor like session-start (on a fresh VM there is none otherwise), but
  // does not clean up; locally the hook does nothing and the loader does not ask the remote.
  const herstel = isHerstel(naam);
  const verversen = sessieStart || (herstel && process.env['CLAUDE_CODE_REMOTE'] === 'true');
  const geladen = laad(naam, dicht, verversen);
  if (geladen === null) return;
  const { map, anker } = geladen;
  const result = spawnSync(process.execPath, [path.join(map, `${naam}.mjs`), ...process.argv.slice(2)], {
    input: invoer,
    stdio: ['pipe', herstel ? 'pipe' : 'inherit', 'inherit'],
    // The script reads its trusted base (gates, registry, runner) from this anchor, not from the local origin/main.
    env: { ...process.env, RAILS_ANKER: anker },
  });
  if (herstel) return naHerstel(result, naam);
  if (result.status === null) return weiger(naam, dicht, `rails/hooks/${naam}.mjs stopped without an exit code`);
  // The role gate and the workflow gates give only 0 or 2. Every other code is a crash, such as a load error before the
  // script's own try (exit 1), and Claude Code would let it pass. session-start lets an error pass on purpose (werkstraat.mjs).
  if (isPoort(naam) && result.status !== 0 && result.status !== 2)
    return weiger(naam, true, `rails/hooks/${naam}.mjs gave exit code ${String(result.status)}`);
  process.exitCode = result.status;
  // Only after the hook: its output and exit code are fixed by then.
  if (sessieStart) ruimOp(path.basename(map), Date.now());
}
