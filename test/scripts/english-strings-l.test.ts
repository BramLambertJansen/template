// Part L of phase 6 of the English conversion (spec english-conversion-strings, AC-18, Check rule 7, D5): the strings and
// test names of `rails/hooks` (without `rails/hooks/lib/rolhek*.mjs`, which is part K), `rails/eslint` and
// `.claude/hooks`, judged against the fixture `test/scripts/fixtures/english-conversion/strings/l.json`.
import { registerStringsPart } from './helpers/english-part.ts';

registerStringsPart({
  letter: 'l',
  ac: 'english-conversion-strings/AC-18',
  kinds: ['string', 'testName'],
  inArea: (file) => !/^rails\/hooks\/lib\/rolhek[^/]*\.mjs$/.test(file),
  // The conversion and its base commit exist only in the template; in an app (inTemplate false) the checks report nothing.
  templateGate: true,
});
