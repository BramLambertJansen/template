// Eén vergelijkingsbasis voor de gates (spec gate-basis): de merge-base met origin/main, of op main de eerste ouder van
// HEAD, zodat een commit op main achteraf tegen zijn ouder getoetst wordt in plaats van HEAD tegen HEAD (leerpunt #809).
// "Op main" is: HEAD zit al in de base en werkmap en index wijken voor getrackte bestanden niet af van HEAD; met
// getrackte wijzigingen (een verse branch waarop nog niets gecommit is) is HEAD de basis. Zonder leesbare basis geeft de
// functie een `fout` met de hint `git fetch origin main`: elke gate is dan rood, lokaal en in CI hetzelfde. Een eerste
// commit zonder ouder (een nieuwe app) heeft niets te vergelijken en is groen; een ondiepe kloon zonder leesbare ouder
// niet. Gebruikt door ac-toets, schaduw, leesbudget (krimp, AC-dekking, check-docs), onderdrukkingen, check-roadmap en
// check-migrations; geen van die bestanden roept zelf `git merge-base` aan (gate-basis/AC-7).
import { spawnSync } from 'node:child_process';

export const BASE = 'refs/remotes/origin/main';

/** @typedef {{ basis: string | null, opMain: boolean, fout: string | null }} Vergelijkingsbasis */

/** @param {string} root @param {readonly string[]} args @returns {{ ok: boolean, uit: string }} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { ok: r.status === 0, uit: (r.stdout ?? '').trim() };
}

/** De korte naam van een ref (`refs/remotes/origin/main` → `origin/main`). @param {string} base */
export const korteNaam = (base) => base.replace(/^refs\/remotes\//, '');

/** @param {string} base */
export function geenBasisTekst(base = BASE) {
  return `geen basis: ${korteNaam(base)} ontbreekt of heeft geen merge-base met HEAD; haal hem op met git fetch origin main (in CI: fetch-depth: 0)`;
}

export const ONDIEP =
  'geen basis: de kloon is ondiep en HEAD^1 ontbreekt; haal de geschiedenis op met git fetch --unshallow origin (in CI: fetch-depth: 0)';

/**
 * De basis waarmee een gate de werkmap vergelijkt (tabel in spec gate-basis, Ontwerp).
 * @param {string} root
 * @param {string} [base]
 * @returns {Vergelijkingsbasis}
 */
export function vergelijkingsbasis(root, base = BASE) {
  const mergeBase = git(root, ['merge-base', base, 'HEAD']);
  if (!mergeBase.ok || mergeBase.uit === '') return { basis: null, opMain: false, fout: geenBasisTekst(base) };
  const head = git(root, ['rev-parse', 'HEAD']).uit;
  if (mergeBase.uit !== head) return { basis: mergeBase.uit, opMain: false, fout: null };
  // HEAD zit al in de base. Met getrackte wijzigingen is dit lokaal werk op een verse branch: vergelijk met HEAD.
  if (!git(root, ['diff', '--quiet', 'HEAD', '--']).ok) return { basis: head, opMain: false, fout: null };
  const ouder = git(root, ['rev-parse', '--verify', '--quiet', 'HEAD^1^{commit}']);
  if (ouder.ok && ouder.uit !== '') return { basis: ouder.uit, opMain: true, fout: null };
  // Geen leesbare ouder. Het ruwe commitobject zegt of er een is: in een ondiepe kloon staat de `parent`-regel er wel,
  // maar ontbreekt de commit (rood); een eerste commit heeft er geen (niets te vergelijken, groen).
  const heeftOuder = /^parent /m.test(git(root, ['cat-file', 'commit', 'HEAD']).uit);
  return { basis: null, opMain: true, fout: heeftOuder ? ONDIEP : null };
}
