// Checked reading from git (ADR 0045): git does not check the hash of an object on a plain read, and `.git/objects` is
// writable for the sandbox. Whoever reads a file from the trusted base therefore hashes the commit, every tree on the path
// and the blob itself. Same method as .claude/hooks/laden.mjs (the stub must stay self-contained and cannot import this
// module).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const GIT_ENV = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };

/** @param {string} soort @param {Uint8Array} data @param {number} lengte */
function objectOid(soort, data, lengte) {
  return createHash(lengte === 64 ? 'sha256' : 'sha1').update(`${soort} ${String(data.length)}\0`).update(data).digest('hex');
}

/** The raw content of an object, only if it matches its oid. @param {string} root @param {string} soort @param {string} oid */
function gecontroleerd(root, soort, oid) {
  const data = execFileSync('git', ['cat-file', soort, oid], { cwd: root, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
  if (objectOid(soort, data, oid.length) !== oid) throw new Error(`object ${oid} does not match its hash`);
  return data;
}

/** The entry `naam` in a checked tree. @param {string} root @param {string} oid @param {string} naam */
function entry(root, oid, naam) {
  const data = gecontroleerd(root, 'tree', oid);
  const breedte = oid.length / 2;
  for (let i = 0; i < data.length; ) {
    const spatie = data.indexOf(0x20, i);
    const nul = data.indexOf(0, spatie);
    if (spatie < 0 || nul < 0) return null;
    if (data.subarray(spatie + 1, nul).toString() === naam)
      return { modus: data.subarray(i, spatie).toString(), oid: data.subarray(nul + 1, nul + 1 + breedte).toString('hex') };
    i = nul + 1 + breedte;
  }
  return null;
}

/**
 * The content of `pad` in commit `sha`, only if commit, trees and blob match their oid; otherwise, or if the path is not a
 * regular file, null.
 * @param {string} root @param {string} sha @param {string} pad
 */
export function vertrouwdeTekst(root, sha, pad) {
  if (!OID.test(sha)) return null;
  try {
    let oid = /^tree ([0-9a-f]+)\n/.exec(gecontroleerd(root, 'commit', sha).toString())?.[1];
    const delen = pad.split('/');
    for (const [index, naam] of delen.entries()) {
      const gevonden = oid === undefined ? null : entry(root, oid, naam);
      const laatste = index === delen.length - 1;
      if (gevonden === null || (!laatste && gevonden.modus !== '40000')) return null;
      if (laatste && gevonden.modus !== '100644' && gevonden.modus !== '100755') return null;
      oid = gevonden.oid;
    }
    return oid === undefined ? null : gecontroleerd(root, 'blob', oid).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Like `vertrouwdeTekst`, but with absence (spec app-padtabel): `{ afwezig: true }` only if a verified tree on the path
 * does not hold the name, the text for a verified regular blob; throws on a hash error, another mode (symlink, submodule,
 * tree) or an unreadable commit or tree. That way a forged object cannot fake absence.
 * @param {string} root @param {string} sha @param {string} pad @returns {string | { afwezig: true }}
 */
export function vertrouwdeTekstOptioneel(root, sha, pad) {
  if (!OID.test(sha)) throw new Error(`${sha} is not a commit oid`);
  let oid = /^tree ([0-9a-f]+)\n/.exec(gecontroleerd(root, 'commit', sha).toString())?.[1];
  if (oid === undefined) throw new Error(`commit ${sha} without a tree`);
  const delen = pad.split('/');
  for (const [index, naam] of delen.entries()) {
    const gevonden = entry(root, oid, naam);
    const laatste = index === delen.length - 1;
    if (gevonden === null) {
      if (volledigGelezen(root, oid)) return { afwezig: true };
      throw new Error(`tree ${oid} is unreadable`);
    }
    if (!laatste && gevonden.modus !== '40000') throw new Error(`${pad}: ${naam} is not a directory`);
    if (laatste && gevonden.modus !== '100644' && gevonden.modus !== '100755')
      throw new Error(`${pad} is not a regular file (mode ${gevonden.modus})`);
    oid = gevonden.oid;
  }
  return gecontroleerd(root, 'blob', oid).toString('utf8');
}

/** Whether a checked tree can be parsed to the end (a truncated entry is no absence). @param {string} root @param {string} oid */
function volledigGelezen(root, oid) {
  const data = gecontroleerd(root, 'tree', oid);
  const breedte = oid.length / 2;
  let i = 0;
  while (i < data.length) {
    const spatie = data.indexOf(0x20, i);
    const nul = data.indexOf(0, spatie);
    if (spatie < 0 || nul < 0 || nul + 1 + breedte > data.length) return false;
    i = nul + 1 + breedte;
  }
  return true;
}

/** Whether `sha` is a commit that matches its oid. @param {string} root @param {string} sha */
export function vertrouwdeCommit(root, sha) {
  try {
    return OID.test(sha) && gecontroleerd(root, 'commit', sha).length > 0;
  } catch {
    return false;
  }
}

/** The anchor SHA the stub loader passes on (ADR 0045 point 3), or null outside a hook (tests, scripts). */
export function anker() {
  const waarde = process.env['RAILS_ANKER'];
  return waarde === undefined || waarde === '' ? null : waarde;
}
