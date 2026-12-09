// The second build of check:snapshot (spec template-update, AC-7): when there is an added migration that is not later
// than the newest existing one, under which names the added migrations then enter the build in order of arrival. The
// trigger is the same selection as the order rule in check-migrations.mjs (on main against the first parent of HEAD), but
// without the exception for a template migration: exactly the migration that check:migrations lets through must be
// proven. The template ref is not read.
// Production already has the existing migrations and then applies all new ones in version order. So EVERY added
// migration gets a new name, not only the older ones: all later than every version in db/migrations, in their mutual
// version order. So a later added migration stays after an older added one it depends on. The name differs only in the
// version. This script changes nothing; scripts/runner.sh gen-volgorde renames in the temporary input directory.
// CLI: per migration one line `<bestandsnaam> <nieuwe bestandsnaam>`, nothing when there is none. When origin/main
// cannot be read, the script fails: unreadable counts as an error.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { BASE, baseOnleesbaar, DIR, NAAM, ouderToegevoegd, vergelijkingspunt } from './check-migrations.mjs';

const HOOGSTE = 99_999_999_999_999;

/** @typedef {{ van: string, naar: string }} Hernoeming file names in db/migrations, not paths */

/**
 * @param {string} naam
 * @returns {number | undefined} the version of a migration name, undefined when the name does not have the fixed form
 */
function versie(naam) {
  const gevonden = NAAM.exec(naam)?.[1];
  return gevonden === undefined ? undefined : Number(gevonden);
}

/**
 * A third argument (the template ref, as with `migratieFouten`) may be passed and is ignored.
 * @param {string} [root]
 * @param {string} [base]
 * @returns {Hernoeming[]} every added migration, in version order; empty when none of them is older than an existing one
 */
export function volgordeHernoemingen(root = '.', base = BASE) {
  const punt = vergelijkingspunt(root, base);
  if (punt === undefined) throw new Error(baseOnleesbaar(base));
  if (punt.bestaand === undefined) return [];
  // Only files directly in db/migrations with the fixed name form: dbmate reads no subdirectories.
  const namen = (/** @type {readonly string[]} */ paden) =>
    paden
      .filter((pad) => path.posix.dirname(pad) === DIR)
      .map((pad) => path.posix.basename(pad))
      .filter((naam) => NAAM.test(naam))
      .toSorted();
  const selectie = ouderToegevoegd(root, punt.bestaand);
  if (namen(selectie.ouder).length === 0) return [];
  const ouder = namen(selectie.toegevoegd);
  const versies = readdirSync(path.join(root, DIR))
    .map(versie)
    .filter((getal) => getal !== undefined);
  const hoogste = Math.max(...versies);
  if (hoogste + ouder.length > HOOGSTE) throw new Error(`no version free after ${String(hoogste)} in ${DIR}`);
  return ouder.map((van, i) => ({ van, naar: `${String(hoogste + i + 1).padStart(14, '0')}${van.slice(14)}` }));
}

function main() {
  try {
    for (const { van, naar } of volgordeHernoemingen()) process.stdout.write(`${van} ${naar}\n`);
  } catch (error) {
    console.error(`✗ migratie-volgorde: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
