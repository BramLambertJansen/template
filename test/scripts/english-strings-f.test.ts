// Part test of part F of the English conversion of strings and test names (spec english-conversion-strings, AC-12,
// D5, Check rule 7). The area is the root files of `src/core/api` (directly in it, no subdirectory) and the directories
// `src/core/api/http`, `src/core/api/route` and `src/core/api/server` at all depths; the fixture stores the area as the
// prefix `src/core/api` and the filter below narrows it. The fixture `strings/f.json` fixes the file list at the part's
// base: the files of the area with a Dutch `string` or `testName` unit or a recall hit. The shared helper
// (`helpers/english-part.ts`) registers the checks a to g of rule 7: no Dutch unit outside the kept list, no stale kept
// entry, no lost AC id, coverage at the base, no recall hit at the head, every deferred entry planned, and a missing
// base commit fails naming `git fetch --unshallow`.
// Template gate: an app is created from the GitHub template without the template history, so the base commit is not in
// an app's clone and check g would throw there; the checks run only in the template.
import { registerStringsPart } from './helpers/english-part.ts';

const ROOT_FILE = /^src\/core\/api\/[^/]+$/;
const SUBDIRECTORY = /^src\/core\/api\/(?:http|route|server)\//;

registerStringsPart({
  letter: 'f',
  ac: 'english-conversion-strings/AC-12',
  kinds: ['string', 'testName'],
  inArea: (file) => ROOT_FILE.test(file) || SUBDIRECTORY.test(file),
  templateGate: true,
});
