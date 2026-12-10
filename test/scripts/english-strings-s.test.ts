// Part test of part S (`test/security`, `test/api`) of the English conversion of strings and test names (spec
// english-conversion-strings, AC-25, D5, D10, D14, Check rule 7). The fixture `strings/s.json` fixes the file list at
// the part's base; the shared helper test/scripts/helpers/english-part.ts registers the checks a to g of rule 7 over it.
// Mail and device texts the tests select stay as kept `ui-text` entries; role keys, actor kinds, rate-limit categories,
// API keys and file paths inside strings stay as kept `other-track` entries until their own track renames them.
import { registerStringsPart } from './helpers/english-part.ts';

registerStringsPart({
  letter: 's',
  ac: 'english-conversion-strings/AC-25',
  kinds: ['string', 'testName'],
  templateGate: true,
});
