// Part test of part E (`src/core/api/auth` and `src/core/api/db`, all tracked files under both, recursively) of the
// English conversion of strings and test names (spec english-conversion-strings, AC-11, D5, D10, Check rule 7). The
// fixture strings/e.json fixes the file list at the part's base; the shared helper registers the checks of rule 7.
// No template gate: `src/core` is template core that stays closed in an app (R-ARCH-07), and neither `pnpm app:init`
// nor `pnpm new:resource` writes a file under either directory, so the checks hold in the template and in an app alike
// (as in test/scripts/english-comments-e.test.ts).
import { registerStringsPart } from './helpers/english-part.ts';

registerStringsPart({
  letter: 'e',
  ac: 'english-conversion-strings/AC-11',
  kinds: ['string', 'testName'],
  templateGate: false,
});
