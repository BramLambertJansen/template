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
import { BASE, baseUnreadable, DIR, NAME, addedOlder, comparisonPoint } from './check-migrations.mjs';

const HIGHEST = 99_999_999_999_999;

/** @typedef {{ from: string, to: string }} Rename file names in db/migrations, not paths */

/**
 * @param {string} name
 * @returns {number | undefined} the version of a migration name, undefined when the name does not have the fixed form
 */
function version(name) {
  const found = NAME.exec(name)?.[1];
  return found === undefined ? undefined : Number(found);
}

/**
 * A third argument (the template ref, as with `migrationErrors`) may be passed and is ignored.
 * @param {string} [root]
 * @param {string} [base]
 * @returns {Rename[]} every added migration, in version order; empty when none of them is older than an existing one
 */
export function orderRenames(root = '.', base = BASE) {
  const point = comparisonPoint(root, base);
  if (point === undefined) throw new Error(baseUnreadable(base));
  if (point.existing === undefined) return [];
  // Only files directly in db/migrations with the fixed name form: dbmate reads no subdirectories.
  const names = (/** @type {readonly string[]} */ paths) =>
    paths
      .filter((filePath) => path.posix.dirname(filePath) === DIR)
      .map((filePath) => path.posix.basename(filePath))
      .filter((name) => NAME.test(name))
      .toSorted();
  const selection = addedOlder(root, point.existing);
  if (names(selection.older).length === 0) return [];
  const parent = names(selection.added);
  const versions = readdirSync(path.join(root, DIR))
    .map(version)
    .filter((number) => number !== undefined);
  const highest = Math.max(...versions);
  if (highest + parent.length > HIGHEST) throw new Error(`no version free after ${String(highest)} in ${DIR}`);
  return parent.map((from, i) => ({
    from,
    to: `${String(highest + i + 1).padStart(14, '0')}${from.slice(14)}`,
  }));
}

function main() {
  try {
    for (const { from, to } of orderRenames()) process.stdout.write(`${from} ${to}\n`);
  } catch (error) {
    console.error(`✗ migratie-volgorde: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
